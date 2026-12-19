/** The `scan` command: target loading, the run, and the JSON/SARIF/PDF report. */
import fs from "node:fs"
import path from "node:path"

import { all, flagOn, has, last, numberFlag, type ParsedArgs } from "../core/args.ts"
import { assertRealDirChain, writeFileNoFollow } from "../core/evidence.ts"
import { loadConfig } from "../core/config.ts"
import { registryFromConfig } from "../core/registry.ts"
import { SEVERITY_RANK, atOrAbove, formatExplain } from "../core/glossary.ts"
import type { Finding } from "../core/findings.ts"
import { PRESETS } from "../core/presets.ts"
import { applyNamedPolicy } from "../core/policies.ts"
import { dastPluginArgs, referencePreflight } from "./plugin-args.ts"
import { sortFindings, type SortMode } from "../core/relevance.ts"
import { buildReport, renderJson } from "../core/report/json.ts"
import { buildOverview } from "../core/report/overview.ts"
import { renderPdf } from "../core/report/pdf.ts"
import { renderSarif } from "../core/report/sarif.ts"
import { runScan } from "../core/runner.ts"
import { buildToolInventory } from "../core/tools.ts"
import { readTrace } from "../core/trace.ts"
import { HostSchema } from "../core/schema.ts"
import { assertTargetAllowed, loadTarget } from "../core/target.ts"
import { decide, loadScope, type LoadedScope } from "../core/scope.ts"
import { GIT_RANGE, changedFiles, relativeTo, withinRange, type ChangedFile } from "../core/diff.ts"
import { firstSeen } from "../core/run/history.ts"
import { applySuppressions } from "../core/triage.ts"
import type { Severity, Target } from "../core/plugin.ts"

