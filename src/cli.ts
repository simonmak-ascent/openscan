#!/usr/bin/env node
/**
 * OpenScan CLI: `scan`, `plugins list|validate|init`, `targets list`, `config validate`, `serve`.
 *
 * Exit codes: 0 success, 1 usage or run error (2 is reserved for a `--fail-on` threshold hit).
 * No dependency: the argument grammar is small enough to parse by hand.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import { runAiExplain } from "./core/ai/annotate.ts"
import {
  formatMetrics,
  meetsThresholds,
  runEval,
  runSelfTest,
} from "./core/ai/eval/harness.ts"
import { compareFindings } from "./core/compare.ts"
import { ConfigError, loadConfig, type LoadedConfig } from "./core/config.ts"
import { buildDoctorReport, formatDoctorTable } from "./core/doctor.ts"
import { RegistryError, registryFromConfig } from "./core/registry.ts"
import { SEVERITY_RANK, atOrAbove, formatExplain } from "./core/glossary.ts"
import { PRESETS } from "./core/presets.ts"
import { sortFindings, type SortMode } from "./core/relevance.ts"
import { parseTargetList, renderIndex, type BatchReportRow } from "./core/report/batch.ts"
import { buildReport, renderJson } from "./core/report/json.ts"
import { buildOverview } from "./core/report/overview.ts"
import { renderPdf } from "./core/report/pdf.ts"
import { renderSarif } from "./core/report/sarif.ts"
import { runScan } from "./core/runner.ts"
import { buildToolInventory } from "./core/tools.ts"
import { readTrace } from "./core/trace.ts"
import { AiBaseUrlSchema, HostSchema, PluginManifestSchema } from "./core/schema.ts"
import { TargetError, assertTargetAllowed, loadTarget, loadTargets } from "./core/target.ts"
import { decide, loadScope, type LoadedScope } from "./core/scope.ts"
import type { Finding } from "./core/findings.ts"
import type { Severity, Target } from "./core/plugin.ts"
import { DEFAULT_PORT, startServer } from "./web/server.ts"

export interface ParsedArgs {
  command: string[]
  flags: Map<string, string[]>
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key) ?? []
  values.push(value)
  map.set(key, values)
}

/** `--flag value`, `--flag=value`, repeated flags accumulate; everything else is positional. */
export function parseArgs(argv: string[]): ParsedArgs {
  const command: string[] = []
  const flags = new Map<string, string[]>()
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (!arg.startsWith("--")) {
      command.push(arg)
      continue
    }
    const eq = arg.indexOf("=")
    if (eq !== -1) {
      push(flags, arg.slice(2, eq), arg.slice(eq + 1))
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      push(flags, arg.slice(2), next)
      index += 1
    } else {
      push(flags, arg.slice(2), "true")
    }
  }
  return { command, flags }
}

function last(args: ParsedArgs, name: string): string | undefined {
  return args.flags.get(name)?.at(-1)
}

function all(args: ParsedArgs, name: string): string[] {
  return args.flags.get(name) ?? []
}

function has(args: ParsedArgs, name: string): boolean {
  return args.flags.has(name)
}

function numberFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = last(args, name)
  if (raw === undefined) return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} needs a positive integer`)
  return value
}

async function scan(args: ParsedArgs, root: string): Promise<number> {
  const targetArg = last(args, "target")
  if (targetArg === undefined) {
    console.error("scan: --target is required (a target directory or an http(s) URL)")
    return 1
  }
  const loaded = loadConfig(root)
  const safety = {
    allowRemote: loaded.config.safety.allowRemote || has(args, "allow-remote"),
  }
  let target: Target
  if (/^https?:\/\//.test(targetArg)) {
    const descriptor = { id: "adhoc", kind: "url" as const, url: targetArg }
    assertTargetAllowed(descriptor, safety)
    target = { id: descriptor.id, kind: descriptor.kind, url: descriptor.url }
  } else if (/^host:/.test(targetArg)) {
    // `host:<name-or-ip>` targets network scanners such as ssh-audit and tlsx.
    const parsedHost = HostSchema.safeParse(targetArg.slice("host:".length))
    if (!parsedHost.success) {
      console.error(`scan: invalid host: ${targetArg.slice("host:".length)} (hostname, IP or host:port)`)
      return 1
    }
    const host = parsedHost.data
    assertTargetAllowed({ id: "adhoc", kind: "host", host }, safety)
    target = { id: "adhoc", kind: "host", host }
  } else {
    target = loadTarget(targetArg, safety)
  }

  const requested = all(args, "plugin")
  const presetName = last(args, "preset")
  if (presetName !== undefined && !Object.hasOwn(PRESETS, presetName)) {
    console.error(`scan: unknown preset ${presetName} (owasp-l1 or owasp-l2)`)
    return 1
  }
  if (presetName !== undefined && requested.length > 0) {
    console.error("scan: --preset cannot be combined with --plugin")
    return 1
  }
  const registry = registryFromConfig(
    loaded,
    presetName !== undefined
      ? { enable: [...PRESETS[presetName]!], disable: loaded.config.plugins.disable }
      : requested.length > 0
        ? { enable: requested, disable: [] }
        : {},
  )
  for (const id of requested) {
    if (registry.byId(id) === undefined) {
      console.error(`scan: unknown plugin ${id} (see \`plugins list\`)`)
      return 1
    }
  }
  const enabled = registry.plugins.filter((plugin) => plugin.state !== "disabled")
  if (enabled.length === 0) {
    console.error("scan: no plugins selected (enable some in openscan.config.json or pass --plugin)")
    return 1
  }
  // A plugin only runs on the target kinds its manifest declares.
  for (const id of Object.keys(loaded.config.plugins.args)) {
    if (registry.byId(id) === undefined) {
      console.error(`scan: plugins.args names unknown plugin ${id}`)
      return 1
    }
  }
  const incompatible = requested
    .map((id) => registry.byId(id))
    .filter((plugin): plugin is NonNullable<typeof plugin> => plugin !== undefined)
    .filter((plugin) => !plugin.manifest.targets.includes(target.kind))
  if (incompatible.length > 0) {
    console.error(
      `scan: plugin ${incompatible.map((plugin) => plugin.manifest.id).join(", ")} does not support ${target.kind} targets`,
    )
    return 1
  }
  const selected = enabled.filter((plugin) => plugin.manifest.targets.includes(target.kind))
  if (selected.length === 0) {
    console.error(`scan: no enabled plugin supports ${target.kind} targets`)
    return 1
  }
  const allowActive = loaded.config.safety.allowActive || has(args, "allow-active")
  const isDast = (plugin: (typeof selected)[number]): boolean =>
    plugin.manifest.capabilities.includes("dast")
  if (!allowActive && selected.some((plugin) => isDast(plugin) && requested.includes(plugin.manifest.id))) {
    console.error("scan: a DAST plugin was requested; pass --allow-active to run active scans")
    return 1
  }
  const skippedDast = allowActive ? [] : selected.filter(isDast)
  const runnableSelection = allowActive ? selected : selected.filter((plugin) => !isDast(plugin))
  for (const plugin of skippedDast) {
    console.error(`scan: skipped ${plugin.manifest.id} (DAST requires --allow-active)`)
  }

  const format = last(args, "format") ?? "json"
  if (format !== "json" && format !== "sarif" && format !== "pdf") {
    console.error(`scan: unknown format ${format} (json, sarif or pdf)`)
    return 1
  }
  console.error(
    "OpenScan plugins are trusted local code. Only enable plugins you have reviewed. A plugin runs with your full user privileges; OpenScan is not a sandbox.",
  )
  const scopeNote = last(args, "scope-note")
  const scopeOwner = last(args, "scope-owner")
  if (scopeOwner !== undefined && scopeNote === undefined) {
    console.error("scan: --scope-owner requires --scope-note")
    return 1
  }
  // Resolve the numeric flags before registering the signal handlers: a usage error must not
  // leave stale once-listeners behind.
  const concurrency = numberFlag(args, "concurrency")
  const keepRuns = numberFlag(args, "keep-runs")
  const authorizationFile = last(args, "authorization")
  let authorization: LoadedScope | undefined
  let authorizationNow: Date | undefined
  if (authorizationFile !== undefined) {
    if (authorizationFile === "true") {
      console.error("scan: --authorization needs a file")
      return 1
    }
    if (target.kind === "path") {
      console.error("scan: --authorization does not apply to a path target")
      return 1
    }
    const file = path.isAbsolute(authorizationFile)
      ? authorizationFile
      : path.resolve(root, authorizationFile)
    authorization = loadScope(file)
    authorizationNow = new Date()
    const decision = decide(target, authorization.record, authorizationNow)
    if (!decision.allowed) {
      console.error(`scan: authorization: ${decision.reason ?? "out of scope"}`)
      return 1
    }
  }
  const controller = new AbortController()
  const onSignal = (): void => controller.abort()
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)
  const result = await runScan({
    root,
    signal: controller.signal,
    target,
    plugins: runnableSelection,
    pluginArgs: loaded.config.plugins.args,
    allowActive,
    ...(authorization === undefined ? {} : { authorization }),
    ...(authorizationNow === undefined ? {} : { now: authorizationNow }),
    ...(scopeNote !== undefined || authorization !== undefined
      ? {
          scope: {
            ...(scopeNote === undefined ? {} : { note: scopeNote }),
            ...(scopeOwner === undefined ? {} : { owner: scopeOwner }),
          },
        }
      : {}),
    reportFormats: [format],
    skipped: skippedDast.map((plugin) => ({
      plugin: plugin.manifest.id,
      reason: "DAST requires --allow-active",
    })),
    settings: {
      ...loaded.settings,
      ...(concurrency !== undefined ? { concurrency } : {}),
      ...(keepRuns !== undefined ? { keepRuns } : {}),
    },
    log: (message) => console.error(message),
  }).finally(() => {
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
  })
  const sortMode = (last(args, "sort") ?? "relevance") as SortMode
  if (sortMode !== "relevance" && sortMode !== "severity") {
    console.error(`scan: unknown sort ${String(sortMode)} (relevance or severity)`)
    return 1
  }
  const failOn = last(args, "fail-on")
  if (failOn !== undefined && !Object.hasOwn(SEVERITY_RANK, failOn)) {
    console.error(`scan: unknown --fail-on severity ${failOn}`)
    return 1
  }
  const inventory = buildToolInventory(runnableSelection)
  const scanReport = buildReport(result, inventory)
  const sorted = { ...scanReport, findings: sortFindings(scanReport.findings, sortMode) }
  const body: string | Uint8Array =
    format === "pdf"
      ? renderPdf({
          report: sorted,
          overview: buildOverview({ runId: sorted.runId, findings: sorted.findings }, inventory),
          tools: inventory,
          trace: readTrace(result.paths.tracePath),
        })
      : format === "sarif"
        ? renderSarif(sorted)
        : renderJson(sorted)
  const output = last(args, "output") ?? (format === "pdf" ? `openscan-${result.runId}.pdf` : undefined)
  const explain = has(args, "explain")
  if (output !== undefined) {
    fs.mkdirSync(path.dirname(path.resolve(root, output)), { recursive: true })
    fs.writeFileSync(path.resolve(root, output), body, { mode: 0o600 })
    console.error(`scan ${result.runId}: ${result.findings.length} finding(s) → ${output}`)
  } else if (explain) {
    // Keep stdout to the explanation only; the machine report goes to stderr.
    process.stderr.write(body)
  } else {
    process.stdout.write(body)
  }
  if (explain) {
    const credits = new Map(
      inventory.map((tool) => [
        tool.id,
        { name: tool.name, ...(tool.homepage !== undefined ? { homepage: tool.homepage } : {}) },
      ]),
    )
    process.stdout.write(`\n${formatExplain(sorted.findings, credits)}\n`)
  }
  if (
    result.plugins.some(
      (plugin) =>
        plugin.outcome === "error" ||
        plugin.outcome === "timeout" ||
        plugin.outcome === "parse-error" ||
        plugin.outcome === "scope-refused",
    )
  ) {
    return 1
  }
  if (failOn !== undefined && sorted.findings.some((finding) => atOrAbove(finding.severity, failOn as Severity))) {
    return 2
  }
  return 0
}

