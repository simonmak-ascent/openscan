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

import { has, numberFlag, parseArgs, type ParsedArgs } from "./core/args.ts"
import { reportCommand } from "./core/report/batch-command.ts"
import { compareFindings } from "./core/compare.ts"
import { ConfigError, loadConfig } from "./core/config.ts"
import { isValidRunId } from "./core/evidence.ts"
import { buildDoctorReport, formatDoctorTable } from "./core/doctor.ts"
import { RegistryError, registryFromConfig } from "./core/registry.ts"
import { readTrace } from "./core/trace.ts"
import { PluginManifestSchema } from "./core/schema.ts"
import { TargetError, loadTargets } from "./core/target.ts"
import type { Finding } from "./core/findings.ts"
import { aiCommand } from "./cli/ai-command.ts"
import { scan } from "./cli/scan-command.ts"
import { retest } from "./cli/retest-command.ts"
import { replayCommand } from "./cli/replay-command.ts"
import { OPENSCAN_VERSION } from "./core/version.ts"
import { DEFAULT_PORT, startServer } from "./web/server.ts"

export { parseArgs, type ParsedArgs } from "./core/args.ts"
export { aiEvalCommand } from "./cli/ai-command.ts"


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

function traceCommand(args: ParsedArgs, root: string): number {
  const id = args.command[1]
  if (id === undefined) {
    console.error("trace: a run id is required (see .openscan/runs/)")
    return 1
  }
  if (!isValidRunId(id)) {
    console.error("trace: invalid run id")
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
    "       [--sort relevance|severity] [--explain] [--fail-on <severity>] [--fail-on-new <severity>]",
    "       [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>]",
    "       [--policy <name>] [--api-spec <path|url>] [--attack-spec <file>]",
    "       [--scope-note <text>] [--scope-owner <who>] [--authorization <file>] [--changed-only <git-range>]",
    "  plugins list [--json] | plugins validate <dir> | plugins init <id>",
    "  targets list [--json]",
    "  report --targets <file> [--format json|sarif|pdf] [--output-dir <dir>] [--keep-going]",
    "         [--plugin <id>]... [--preset <p>] [--policy <name>] [--sort <m>] [--fail-on <severity>] [--fail-on-new <severity>]",
    "         [--concurrency <n>] [--api-spec <path|url>] [--attack-spec <file>]",
    "         [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>] [--target-concurrency <n>]",
    "         [--scope-note <text>] [--scope-owner <who>] [--authorization <file>]",
    "  trace <runId> [--json]    the checkpoints a run recorded",
    "  compare <runA> <runB> [--json]  new, fixed and unchanged findings between two runs",
    "  retest <runId> [scan flags]   re-run a finished run's plugins against the same target",
    "  replay send <request-file> [--edit <file>] [--login <file>] [--timeout <ms>] [--allow-remote] [--allow-credentialed] [--authorization <file>] [--json]",
    "  replay diff <replayA> <replayB> [--json]   compare two recorded responses",
    "  ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]",
    "       [--allow-egress] [--max-findings <n>]   advisory AI triage of a finished run (opt-in)",
    "  ai eval --self-test | ai eval [--base-url <url>] [--model <name>] [--api-key-env <NAME>]",
    "       [--allow-egress]                       score the triage harness (offline or against a model)",
    "  doctor [--json]           every tool's availability and version (installs nothing)",
    "  config validate",
    "  serve [--port 3001]",
    "  --version, -V            print the version and exit",
    "",
    "OpenScan plugins are trusted local code. Only enable plugins you have reviewed.",
    "A plugin runs with your full user privileges; OpenScan is not a sandbox.",
    "",
    "Exit codes: 0 ok, 1 usage or run error (2 with --fail-on when the threshold is hit).",
  ].join("\n")
}

export async function main(argv: string[], root: string = process.cwd()): Promise<number> {
  if (argv.length === 1 && (argv[0] === "--version" || argv[0] === "-V")) {
    console.log(OPENSCAN_VERSION)
    return 0
  }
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
        return await reportCommand(args, root, { scan })
      case "trace":
        return traceCommand(args, root)
      case "compare":
        return compareCommand(args, root)
      case "retest":
        return await retest(args, root)
      case "replay":
        return await replayCommand(args, root)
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
