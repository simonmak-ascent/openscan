/** Bench thresholds, the deliberate-regression self-test and the named gates. */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { main } from "../cli.ts"
import { clearProbeCache, probeCacheStats } from "../core/tools.ts"
import type { PluginManifest } from "../core/plugin.ts"
import { runScan } from "../core/runner.ts"
import { PluginManifestSchema } from "../core/schema.ts"
import { measure, runOnce, METRIC_NAMES } from "./run.ts"

/** A candidate may be this many times the baseline before it fails. */
export const THRESHOLDS: Record<string, number> = {
  wallMs: 1.5,
  sumPluginMs: 1.5,
  longestPluginMs: 1.5,
}

export interface Comparison {
  metric: string
  baseline: number
  candidate: number
  ratio: number
  threshold: number
  pass: boolean
}

export function compareMetrics(
  baseline: Record<string, number>,
  candidate: Record<string, number>,
  thresholds: Record<string, number> = THRESHOLDS,
): Comparison[] {
  return Object.entries(thresholds).map(([metric, threshold]) => {
    const before = baseline[metric] ?? 0
    const after = candidate[metric] ?? 0
    const ratio = before === 0 ? (after === 0 ? 1 : Number.POSITIVE_INFINITY) : after / before
    return { metric, baseline: before, candidate: after, ratio, threshold, pass: ratio <= threshold }
  })
}

export const allPass = (comparisons: Comparison[]): boolean =>
  comparisons.every((comparison) => comparison.pass)

export function medians(table: Record<string, { min: number; median: number }>): Record<string, number> {
  return Object.fromEntries(METRIC_NAMES.map((name) => [name, table[name]?.median ?? 0]))
}

/**
 * The harness must be able to pass and to fail: the same variant passes its thresholds, a
 * variant with the sleep doubled fails the 1.5x one. Exits 0 only when both directions are seen.
 */
export async function selfTest(): Promise<number> {
  const baseline = medians(await measure("sleep-40"))
  const equal = medians(await measure("sleep-40"))
  const slow = medians(await measure("sleep-80"))
  const equalPass = allPass(compareMetrics(baseline, equal))
  const slowFails = !allPass(compareMetrics(baseline, slow))
  for (const comparison of compareMetrics(baseline, equal)) {
    console.log(`equal ${comparison.metric.padEnd(16)} ratio ${comparison.ratio.toFixed(2)} ${comparison.pass ? "PASS" : "FAIL"}`)
  }
  for (const comparison of compareMetrics(baseline, slow)) {
    console.log(`slow  ${comparison.metric.padEnd(16)} ratio ${comparison.ratio.toFixed(2)} ${comparison.pass ? "PASS (unexpected)" : "FAIL (as expected)"}`)
  }
  if (equalPass && slowFails) {
    console.log("BENCH_SELFTEST_OK")
    return 0
  }
  return 1
}

