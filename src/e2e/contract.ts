/**
 * Normalisers for the contract goldens: strip only the machine-dependent bytes.
 *
 * Never normalised: finding ids, severities, rules, counts, order after the id sort, trace event
 * names, exit codes, file modes.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import type { ScanReport } from "../core/model/report.ts"
import type { TraceEvent } from "../core/trace.ts"

const RUN_ID = /\b\d{8}T\d{6}Z-[0-9a-f]{6}\b/g
const ISO = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\b/g

export function scrubPaths(text: string, repo: string = process.cwd()): string {
  return text.split(repo).join("<REPO>").split(os.tmpdir()).join("<TMP>")
}

function scrubDeep<T>(value: T, repo: string): T {
  if (typeof value === "string") return scrubPaths(value, repo) as T
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, repo)) as T
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, scrubDeep(item, repo)]),
    ) as T
  }
  return value
}

/** JSON report: run id, durations, baseline flags and binary tool versions are machine-dependent. */
export function normaliseReport(report: ScanReport, repo: string = process.cwd()): unknown {
  const copy = structuredClone(report)
  copy.runId = "<RUN_ID>"
  for (const tool of copy.tools ?? []) {
    if (tool.versionSource === "binary") tool.version = "<BINARY>"
  }
  copy.plugins = copy.plugins.map((plugin) => ({ ...plugin, durationMs: 0 }))
  // The change counts depend on the machine's run history, like the per-finding baseline flag.
  const { changes: _changes, ...summary } = copy.summary
  void _changes
  copy.summary = summary as typeof copy.summary
  copy.findings = copy.findings
    .map((finding) => {
      const { newSinceBaseline: _baseline, firstSeen: _firstSeen, ...rest } = finding
      void _baseline
      void _firstSeen
      return rest
    })
    .sort((a, b) => a.id.localeCompare(b.id))
  return scrubDeep(copy, repo)
}

/**
 * Pin everything machine-dependent in a report BEFORE an in-process render: the checkout path
 * (a path target is an absolute realpath, and its length changes wrapping), binary tool versions,
 * durations, baseline flags and change counts. Same field list as `normaliseReport`, but values
 * are pinned rather than dropped, because the PDF must keep its layout.
 */
export function pinReportForRender(report: ScanReport, repo: string = process.cwd()): ScanReport {
  const copy = structuredClone(report)
  for (const tool of copy.tools ?? []) {
    if (tool.versionSource === "binary") tool.version = "<BINARY>"
  }
  for (const plugin of copy.plugins) plugin.durationMs = 0
  copy.summary.changes = { baseline: false, new: 0, known: 0 }
  copy.findings = copy.findings
    .map((finding) => {
      const { newSinceBaseline: _baseline, firstSeen: _firstSeen, ...rest } = finding
      void _baseline
      void _firstSeen
      return rest as typeof finding
    })
    .sort((a, b) => a.id.localeCompare(b.id))
  return pinMachinePaths(copy, repo)
}

/** Replace the checkout and temp prefixes in every string, so a rendered golden is machine-free. */
export function pinMachinePaths<T>(value: T, repo: string = process.cwd()): T {
  const text = JSON.stringify(value)
    .split(path.resolve(repo))
    .join("<REPO>")
    .split(os.tmpdir())
    .join("<TMP>")
  return JSON.parse(text) as T
}

/** SARIF: rules by id, results by fingerprint, binary tool versions placeholdered. */
export function normaliseSarif(sarif: unknown, repo: string = process.cwd()): unknown {
  const copy = structuredClone(sarif) as {
    runs: {
      tool: { driver: { version?: string; rules?: { id: string }[] } }
      results?: { partialFingerprints?: Record<string, string>; baselineState?: string }[]
      properties?: { tools?: { version?: string; versionSource?: string }[] }
    }[]
  }
  for (const run of copy.runs) {
    run.tool.driver.version = "<VERSION>"
    run.tool.driver.rules = [...(run.tool.driver.rules ?? [])].sort((a, b) => a.id.localeCompare(b.id))
    run.results = [...(run.results ?? [])].sort((a, b) =>
      JSON.stringify(a.partialFingerprints ?? {}).localeCompare(JSON.stringify(b.partialFingerprints ?? {})),
    )
    // Baseline state depends on the run history of the machine that ran the scan; drop it.
    for (const result of run.results) delete result.baselineState
    // The tools property repeats the probed version; placeholder only binary-sourced ones.
    for (const tool of run.properties?.tools ?? []) {
      if (tool.versionSource === "binary") tool.version = "<BINARY>"
    }
  }
  return scrubDeep(copy, repo)
}