function pluginsList(args: ParsedArgs, root: string): number {
  const loaded = loadConfig(root)
  const registry = registryFromConfig(loaded)
  const rows = registry.plugins.map((plugin) => ({
    id: plugin.manifest.id,
    name: plugin.manifest.name,
    version: plugin.manifest.version,
    kind: plugin.manifest.kind,
    capabilities: plugin.manifest.capabilities,
    targets: plugin.manifest.targets,
    state: plugin.state,
    dir: plugin.dir,
  }))
  if (has(args, "json")) {
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`)
    return 0
  }
  if (rows.length === 0) {
    console.log("no plugins found (pluginDirs from openscan.config.json)")
    return 0
  }
  for (const row of rows) {
    console.log(`${row.id.padEnd(16)} ${row.state.padEnd(12)} ${row.kind.padEnd(8)} ${row.name}`)
  }
  return 0
}

function pluginsValidate(args: ParsedArgs): number {
  const dir = args.command[2]
  if (dir === undefined) {
    console.error("plugins validate: a plugin directory is required")
    return 1
  }
  const file = path.join(dir, "plugin.json")
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (error) {
    console.error(`${file}: cannot read manifest (${String(error)})`)
    return 1
  }
  const parsed = PluginManifestSchema.safeParse(raw)
  if (!parsed.success) {
    console.error(`${file}:\n${z.prettifyError(parsed.error)}`)
    return 1
  }
  console.log(`${file}: ok (${parsed.data.id} ${parsed.data.version}, ${parsed.data.kind})`)
  return 0
}

function pluginsInit(args: ParsedArgs, root: string): number {
  const id = args.command[2]
  if (id === undefined || !/^[a-z][a-z0-9-]*$/.test(id)) {
    console.error("plugins init: an id matching /^[a-z][a-z0-9-]*$/ is required")
    return 1
  }
  // The template ships with the build (`dist/templates` in the package, `templates/` in a
  // checkout), not in the user's working directory.
  const templateCandidates = [
    path.resolve(import.meta.dirname, "..", "templates", "plugin"),
    path.join(root, "templates", "plugin"),
  ]
  const template = templateCandidates.find((candidate) => fs.existsSync(candidate))
  if (template === undefined) {
    console.error(`plugins init: template missing (looked in ${templateCandidates.join(", ")})`)
    return 1
  }
  const destination = path.join(root, "plugins", id)
  if (fs.existsSync(destination)) {
    console.error(`plugins init: ${destination} already exists`)
    return 1
  }
  fs.cpSync(template, destination, { recursive: true })
  console.log(`created ${destination} (edit plugin.json, then \`plugins validate ${destination}\`)`)
  return 0
}

function targetsList(args: ParsedArgs, root: string): number {
  const loaded = loadConfig(root)
  const targets = loadTargets(path.join(root, "targets"), {
    allowRemote: loaded.config.safety.allowRemote,
  })
  if (has(args, "json")) {
    process.stdout.write(`${JSON.stringify(targets, null, 2)}\n`)
    return 0
  }
  if (targets.length === 0) console.log("no targets under targets/")
  for (const target of targets) {
    console.log(`${target.id.padEnd(16)} ${target.kind.padEnd(5)} ${target.path ?? target.url ?? target.host ?? ""}`)
  }
  return 0
}

function configValidate(root: string): number {
  const loaded = loadConfig(root)
  console.log(
    `openscan.config.json: ok (${loaded.config.pluginDirs.length} plugin dir(s), concurrency ${loaded.settings.concurrency})`,
  )
  return 0
}

function compareCommand(args: ParsedArgs, root: string): number {
  const [runA, runB] = args.command.slice(1)
  if (runA === undefined || runB === undefined) {
    console.error("compare: two run ids are required (see .openscan/runs/)")
    return 1
  }
  const readRunFindings = (runId: string): { findings: Finding[] } | { error: string } => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) return { error: `invalid run id ${runId}` }
    const file = path.join(root, ".openscan", "runs", runId, "findings.json")
    if (!fs.existsSync(file)) return { error: `no such run ${runId}` }
    let parsed: unknown
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"))
    } catch {
      return { error: `run ${runId}: findings.json is not valid JSON` }
    }
    if (!Array.isArray(parsed)) return { error: `run ${runId}: findings.json is not an array` }
    return { findings: parsed as Finding[] }
  }
  const before = readRunFindings(runA)
  if ("error" in before) {
    console.error(`compare: ${before.error}`)
    return 1
  }
  const after = readRunFindings(runB)
  if ("error" in after) {
    console.error(`compare: ${after.error}`)
    return 1
  }
  const comparison = compareFindings(before.findings, after.findings)
  if (has(args, "json")) {
    process.stdout.write(`${JSON.stringify({ runA, runB, ...comparison }, null, 2)}\n`)
    return 0
  }
  console.log(
    `compare ${runA} → ${runB}: ${comparison.new.length} new, ${comparison.fixed.length} fixed, ${comparison.unchanged.length} unchanged`,
  )
  for (const finding of comparison.new) {
    console.log(`+ [${finding.severity}] ${finding.title} (${finding.id.slice(0, 8)})`)
  }
  for (const finding of comparison.fixed) {
    console.log(`- [${finding.severity}] ${finding.title} (${finding.id.slice(0, 8)})`)
  }
  return 0
}