/** Named gates land with their tasks; an unknown gate is a usage error. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const write = process.stdout.write
  const error = console.error
  const log = console.log
  process.stdout.write = (() => true) as typeof process.stdout.write
  console.error = () => {}
  console.log = () => {}
  try {
    return await run()
  } finally {
    process.stdout.write = write
    console.error = error
    console.log = log
  }
}

/** One CLI scan then a three-target report: one miss per distinct binary, hits growing. */
async function inventoryGate(): Promise<number> {
  clearProbeCache()
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-inventory-"))
  try {
    fs.cpSync(path.join(import.meta.dirname, "fixtures", "sleep"), path.join(root, "plugins", "bench-sleep"), { recursive: true })
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\nhttp://127.0.0.1:2/\nhttp://127.0.0.1:3/\n")
    await quietly(() =>
      main(["scan", "--target", "http://127.0.0.1:1/", "--plugin", "bench-sleep", "--format", "json", "--output", path.join(root, "s.json")], root),
    )
    const afterScan = probeCacheStats()
    await quietly(() =>
      main(["report", "--targets", targetsFile, "--plugin", "bench-sleep", "--output-dir", path.join(root, "reports")], root),
    )
    const afterReport = probeCacheStats()
    const distinct = 1 // the sleep fixture requires no binary; node is the only probed tool
    const ok = afterReport.misses === distinct && afterReport.hits > afterScan.hits
    console.log(
      `inventory: misses ${afterReport.misses} (distinct ${distinct}), hits ${afterScan.hits} -> ${afterReport.hits} ${ok ? "OK" : "FAIL"}`,
    )
    return ok ? 0 : 1
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/** The deadline gate: six plugins start, the run stops near the budget, partials are kept. */
async function deadlineGate(): Promise<number> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-deadline-"))
  try {
    const pluginsDir = path.join(root, "plugins")
    fs.mkdirSync(pluginsDir, { recursive: true })
    const sleepSource = path.join(import.meta.dirname, "fixtures", "sleep")
    const pluginArgs: Record<string, string[]> = {}
    for (let index = 1; index <= 5; index += 1) {
      const id = `bench-sleep-${index}`
      const dir = path.join(pluginsDir, id)
      fs.cpSync(sleepSource, dir, { recursive: true })
      const manifestFile = path.join(dir, "plugin.json")
      const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as { id: string }
      manifest.id = id
      fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2))
      pluginArgs[id] = [index === 5 ? "1500" : "200"]
    }
    fs.cpSync(path.join(import.meta.dirname, "fixtures", "partial"), path.join(pluginsDir, "bench-partial"), { recursive: true })

    const ids = ["bench-sleep-1", "bench-sleep-2", "bench-sleep-3", "bench-sleep-4", "bench-sleep-5", "bench-partial"]
    const registry = ids.map((id) => {
      const dir = path.join(pluginsDir, id)
      const manifest = PluginManifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8"))) as PluginManifest
      return { manifest, dir, state: "available" as const, missingBinaries: [] }
    })
    const started = Date.now()
    const result = await quietly(() =>
      runScan({
        root,
        target: { id: "bench", kind: "path", path: root },
        plugins: registry,
        pluginArgs,
        settings: {
          concurrency: 8,
          commandTimeoutMs: 30_000,
          codeTimeoutMs: 30_000,
          maxStdoutBytes: 1024 * 1024,
          maxStderrBytes: 64 * 1024,
          keepRuns: 3,
          budgetMs: 700,
          cache: false,
        },
      }),
    )
    const elapsed = Date.now() - started
    const byPlugin = new Map(result.plugins.map((entry) => [entry.plugin, entry]))
    const traceText = fs.readFileSync(result.paths.tracePath, "utf8")
    const starts = traceText.split("\n").filter((line) => line.includes('"plugin-start"')).length
    const allStarted = starts === ids.length
    const cut = byPlugin.get("bench-sleep-5")
    const cutAborted = cut?.outcome === "error" && cut.findings.some((finding) => finding.rule === "plugin-aborted")
    const partialKept = result.findings.some((finding) => finding.rule === "r1")
    const partialDeadline =
      byPlugin.get("bench-partial")?.findings.some(
        (finding) => finding.rule === "plugin-timeout" && finding.message.includes("run deadline"),
      ) === true
    const withinBudget = elapsed <= 700 + 500
    const ok = allStarted && cutAborted && partialKept && partialDeadline && withinBudget
    console.log(
      `deadline: wall ${elapsed} ms (budget 700), started ${starts}/${ids.length}, cut ${cut?.outcome}, partial kept ${partialKept}, deadline message ${partialDeadline} ${ok ? "OK" : "FAIL"}`,
    )
    return ok ? 0 : 1
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/** The batch gate: four loopback targets at width 4 really overlap four scans. */
async function batchGate(): Promise<number> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-batch-"))
  const marker = path.join(root, "marker.txt")
  process.env.OPENSCAN_BENCH_MARKER = marker
  try {
    fs.cpSync(path.join(import.meta.dirname, "fixtures", "sleep"), path.join(root, "plugins", "bench-sleep"), { recursive: true })
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { args: { "bench-sleep": ["200"] } }, scan: { keepRuns: 10 } }),
    )
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\nhttp://127.0.0.1:2/\nhttp://127.0.0.1:3/\nhttp://127.0.0.1:4/\n")
    const started = Date.now()
    await quietly(() =>
      main(
        ["report", "--targets", targetsFile, "--plugin", "bench-sleep", "--target-concurrency", "4", "--output-dir", path.join(root, "reports")],
        root,
      ),
    )
    const elapsed = Date.now() - started
    const intervals = new Map<string, { start?: number; end?: number }>()
    for (const line of fs.readFileSync(marker, "utf8").trim().split("\n")) {
      const [edge, id, at] = line.split(" ")
      const entry = intervals.get(id!) ?? {}
      if (edge === "start") entry.start = Number(at)
      if (edge === "end") entry.end = Number(at)
      intervals.set(id!, entry)
    }
    const spans = [...intervals.values()].filter((entry) => entry.start !== undefined && entry.end !== undefined)
    const edges = spans.flatMap((span) => [
      { at: span.start!, delta: 1 },
      { at: span.end!, delta: -1 },
    ])
    edges.sort((a, b) => a.at - b.at || a.delta - b.delta)
    let current = 0
    let overlap = 0
    for (const edge of edges) {
      current += edge.delta
      overlap = Math.max(overlap, current)
    }
    const sequential = spans.reduce((sum, span) => sum + (span.end! - span.start!), 0)
    const ratio = sequential === 0 ? 0 : elapsed / sequential
    console.log(`batch: 4 targets, overlap ${overlap}, wall ${elapsed} ms, sum ${sequential} ms, ratio ${ratio.toFixed(2)}`)
    return overlap === 4 ? 0 : 1
  } finally {
    delete process.env.OPENSCAN_BENCH_MARKER
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/** The cache gate: a second identical run is a full hit and at most half the wall time. */
async function cacheGate(): Promise<number> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-cache-"))
  try {
    fs.cpSync(path.join(import.meta.dirname, "fixtures", "cmd-sleep"), path.join(root, "plugins", "bench-cmd-sleep"), { recursive: true })
    fs.writeFileSync(path.join(root, "openscan.config.json"), JSON.stringify({ scan: { cache: true, keepRuns: 20 } }))
    const targetDir = path.join(root, "targets", "demo")
    fs.mkdirSync(targetDir, { recursive: true })
    fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
    const scan = (out: string): Promise<number> =>
      quietly(() => main(["scan", "--target", targetDir, "--plugin", "bench-cmd-sleep", "--format", "json", "--output", out], root))
    const firstStarted = Date.now()
    const firstCode = await scan(path.join(root, "first.json"))
    const firstWall = Date.now() - firstStarted
    const secondStarted = Date.now()
    const secondCode = await scan(path.join(root, "second.json"))
    const secondWall = Date.now() - secondStarted
    if (firstCode !== 0 || secondCode !== 0) {
      console.log(`cache: scan exit ${firstCode}/${secondCode} FAIL`)
      return 1
    }
    // Run ids share a second, so the latest run is chosen by its recorded start time.
    const runs = fs
      .readdirSync(path.join(root, ".openscan", "runs"))
      .map((id) => ({
        id,
        startedAt: (
          JSON.parse(fs.readFileSync(path.join(root, ".openscan", "runs", id, "run.json"), "utf8")) as {
            startedAt: string
          }
        ).startedAt,
      }))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    const latest = runs.at(-1)!.id
    const traceText = fs.readFileSync(path.join(root, ".openscan", "runs", latest, "trace.jsonl"), "utf8")
    const hits = traceText.split("\n").filter((line) => line.includes("plugin:cache-hit")).length
    const started = traceText.split("\n").filter((line) => line.includes('"plugin-start"')).length
    const hitRate = started === 0 ? 0 : hits / started
    const ok = hitRate === 1 && secondWall <= firstWall * 0.5
    console.log(`cache: hitRate ${hitRate.toFixed(2)}, wall ${firstWall} -> ${secondWall} ms ${ok ? "OK" : "FAIL"}`)
    return ok ? 0 : 1
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/**
 * The RSS flood: measured 2026-12-18, 64 MiB differs by ~6 MB between buffered and streamed (inside
 * process noise), 256 MiB by ~195 MB. The parser fixture keeps its own 64 MiB.
 */
const RSS_FLOOD_BYTES = 268435456

/**
 * One flood worker: a lean process that imports only the exec path, so its RSS high-water mark
 * is the flood's and not the CLI import graph's (which already peaks above the flood).
 */
function floodWorker(variant: "flood-buffered" | "flood-streamed"): number {
  const execUrl = pathToFileURL(path.join(import.meta.dirname, "..", "core", "run", "exec.ts")).href
  const script = `
const { execCaptured } = await import(${JSON.stringify(execUrl)})
const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path")
const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-flood-"))
try {
  await execCaptured(process.execPath, ["-e", ${JSON.stringify(`process.stdout.write(' '.repeat(${RSS_FLOOD_BYTES}))`)}], {
    maxStdoutBytes: ${String(RSS_FLOOD_BYTES + 1048576)},
    ${variant === "flood-streamed" ? 'stdoutFile: path.join(root, "stdout.log"),' : ""}
  })
  console.log(JSON.stringify({ maxRssKb: process.resourceUsage().maxRSS }))
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
`
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 120_000,
  })
  const line = (result.stdout ?? "").trim().split("\n").at(-1) ?? ""
  return (JSON.parse(line) as { maxRssKb: number }).maxRssKb
}