export async function scan(
  args: ParsedArgs,
  root: string,
  internal: { deferPrune?: boolean; target?: Target } = {},
): Promise<number> {
  const targetArg = last(args, "target")
  if (targetArg === undefined && internal.target === undefined) {
    console.error("scan: --target is required (a target directory or an http(s) URL)")
    return 1
  }
  const loaded = loadConfig(root)
  const policyName = last(args, "policy")
  if (policyName !== undefined) {
    const applied = applyNamedPolicy(loaded.config, policyName)
    if (applied.error !== undefined) {
      console.error(`scan: ${applied.error}`)
      return 1
    }
    loaded.config = applied.config
  }
  const safety = {
    allowRemote: loaded.config.safety.allowRemote || flagOn(args, "allow-remote"),
  }
  let target: Target
  if (internal.target !== undefined) {
    // A caller that already holds a validated target (retest) passes it structurally, so it is
    // never re-read from a file inside the scanned tree or re-parsed as a flag.
    target = internal.target
    assertTargetAllowed(target, safety) // remote consent is per run, not inherited from the run
  } else if (/^https?:\/\//.test(targetArg!)) {
    const descriptor = { id: "adhoc", kind: "url" as const, url: targetArg }
    assertTargetAllowed(descriptor, safety)
    target = { id: descriptor.id, kind: descriptor.kind, url: descriptor.url }
  } else if (/^host:/.test(targetArg!)) {
    // `host:<name-or-ip>` targets network scanners such as ssh-audit and tlsx.
    const parsedHost = HostSchema.safeParse(targetArg!.slice("host:".length))
    if (!parsedHost.success) {
      console.error(`scan: invalid host: ${targetArg!.slice("host:".length)} (hostname, IP or host:port)`)
      return 1
    }
    const host = parsedHost.data
    assertTargetAllowed({ id: "adhoc", kind: "host", host }, safety)
    target = { id: "adhoc", kind: "host", host }
  } else {
    target = loadTarget(targetArg!, safety)
  }

  // Validated and resolved before the run: a bad range must not start a scan.
  const changedOnly = last(args, "changed-only")
  const targetRoot = target.path
  if (changedOnly !== undefined && !GIT_RANGE.test(changedOnly)) {
    console.error(`scan: --changed-only needs one git range (e.g. origin/main...HEAD), got ${changedOnly}`)
    return 1
  }
  if (changedOnly !== undefined && targetRoot === undefined) {
    console.error("scan: --changed-only needs a path target (a git checkout)")
    return 1
  }
  let changed: ChangedFile[] | undefined
  if (changedOnly !== undefined && targetRoot !== undefined) {
    try {
      changed = changedFiles(targetRoot, changedOnly)
    } catch (error) {
      const stderr = (error as { stderr?: Buffer | string }).stderr
      const detail =
        stderr !== undefined && String(stderr).trim() !== ""
          ? String(stderr).trim()
          : error instanceof Error
            ? error.message
            : String(error)
      console.error(`scan: git diff ${changedOnly} failed: ${detail.split("\n")[0]}`)
      return 1
    }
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
  const allowActive = loaded.config.safety.allowActive || flagOn(args, "allow-active")
  const allowCredentialed =
    loaded.config.safety.allowCredentialed || flagOn(args, "allow-credentialed")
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
  const dastArgs = dastPluginArgs(loaded.config, runnableSelection, root, last(args, "api-spec"))
  if (dastArgs.error !== undefined) {
    console.error(`scan: ${dastArgs.error}`)
    return 1
  }
  const pluginArgs = dastArgs.args
  // A reference that cannot resolve is a config error, not a mid-run plugin failure.
  const referenceProblem = referencePreflight(pluginArgs, runnableSelection, root, allowCredentialed)
  if (referenceProblem !== undefined) {
    console.error(`scan: ${referenceProblem}`)
    return 1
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
  // 0 is the documented "off" value, so this flag cannot use numberFlag (which rejects <= 0).
  const maxDurationRaw = last(args, "max-duration")
  let budgetMs: number | undefined
  if (maxDurationRaw !== undefined) {
    const parsed = Number(maxDurationRaw)
    if (!Number.isInteger(parsed) || parsed < 0) {
      console.error("scan: --max-duration needs a non-negative integer (ms)")
      return 1
    }
    budgetMs = parsed
  }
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
  // One probe per selected plugin for the whole command: the run and the report share it.
  const inventory = buildToolInventory(runnableSelection)
  // Read history before the run: the run prunes old runs, and a finding seen in a pruned run
  // would otherwise be dated to today. The post-run map adds the current run.
  const seenBefore = firstSeen(root, target)
  const result = await runScan({
    root,
    signal: controller.signal,
    target,
    plugins: runnableSelection,
    tools: inventory,
    ...(internal.deferPrune === true ? { prune: false } : {}),
    pluginArgs,
    allowActive,
    allowCredentialed,
    ...(authorization === undefined ? {} : { authorization }),
    ...(authorizationNow === undefined ? {} : { now: authorizationNow }),
    ...(changedOnly !== undefined && changed !== undefined
      ? { changedOnly: { range: changedOnly, files: changed } }
      : {}),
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
      ...(budgetMs !== undefined ? { budgetMs } : {}),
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
  const failOnNew = last(args, "fail-on-new")
  if (failOnNew !== undefined && !Object.hasOwn(SEVERITY_RANK, failOnNew)) {
    console.error(`scan: unknown --fail-on-new severity ${failOnNew}`)
    return 1
  }
  const triage = applySuppressions(result.findings, loaded.config.triage.suppress, {
    root: targetRoot,
    targetId: target.id,
  })
  const inDiff: Finding[] = []
  const outside: Finding[] = []
  for (const finding of triage.kept) {
    const file = finding.location.file
    const inside =
      changed === undefined ||
      targetRoot === undefined ||
      (file !== undefined && withinRange(relativeTo(targetRoot, file), finding.location.line, changed))
    if (inside) inDiff.push(finding)
    else outside.push(finding)
  }
  const seenAt = firstSeen(root, target)
  const scanReport = buildReport(
    {
      ...result,
      findings: inDiff.map((finding) => {
        const seen = seenBefore.get(finding.id) ?? seenAt.get(finding.id)
        return seen === undefined ? finding : { ...finding, firstSeen: seen }
      }),
    },
    inventory,
  )
  const sorted = {
    ...scanReport,
    findings: sortFindings(scanReport.findings, sortMode),
    summary: {
      ...scanReport.summary,
      suppressed: triage.suppressed.length,
      outsideDiff: outside.length,
    },
  }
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
    const outFile = path.resolve(root, output)
    // A planted link inside the scanned tree is refused; an operator-chosen path outside it is not.
    assertRealDirChain(root, path.dirname(outFile))
    fs.mkdirSync(path.dirname(outFile), { recursive: true })
    // O_NOFOLLOW: a symlink planted at the output name must not redirect the report.
    writeFileNoFollow(outFile, body)
    console.error(
      `scan ${result.runId}: ${sorted.findings.length} finding(s)${triage.suppressed.length > 0 ? `, ${triage.suppressed.length} suppressed` : ""}${outside.length > 0 ? `, ${outside.length} outside the diff` : ""} → ${output}`,
    )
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
  // CI gating on regressions only: a finding the baseline did not have, at or above the threshold.
  // With no baseline to compare against, every finding is new (fail closed), never a silent pass.
  if (failOnNew !== undefined) {
    const hadBaseline = sorted.summary.changes.baseline
    if (
      sorted.findings.some(
        (finding) =>
          atOrAbove(finding.severity, failOnNew as Severity) &&
          (hadBaseline ? finding.newSinceBaseline === true : true),
      )
    ) {
      return 2
    }
  }
  return 0
}