/**
 * `report` drives the normal scan pipeline once per target from a targets file and writes one
 * report per target plus an index. It reuses `scan()` rather than duplicating the pipeline.
 */
async function reportCommand(args: ParsedArgs, root: string): Promise<number> {
  const targetsFile = last(args, "targets")
  if (targetsFile === undefined) {
    console.error("report: --targets <file> is required")
    return 1
  }
  const file = path.resolve(root, targetsFile)
  if (!fs.existsSync(file)) {
    console.error(`report: no such targets file ${targetsFile}`)
    return 1
  }
  const { targets, errors } = parseTargetList(fs.readFileSync(file, "utf8"))
  const keepGoing = has(args, "keep-going")
  for (const entry of errors) console.error(`report: line ${entry.line}: ${entry.error} (${entry.raw})`)
  if (errors.length > 0 && !keepGoing) {
    console.error("report: fix the lines above or pass --keep-going")
    return 1
  }
  if (targets.length === 0) {
    console.error("report: no valid targets")
    return 1
  }
  const format = last(args, "format") ?? "json"
  if (format !== "json" && format !== "sarif" && format !== "pdf") {
    console.error(`report: unknown format ${format} (json, sarif or pdf)`)
    return 1
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-")
  const outputDir = path.resolve(root, last(args, "output-dir") ?? path.join(".openscan", "reports", stamp))
  fs.mkdirSync(outputDir, { recursive: true })

  const passThrough: string[] = []
  for (const id of all(args, "plugin")) passThrough.push("--plugin", id)
  for (const flag of ["allow-active", "allow-remote"]) {
    if (has(args, flag)) passThrough.push(`--${flag}`)
  }
  for (const flag of ["preset", "sort", "fail-on", "concurrency"]) {
    const value = last(args, flag)
    if (value !== undefined) passThrough.push(`--${flag}`, value)
  }
  for (const flag of ["scope-note", "scope-owner", "authorization"]) {
    const value = last(args, flag)
    if (value !== undefined) passThrough.push(`--${flag}`, value)
  }

  const rows: BatchReportRow[] = []
  for (const target of targets) {
    console.error(`report: scanning ${target.raw}`)
    const jsonFile = path.join(outputDir, `${target.id}.json`)
    const scanTarget = target.kind === "host" ? `host:${target.value}` : target.raw
    const exitCode = await scan(
      parseArgs(["--target", scanTarget, "--format", "json", "--output", jsonFile, ...passThrough]),
      root,
    )
    let runId: string | undefined
    let total = 0
    let bySeverity: Record<string, number> = {}
    let reportName = path.basename(jsonFile)
    if (fs.existsSync(jsonFile)) {
      const parsed = JSON.parse(fs.readFileSync(jsonFile, "utf8")) as {
        runId: string
        summary: { total: number; bySeverity: Record<string, number> }
      } & Parameters<typeof renderJson>[0]
      runId = parsed.runId
      total = parsed.summary.total
      bySeverity = parsed.summary.bySeverity
      if (format !== "json") {
        const trace = readTrace(path.join(root, ".openscan", "runs", parsed.runId, "trace.jsonl"))
        const tools = parsed.tools ?? []
        const body =
          format === "sarif"
            ? renderSarif(parsed)
            : renderPdf({
                report: parsed,
                overview: buildOverview({ runId: parsed.runId, findings: parsed.findings }, tools),
                tools,
                trace,
              })
        const out = path.join(outputDir, `${target.id}.${format === "sarif" ? "sarif.json" : "pdf"}`)
        fs.writeFileSync(out, body, { mode: 0o600 })
        reportName = path.basename(out)
      }
    }
    rows.push({
      target: target.raw,
      id: target.id,
      ...(runId !== undefined ? { runId } : {}),
      exitCode,
      total,
      bySeverity,
      report: reportName,
    })
  }
  const index = renderIndex(rows, format)
  fs.writeFileSync(path.join(outputDir, "index.json"), index.json, { mode: 0o600 })
  fs.writeFileSync(path.join(outputDir, "index.md"), index.markdown, { mode: 0o600 })
  console.error(`report: ${rows.length} target(s) → ${path.relative(root, outputDir)}`)
  return rows.some((row) => row.exitCode !== 0) ? 1 : 0
}

function traceCommand(args: ParsedArgs, root: string): number {
  const id = args.command[1]
  if (id === undefined) {
    console.error("trace: a run id is required (see .openscan/runs/)")
    return 1
  }
  const file = path.join(root, ".openscan", "runs", id, "trace.jsonl")
  if (!fs.existsSync(file)) {
    console.error(`trace: no such run ${id}`)
    return 1
  }
  const events = readTrace(file)
  if (has(args, "json")) {
    process.stdout.write(`${JSON.stringify(events, null, 2)}\n`)
    return 0
  }
  console.log("seq | at | event | plugin | summary")
  for (const event of events) {
    console.log(
      `${event.seq} | ${event.at} | ${event.event} | ${event.plugin ?? "-"} | ${JSON.stringify(event.data).slice(0, 160)}`,
    )
  }
  return 0
}

function doctorCommand(args: ParsedArgs, root: string): number {
  const loaded = loadConfig(root)
  const registry = registryFromConfig(loaded)
  const rows = buildDoctorReport(registry.plugins)
  if (has(args, "json")) process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`)
  else console.log(formatDoctorTable(rows))
  return 0
}

async function serve(args: ParsedArgs, root: string): Promise<number> {
  const port = numberFlag(args, "port") ?? DEFAULT_PORT
  const { url } = await startServer({ root, port })
  console.log(`OpenScan UI: ${url}`)
  return 0
}

interface ResolvedAiEndpoint {
  baseUrl: string
  model: string
  apiKey?: string
  allowEgress: boolean
}

/** Shared by `ai explain` and `ai eval`: one parser, one set of messages per command name. */
function resolveAiEndpoint(
  args: ParsedArgs,
  loaded: LoadedConfig,
  command: string,
): ResolvedAiEndpoint | null {
  const ai = loaded.config.ai
  const rawBaseUrl = last(args, "base-url") ?? ai?.baseUrl
  const model = (last(args, "model") ?? ai?.model)?.trim()
  if (rawBaseUrl === undefined) {
    console.error(`${command}: no endpoint configured (--base-url or ai.baseUrl)`)
    return null
  }
  const checkedUrl = AiBaseUrlSchema.safeParse(rawBaseUrl)
  if (!checkedUrl.success) {
    console.error(
      `${command}: invalid --base-url (${checkedUrl.error.issues.map((issue) => issue.message).join("; ")})`,
    )
    return null
  }
  if (model === undefined || model === "") {
    console.error(`${command}: no model configured (--model or ai.model)`)
    return null
  }
  const apiKeyEnv = last(args, "api-key-env") ?? ai?.apiKeyEnv
  const apiKey = apiKeyEnv === undefined ? undefined : process.env[apiKeyEnv]
  if (apiKeyEnv !== undefined && (apiKey === undefined || apiKey === "")) {
    console.error(`${command}: ${apiKeyEnv} is not set`)
    return null
  }
  return {
    baseUrl: checkedUrl.data,
    model,
    ...(apiKey === undefined ? {} : { apiKey }),
    allowEgress: has(args, "allow-egress") || loaded.config.safety.allowEgress,
  }
}

export async function aiEvalCommand(
  args: ParsedArgs,
  root: string,
  deps: { runSelfTest: typeof runSelfTest; runEval: typeof runEval } = { runSelfTest, runEval },
): Promise<number> {
  if (has(args, "self-test")) {
    if (has(args, "base-url") || has(args, "model") || has(args, "api-key-env") || has(args, "allow-egress")) {
      console.error("ai eval: --self-test takes no endpoint flags")
      return 1
    }
    const result = await deps.runSelfTest()
    process.stdout.write(`${formatMetrics(result.metrics)}\nself-test: ${result.passed ? "PASS" : "FAIL"}\n`)
    return result.passed ? 0 : 1
  }
  const loaded = loadConfig(root)
  const endpoint = resolveAiEndpoint(args, loaded, "ai eval")
  if (endpoint === null) return 1
  const metrics = await deps.runEval(endpoint)
  process.stdout.write(`${formatMetrics(metrics)}\n`)
  return meetsThresholds(metrics) ? 0 : 1
}

async function aiCommand(args: ParsedArgs, root: string): Promise<number> {
  const sub = args.command[1]
  if (sub === "eval") return await aiEvalCommand(args, root)
  if (sub !== "explain") {
    console.error("ai: expected `ai explain <runId>` or `ai eval`")
    return 1
  }
  const runId = args.command[2]
  if (runId === undefined) {
    console.error("ai explain: a run id is required (see .openscan/runs/)")
    return 1
  }
  const loaded = loadConfig(root)
  const endpoint = resolveAiEndpoint(args, loaded, "ai explain")
  if (endpoint === null) return 1
  const maxRaw = last(args, "max-findings") ?? loaded.config.ai?.maxFindings?.toString()
  let maxFindings: number | undefined
  if (maxRaw !== undefined) {
    const parsed = Number(maxRaw)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      console.error("ai explain: --max-findings needs an integer 1..200")
      return 1
    }
    maxFindings = parsed
  }
  const result = await runAiExplain({
    root,
    runId,
    ...endpoint,
    ...(maxFindings === undefined ? {} : { maxFindings }),
  })
  if (has(args, "json")) {
    process.stdout.write(fs.readFileSync(result.annotationsPath, "utf8"))
  } else {
    process.stdout.write(fs.readFileSync(result.summaryPath, "utf8"))
  }
  return 0
}

export function help(): string {
  return [
    "OpenScan — a local, plugin-driven security scanner",
    "",
    "Start here:",
    "  1. scan    node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json",
    "  2. report  node src/cli.ts trace <runId>     (or read .openscan/runs/<runId>/findings.json)",
    "  3. UI      node src/cli.ts serve             → http://127.0.0.1:3001",
    "",
    "All commands:",
    "  scan --target <dir|url|host:name> [--plugin <id>]... [--preset owasp-l1|owasp-l2]",
    "       [--format json|sarif|pdf] [--output <file>]",
    "       [--sort relevance|severity] [--explain] [--allow-active] [--allow-remote]",
    "       [--scope-note <text>] [--scope-owner <who>] [--authorization <file>]",
    "  plugins list [--json] | plugins validate <dir> | plugins init <id>",
    "  targets list [--json]",
    "  report --targets <file> [--format json|sarif|pdf] [--output-dir <dir>] [--keep-going]",
    "         [--plugin <id>]... [--preset <p>] [--sort <m>] [--fail-on <severity>] [--concurrency <n>]",
    "         [--allow-active] [--allow-remote] [--scope-note <text>] [--scope-owner <who>] [--authorization <file>]",
    "  trace <runId> [--json]    the checkpoints a run recorded",
    "  compare <runA> <runB> [--json]  new, fixed and unchanged findings between two runs",
    "  ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]",
    "       [--allow-egress] [--max-findings <n>]   advisory AI triage of a finished run (opt-in)",
    "  ai eval --self-test | ai eval [--base-url <url>] [--model <name>] [--api-key-env <NAME>]",
    "       [--allow-egress]                       score the triage harness (offline or against a model)",
    "  doctor [--json]           every tool's availability and version (installs nothing)",
    "  config validate",
    "  serve [--port 3001]",
    "",
    "OpenScan plugins are trusted local code. Only enable plugins you have reviewed.",
    "A plugin runs with your full user privileges; OpenScan is not a sandbox.",
    "",
    "Exit codes: 0 ok, 1 usage or run error (2 with --fail-on when the threshold is hit).",
  ].join("\n")
}

export async function main(argv: string[], root: string = process.cwd()): Promise<number> {
  const args = parseArgs(argv)
  const [command, sub] = args.command
  try {
    switch (command) {
      case "scan":
        return await scan(args, root)
      case "plugins":
        if (sub === "list") return pluginsList(args, root)
        if (sub === "validate") return pluginsValidate(args)
        if (sub === "init") return pluginsInit(args, root)
        break
      case "targets":
        if (sub === "list") return targetsList(args, root)
        break
      case "config":
        if (sub === "validate") return configValidate(root)
        break
      case "report":
        return await reportCommand(args, root)
      case "trace":
        return traceCommand(args, root)
      case "compare":
        return compareCommand(args, root)
      case "ai":
        return await aiCommand(args, root)
      case "doctor":
        return doctorCommand(args, root)
      case "serve":
        return await serve(args, root)
      case undefined:
      case "help":
        console.log(help())
        return 0
    }
    console.error(`unknown command: ${args.command.join(" ")}\n\n${help()}`)
    return 1
  } catch (error) {
    if (
      error instanceof ConfigError ||
      error instanceof RegistryError ||
      error instanceof TargetError ||
      error instanceof Error
    ) {
      console.error(`error: ${error.message}`)
      return 1
    }
    throw error
  }
}

// A package manager installs the bin as a symlink; Node realpaths the module URL but keeps
// process.argv[1] as given, so compare the resolved real paths (or `import.meta.main`).
const isMain = (() => {
  if (process.argv[1] === undefined) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(import.meta.filename)
  } catch {
    return false
  }
})()
if (isMain) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
}
