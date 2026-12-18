/** One scan: plan preparation, the run store, scheduling and persistence. */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import {
  RUNS_DIR,
  createRunPaths,
  newRunId,
  pruneRuns,
  writePrivate,
  writeRunMeta,
  type RunMeta,
  type RunPluginMeta,
} from "../evidence.ts"
import type { Finding } from "../findings.ts"
import type { Target } from "../plugin.ts"
import { decide, summarizeScope } from "../scope.ts"
import { buildToolInventory } from "../tools.ts"
import { OPENSCAN_VERSION } from "../version.ts"
import { TraceWriter } from "../trace.ts"
import { preflightPathTarget } from "./preflight.ts"
import { runPlugin } from "./run-plugin.ts"
import { schedulePlugins } from "./scheduler.ts"
import type { PluginRunResult, RunnerOptions, RunResult } from "./types.ts"

function sha256File(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
}

export function previousFingerprints(
  root: string,
  target: Target,
  currentRunId: string,
): Set<string> | undefined {
  const runs = path.join(root, RUNS_DIR)
  if (!fs.existsSync(runs)) return undefined
  const ids = fs
    .readdirSync(runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .filter((id) => id !== currentRunId)
  for (const id of ids) {
    const metaFile = path.join(runs, id, "run.json")
    const findingsFile = path.join(runs, id, "findings.json")
    if (!fs.existsSync(metaFile) || !fs.existsSync(findingsFile)) continue
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as RunMeta
      const previous = meta.target
      if (
        previous === undefined ||
        meta.finishedAt === undefined ||
        previous.id !== target.id ||
        previous.kind !== target.kind ||
        previous.path !== target.path ||
        previous.url !== target.url ||
        previous.host !== target.host
      ) {
        continue
      }
      const findings = JSON.parse(fs.readFileSync(findingsFile, "utf8")) as Finding[]
      return new Set(findings.map((finding) => finding.id))
    } catch {
      continue
    }
  }
  return undefined
}

/** One scan invocation: one run directory, one subdirectory per plugin. */
export async function runScan(options: RunnerOptions): Promise<RunResult> {
  if (options.target.kind === "path" && options.target.path !== undefined) {
    preflightPathTarget(options.target.path)
  }
  const paths = createRunPaths(options.root, options.runId ?? newRunId())
  const startedAt = new Date().toISOString()
  // One evaluation time per run: mid-run expiry is documented as not enforced.
  const evaluationNow = options.now ?? new Date()
  const effectiveOptions: RunnerOptions =
    options.now === undefined ? { ...options, now: evaluationNow } : options
  const log = options.log ?? (() => {})
  const pluginsMeta: RunPluginMeta[] = options.plugins.map((plugin) => ({
    id: plugin.manifest.id,
    version: plugin.manifest.version,
    manifestSha256: sha256File(path.join(plugin.dir, "plugin.json")),
    state: plugin.state,
    ...((options.pluginArgs?.[plugin.manifest.id] ?? []).length > 0
      ? { args: options.pluginArgs?.[plugin.manifest.id] }
      : {}),
  }))
  // A run the record refuses must not spawn even version probes: no target traffic, no child at all.
  const authorizationDecision =
    options.authorization === undefined
      ? undefined
      : decide(options.target, options.authorization.record, evaluationNow)
  const tools =
    authorizationDecision !== undefined && !authorizationDecision.allowed
      ? []
      : buildToolInventory(options.plugins)
  const versionByPlugin = new Map(tools.map((tool) => [tool.id, tool.version]))
  const meta: RunMeta = {
    runId: paths.id,
    startedAt,
    openscanVersion: OPENSCAN_VERSION,
    target: {
      id: options.target.id,
      kind: options.target.kind,
      ...(options.target.path !== undefined ? { path: options.target.path } : {}),
      ...(options.target.url !== undefined ? { url: options.target.url } : {}),
      ...(options.target.host !== undefined ? { host: options.target.host } : {}),
    },
    plugins: pluginsMeta,
    tools,
    reportFormats: options.reportFormats ?? [],
    ...(options.scope !== undefined || options.authorization !== undefined
      ? {
          scope: {
            ...(options.scope ?? {}),
            ...(options.authorization === undefined
              ? {}
              : {
                  authorization: summarizeScope(
                    options.authorization,
                    options.target,
                    evaluationNow,
                  ),
                }),
            recordedAt: startedAt,
          },
        }
      : {}),
  }

  const trace = new TraceWriter(paths.tracePath)
  const scanStarted = Date.now()
  const baseline = previousFingerprints(options.root, options.target, paths.id)
  trace.write("run-start", null, {
    target: options.target.id,
    kind: options.target.kind,
    plugins: options.plugins.map((plugin) => plugin.manifest.id),
  })
  for (const skipped of options.skipped ?? []) {
    trace.write("preflight", skipped.plugin, { state: "skipped", reason: skipped.reason })
  }

  const results: PluginRunResult[] = []
  results.push(
    ...(await schedulePlugins(options.plugins, options.settings.concurrency, (plugin) =>
      runPlugin(
        plugin,
        effectiveOptions,
        paths,
        log,
        trace,
        baseline,
        versionByPlugin.get(plugin.manifest.id),
      ),
    )),
  )

  const findings = results.flatMap((result) => result.findings)
  meta.finishedAt = new Date().toISOString()
  writeRunMeta(paths, meta)
  writePrivate(paths.findingsJson, `${JSON.stringify(findings, null, 2)}\n`)
  for (const format of options.reportFormats ?? []) trace.write("report", null, { format })
  trace.write("run-end", null, { findings: findings.length, durationMs: Date.now() - scanStarted })
  trace.close()
  pruneRuns(options.root, options.keepRuns ?? options.settings.keepRuns, paths.id)
  return { runId: paths.id, paths, target: options.target, plugins: results, findings }
}