/** Trace: drop time and sequence, placeholder binary versions, keep the event vocabulary. */
export function normaliseTrace(
  events: TraceEvent[],
  binaryVersions: Set<string> = new Set(),
  repo: string = process.cwd(),
): unknown[] {
  return events.map((event) => {
    const data = { ...event.data }
    delete data.durationMs
    if (typeof data.version === "string" && binaryVersions.has(data.version)) data.version = "<BINARY>"
    return scrubDeep({ event: event.event, plugin: event.plugin, data }, repo)
  })
}

/** The trace as a sorted multiset, for order-insensitive comparison under concurrency. */
export function traceMultiset(normalised: unknown[]): string[] {
  return normalised.map((entry) => JSON.stringify(entry)).sort()
}

/**
 * Run directory: sorted relative entries with their octal modes.
 *
 * `umaskPaths` are files an external tool wrote, whose mode is `0o666 & ~umask`; they are
 * placeholdered so the golden is machine-independent (the e2e asserts the computed mode).
 */
export function normaliseRunDir(dir: string, umaskPaths: string[] = []): { path: string; mode: string }[] {
  const entries: { path: string; mode: string }[] = []
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name)
      const stat = fs.lstatSync(full)
      const relative = path.relative(dir, full).split(path.sep).join("/")
      entries.push({
        path: relative,
        mode: umaskPaths.includes(relative) ? "<UMASK>" : (stat.mode & 0o777).toString(8).padStart(4, "0"),
      })
      if (entry.isDirectory()) walk(full)
    }
  }
  walk(dir)
  return entries.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * PDF: same-length placeholders for the run id, its derived date and the target path, then SHA-256.
 * `/Length` and `startxref` stay valid because every replacement keeps the byte count.
 */
export function normalisePdf(bytes: Uint8Array, repo: string = process.cwd()): string {
  const text = Buffer.from(bytes).toString("latin1")
  const runId = /\b\d{8}T\d{6}Z-[0-9a-f]{6}\b/.exec(text)?.[0]
  // The rendered date line carries the run's wall-clock time, not just the date.
  let out = text.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, (match) => "X".repeat(match.length))
  // Defense in depth: the report pin strips firstSeen, but a hashed CLI PDF would carry it.
  out = out.replace(/First seen: \d{4}-\d{2}-\d{2}/g, (match) => "X".repeat(match.length))
  if (runId !== undefined) {
    out = out.split(runId).join("X".repeat(runId.length))
    const date = `${runId.slice(0, 4)}-${runId.slice(4, 6)}-${runId.slice(6, 8)}`
    out = out.split(date).join("X".repeat(date.length))
  }
  for (const value of [repo, os.tmpdir()]) {
    out = out.split(value).join("X".repeat(value.length))
  }
  return crypto.createHash("sha256").update(Buffer.from(out, "latin1")).digest("hex")
}

/** Compare (or, with CONTRACT_UPDATE=1, write) one golden; a mismatch goes to the caller's fail. */
export function checkGolden(
  name: string,
  actual: unknown,
  fail: (message: string) => void,
  root: string = process.cwd(),
): void {
  const file = path.join(root, "src", "e2e", "golden", name)
  const text = `${JSON.stringify(actual, null, 2)}\n`
  if (process.env.CONTRACT_UPDATE === "1") {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    return
  }
  if (!fs.existsSync(file)) {
    fail(`${name}: golden missing (run with CONTRACT_UPDATE=1)`)
    return
  }
  if (fs.readFileSync(file, "utf8") !== text) fail(`${name}: differs from the golden`)
}