/** The RSS gate: streamed peak memory must not exceed buffered, minimum of three workers each. */
async function rssGate(): Promise<number> {
  const worker = floodWorker
  const buffered = Array.from({ length: 3 }, () => worker("flood-buffered"))
  const streamed = Array.from({ length: 3 }, () => worker("flood-streamed"))
  const minBuffered = Math.min(...buffered)
  const minStreamed = Math.min(...streamed)
  // A margin, not `<=`: equality is what a reverted (buffered) streamed variant also produces.
  const ok = minStreamed <= minBuffered * 0.9
  console.log(`rss: buffered ${buffered.join("/")} kB, streamed ${streamed.join("/")} kB, min ${minBuffered} vs ${minStreamed} ${ok ? "OK" : "FAIL"}`)
  return ok ? 0 : 1
}

export async function runGate(name: string): Promise<number> {
  const gates = new Map<string, () => Promise<number>>([
    ["inventory", inventoryGate],
    ["deadline", deadlineGate],
    ["batch", batchGate],
    ["cache", cacheGate],
    ["rss", rssGate],
    [
      "self",
      async () => {
        await runOnce("sleep-40")
        return 0
      },
    ],
  ])
  const gate = gates.get(name)
  if (gate === undefined) {
    console.error(`bench: unknown gate ${name} (${[...gates.keys()].join(", ")})`)
    return 1
  }
  return gate()
}
