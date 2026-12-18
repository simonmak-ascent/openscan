/**
 * The performance bench driver.
 *
 * `--variant <name>` runs one variant five times (the first is discarded), prints the min and
 * median of every metric, and fails if any metric is missing. `--json` also writes the numbers
 * under `.openscan/bench/`. `--worker <name>` runs one variant and prints its peak RSS as JSON;
 * the RSS gate uses its own lean worker (in harness.ts) so the CLI import graph cannot mask it.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import type { PluginManifest } from "../core/plugin.ts"
import type { RegisteredPlugin } from "../core/registry.ts"
import { runScan, type RunnerOptions } from "../core/runner.ts"
import { PluginManifestSchema } from "../core/schema.ts"
import { assertRealDirChain, assertStorePath, writeFileNoFollow } from "../core/evidence.ts"
import { readTrace } from "../core/trace.ts"
import {
  cacheHitRate,
  longestPluginMs,
  maxConcurrent,
  peakRssRatio,
  queueDelayMs,
  spansFromTrace,
  sumPluginMs,
  wallMs,
} from "./metrics.ts"

export const VARIANTS: Record<string, { args: string[] }> = {
  "sleep-40": { args: ["40"] },
  "sleep-80": { args: ["80"] },
  "sleep-80-injected": { args: ["80"] },
}

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..")

function loadFixture(name: string): RegisteredPlugin {
  const dir = path.join(REPO_ROOT, "src", "bench", "fixtures", name)
  const manifest = PluginManifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8")),
  ) as PluginManifest
  return { manifest, dir, state: "available", missingBinaries: [] }
}

function options(root: string, plugins: RegisteredPlugin[]): RunnerOptions {
  return {
    root,
    target: { id: "bench", kind: "path", path: root },
    plugins,
    settings: {
      concurrency: 4,
      commandTimeoutMs: 30_000,
      codeTimeoutMs: 30_000,
      maxStdoutBytes: 1024 * 1024,
      maxStderrBytes: 64 * 1024,
      budgetMs: 0,
      cache: false,
      keepRuns: 3,
    },
  }
}

export async function runOnce(variant: string): Promise<Record<string, number>> {
  const spec = VARIANTS[variant]
  if (spec === undefined) throw new Error(`unknown bench variant ${variant}`)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-"))
  const beforeRss = process.memoryUsage().rss
  try {
    const result = await runScan({
      ...options(root, [loadFixture("sleep")]),
      pluginArgs: { "bench-sleep": spec.args },
    })
    const spans = spansFromTrace(readTrace(result.paths.tracePath))
    const afterRss = process.memoryUsage().rss
    return {
      wallMs: wallMs(spans),
      sumPluginMs: sumPluginMs(spans),
      longestPluginMs: longestPluginMs(spans),
      queueDelayMs: queueDelayMs(spans),
      maxConcurrent: maxConcurrent(spans),
      peakRssRatio: peakRssRatio(beforeRss, afterRss),
      cacheHitRate: cacheHitRate(0, spans.length),
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

export const METRIC_NAMES = [
  "wallMs",
  "sumPluginMs",
  "longestPluginMs",
  "queueDelayMs",
  "maxConcurrent",
  "peakRssRatio",
  "cacheHitRate",
] as const

const min = (values: number[]): number => Math.min(...values)
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

/** Five runs, the first discarded; min and median of every metric. */
export async function measure(variant: string): Promise<Record<string, { min: number; median: number }>> {
  const runs: Record<string, number>[] = []
  for (let index = 0; index < 5; index += 1) runs.push(await runOnce(variant))
  const kept = runs.slice(1)
  const out: Record<string, { min: number; median: number }> = {}
  for (const name of METRIC_NAMES) {
    const values = kept.map((run) => run[name])
    if (values.some((value) => value === undefined)) throw new Error(`metric ${name} was not recorded`)
    out[name] = { min: min(values as number[]), median: median(values as number[]) }
  }
  return out
}

function printTable(variant: string, table: Record<string, { min: number; median: number }>): void {
  console.log(`variant ${variant} (5 runs, first discarded)`)
  for (const name of METRIC_NAMES) {
    console.log(`  ${name.padEnd(18)} min ${table[name]!.min.toFixed(2).padStart(10)}  median ${table[name]!.median.toFixed(2).padStart(10)}`)
  }
}

async function main(argv: string[]): Promise<number> {
  const value = (flag: string): string | undefined => {
    const index = argv.indexOf(flag)
    return index === -1 ? undefined : argv[index + 1]
  }
  if (argv.includes("--self-test")) {
    const { selfTest } = await import("./harness.ts")
    return selfTest()
  }
  const gate = value("--gate")
  if (gate !== undefined) {
    const { runGate } = await import("./harness.ts")
    return runGate(gate)
  }
  const worker = value("--worker")
  if (worker !== undefined) {
    const metrics = await runOnce(worker)
    console.log(JSON.stringify({ variant: worker, maxRssKb: process.resourceUsage().maxRSS, metrics }))
    return 0
  }
  const variant = value("--variant")
  if (variant === undefined) {
    // Bare `bench` is the full sweep: every gate plus the self-test.
    const { runGate, selfTest } = await import("./harness.ts")
    let code = 0
    for (const gate of ["inventory", "rss", "deadline", "batch", "cache"]) {
      if ((await runGate(gate)) !== 0) code = 1
    }
    if ((await selfTest()) !== 0) code = 1
    return code
  }
  const table = await measure(variant)
  printTable(variant, table)
  if (argv.includes("--json")) {
    const dir = path.join(REPO_ROOT, ".openscan", "bench")
    assertStorePath(REPO_ROOT)
    assertRealDirChain(REPO_ROOT, dir)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileNoFollow(path.join(dir, `${variant}.json`), `${JSON.stringify(table, null, 2)}\n`)
  }
  return 0
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
if (isMain) main(process.argv.slice(2)).then((code) => process.exit(code))
