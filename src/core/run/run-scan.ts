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
import { buildToolInventory, probeVersion } from "../tools.ts"
import { OPENSCAN_VERSION } from "../version.ts"
import { TraceWriter } from "../trace.ts"
import { preflightPathTarget } from "./preflight.ts"
import { CacheStore, hashTargetPath, pruneCacheDir } from "../cache.ts"
import { armDeadline } from "./deadline.ts"
import { targetMatches } from "./history.ts"
import { runPlugin } from "./run-plugin.ts"
import { schedulePlugins } from "./scheduler.ts"
import type { PluginRunResult, RunnerOptions, RunResult } from "./types.ts"

/**
 * The cache must not outlive the run store: entries older than the oldest kept run are dropped,
 * so a cached raw tool output is retained no longer than the evidence that already holds it.
 */
function oldestKeptRunStart(root: string): number | undefined {
  const runsDir = path.join(root, RUNS_DIR)
  // A symlinked run store could pin the cutoff from a planted run.json.
  if (!fs.existsSync(runsDir) || !fs.lstatSync(runsDir).isDirectory()) return undefined
  const ids = fs
    .readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  // A crashed run leaves a directory with no run.json; it must not disable pruning for good.
  for (const id of ids) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(runsDir, id, "run.json"), "utf8")) as {
        startedAt?: string
      }
      const startedAt = meta.startedAt === undefined ? Number.NaN : Date.parse(meta.startedAt)
      if (!Number.isNaN(startedAt) && startedAt <= Date.now()) return startedAt
    } catch {
      continue
    }
  }
  return undefined
}

/** `<root>/.openscan` only when it is a real directory, never a symlink. */
function realStoreDir(root: string): string | undefined {
  const store = path.join(root, ".openscan")
  return fs.existsSync(store) && fs.lstatSync(store).isDirectory() ? store : undefined
}

/** The batch drain prunes runs itself, so it prunes the root cache too (a no-op without one). */
export function pruneRootCache(root: string): number {
  try {
    const store = realStoreDir(root)
    if (store === undefined) return 0
    const cutoff = oldestKeptRunStart(root)
    if (cutoff === undefined) return 0
    return pruneCacheDir(path.join(store, "cache"), cutoff)
  } catch {
    return 0
  }
}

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
      if (meta.finishedAt === undefined || !targetMatches(meta.target, target)) {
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
  const runId = options.runId ?? newRunId()
  const preexisting = fs.lstatSync(path.join(options.root, RUNS_DIR, runId), { throwIfNoEntry: false }) !== undefined
  const paths = createRunPaths(options.root, runId)
  const startedAt = new Date().toISOString()
  // One evaluation time per run: mid-run expiry is documented as not enforced.
  const evaluationNow = options.now ?? new Date()
  const deadline = armDeadline(options.signal, options.settings.budgetMs)
  try {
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
    let cache = options.cache
    if (cache === undefined && options.settings.cache) {
      try {
        const store = realStoreDir(options.root)
        if (store === undefined) throw new Error("not a real .openscan directory")
        cache = new CacheStore(path.join(store, "cache"))
      } catch {
        // An unwritable cache directory must not fail the scan.
        cache = undefined
      }
    }
    let targetHash: string | undefined
    if (cache !== undefined && options.target.kind === "path" && options.target.path !== undefined) {
      try {
        targetHash = hashTargetPath(options.target.path)
      } catch {
        // A target the hasher cannot read is not a run failure: the scan simply runs uncached.
        targetHash = undefined
      }
    }
    const effectiveCache = targetHash === undefined ? undefined : cache
    const effectiveOptions: RunnerOptions = {
      ...options,
      ...(effectiveCache === undefined ? {} : { cache: effectiveCache }),
      ...(targetHash === undefined ? {} : { targetHash }),
      manifestHashes: Object.fromEntries(pluginsMeta.map((entry) => [entry.id, entry.manifestSha256])),
      signal: deadline.signal,
      ...(deadline.deadlineAt === undefined ? {} : { deadlineAt: deadline.deadlineAt }),
      now: evaluationNow,
    }
    // A run the record refuses must not spawn even version probes: no target traffic, no child at all.
    const authorizationDecision =
      options.authorization === undefined
        ? undefined
        : decide(options.target, options.authorization.record, evaluationNow)
    const tools =
      authorizationDecision !== undefined && !authorizationDecision.allowed
        ? []
        : (options.tools ?? buildToolInventory(options.plugins, options.probe ?? probeVersion))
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
      ...(deadline.deadlineAt === undefined
        ? {}
        : { deadline: { budgetMs: options.settings.budgetMs, at: new Date(deadline.deadlineAt).toISOString() } }),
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
      ...(options.changedOnly !== undefined ? { changedOnly: options.changedOnly } : {}),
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
    if (options.prune !== false) {
      pruneRuns(options.root, options.keepRuns ?? options.settings.keepRuns, paths.id)
      // The cache must not outlive the run store, whether or not this run used it.
      try {
        const cutoff =
          realStoreDir(options.root) === undefined ? undefined : oldestKeptRunStart(options.root)
        if (cutoff !== undefined) {
          cache?.prune(cutoff)
          // Through the guarded entry point: a symlinked .openscan must never be pruned.
          pruneRootCache(options.root)
        }
      } catch {
        // The cache is an optimisation: a prune failure must not fail a completed scan.
      }
    }
    return { runId: paths.id, paths, target: options.target, plugins: results, findings }
  } catch (error) {
    // A run that threw before writing its metadata leaves no orphan directory behind.
    const stat = fs.lstatSync(paths.dir, { throwIfNoEntry: false })
    if (!preexisting && stat !== undefined && stat.isDirectory() && !fs.existsSync(paths.runJson)) {
      fs.rmSync(paths.dir, { recursive: true, force: true })
    }
    throw error
  } finally {
    deadline.dispose()
  }
}
