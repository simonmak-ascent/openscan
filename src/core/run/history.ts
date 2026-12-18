/** Read-only history from the run store: when each finding was first seen. */
import fs from "node:fs"
import path from "node:path"

import { RUNS_DIR, type RunMeta } from "../evidence.ts"
import type { Finding } from "../findings.ts"
import type { Target } from "../plugin.ts"

/** True when a recorded run target is the same locator as the requested one. */
export function targetMatches(recorded: RunMeta["target"] | undefined, target: Target): boolean {
  if (recorded === undefined) return false
  return (
    recorded.id === target.id &&
    recorded.kind === target.kind &&
    recorded.path === target.path &&
    recorded.url === target.url &&
    recorded.host === target.host
  )
}

/**
 * First-seen time per fingerprint across the target's completed runs, oldest run first. The
 * current run is included, so a brand-new finding is dated to this scan. The run store is bounded
 * by `keepRuns`, so the walk is bounded too.
 */
export function firstSeen(root: string, target: Target): Map<string, string> {
  const first = new Map<string, string>()
  const runs = path.join(root, RUNS_DIR)
  if (!fs.existsSync(runs)) return first
  const ids = fs
    .readdirSync(runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  const records: { startedAt: string; findings: Finding[] }[] = []
  for (const id of ids) {
    const metaFile = path.join(runs, id, "run.json")
    const findingsFile = path.join(runs, id, "findings.json")
    if (!fs.existsSync(metaFile) || !fs.existsSync(findingsFile)) continue
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as RunMeta
      if (typeof meta.startedAt !== "string" || meta.finishedAt === undefined) continue
      if (!targetMatches(meta.target, target)) continue
      const parsed = JSON.parse(fs.readFileSync(findingsFile, "utf8")) as unknown
      if (!Array.isArray(parsed)) continue
      const findings = parsed.filter(
        (entry): entry is Finding =>
          typeof entry === "object" && entry !== null && typeof (entry as { id?: unknown }).id === "string",
      )
      records.push({ startedAt: meta.startedAt, findings })
    } catch {
      continue
    }
  }
  // Run ids are second-resolution plus random hex, so the directory sort is not chronological.
  records.sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  for (const record of records) {
    for (const finding of record.findings) {
      if (!first.has(finding.id)) first.set(finding.id, record.startedAt)
    }
  }
  return first
}
