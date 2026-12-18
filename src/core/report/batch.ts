/**
 * The batch report driver: one target per line in, one report per target plus an index out.
 *
 * A line is a blank/`#` comment (ignored), an http(s) URL, or a bare IP/hostname (a `host` target,
 * run as `host:<value>`). Invalid lines are collected, never silently dropped.
 */
export interface BatchTarget {
  /** 1-based line number in the targets file. */
  line: number
  raw: string
  /** Stable, filesystem-safe id derived from the host. */
  id: string
  kind: "url" | "host"
  value: string
}

export interface BatchError {
  line: number
  raw: string
  error: string
}

export interface BatchParse {
  targets: BatchTarget[]
  errors: BatchError[]
}

const HOSTNAME = /^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6 = /^[0-9A-Fa-f]{0,4}(:[0-9A-Fa-f]{0,4}){2,7}$/

export function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

export function parseTargetList(text: string): BatchParse {
  const targets: BatchTarget[] = []
  const errors: BatchError[] = []
  const seen = new Set<string>()
  const usedIds = new Set<string>()
  text.split(/\r?\n/).forEach((line, index) => {
    const raw = line.trim()
    if (raw === "" || raw.startsWith("#")) return
    const lineNumber = index + 1
    let kind: "url" | "host"
    let value: string
    if (/^https?:\/\//.test(raw)) {
      kind = "url"
      value = raw
      try {
        new URL(raw)
      } catch {
        errors.push({ line: lineNumber, raw, error: "not a valid http(s) URL" })
        return
      }
    } else if (IPV4.test(raw) || IPV6.test(raw) || HOSTNAME.test(raw)) {
      kind = "host"
      value = raw
    } else {
      errors.push({ line: lineNumber, raw, error: "not an http(s) URL, IP address or hostname" })
      return
    }
    const key = `${kind}:${value}`
    if (seen.has(key)) {
      errors.push({ line: lineNumber, raw, error: `duplicate target ${key}` })
      return
    }
    seen.add(key)
    const baseId = `${kind}-${slug(raw) || "target"}`
    let id = baseId
    for (let n = 2; usedIds.has(id); n += 1) id = `${baseId}-${n}`
    usedIds.add(id)
    targets.push({ line: lineNumber, raw, id, kind, value })
  })
  return { targets, errors }
}

export interface BatchReportRow {
  target: string
  id: string
  runId?: string
  exitCode: number
  total: number
  bySeverity: Record<string, number>
  report: string
}

export function renderIndex(rows: BatchReportRow[], format: string): { json: string; markdown: string } {
  const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id))
  const failed = sorted.filter((row) => row.exitCode !== 0).length
  const json = `${JSON.stringify({ format, targets: sorted.length, failed, rows: sorted }, null, 2)}\n`
  const lines = [
    "# OpenScan batch report",
    "",
    `${sorted.length} target(s), ${failed} with a non-zero exit status. Format: ${format}.`,
    "",
    "| target | run | status | findings | critical | high | medium | low | info | report |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...sorted.map((row) =>
      `| ${row.target} | ${row.runId ?? "-"} | ${row.exitCode === 0 ? "ok" : `exit ${row.exitCode}`} | ${row.total} | ${
        row.bySeverity.critical ?? 0
      } | ${row.bySeverity.high ?? 0} | ${row.bySeverity.medium ?? 0} | ${row.bySeverity.low ?? 0} | ${
        row.bySeverity.info ?? 0
      } | ${row.report} |`,
    ),
  ]
  return { json, markdown: `${lines.join("\n")}\n` }
}

/**
 * Map with at most `limit` calls in flight, results in input order.
 *
 * A rejection does not cancel the rest: every item runs, then the first failure (by input index)
 * is rethrown. Width 1 is exactly sequential.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const width = Math.max(1, Math.min(limit, items.length))
  const results = new Array<R>(items.length)
  const failures = new Map<number, unknown>()
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      try {
        results[index] = await fn(items[index]!, index)
      } catch (error) {
        failures.set(index, error)
      }
    }
  }
  await Promise.all(Array.from({ length: width }, worker))
  if (failures.size > 0) throw failures.get(Math.min(...failures.keys()))
  return results
}
