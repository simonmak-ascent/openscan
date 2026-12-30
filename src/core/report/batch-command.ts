/** The batch report command: one scan per target line, then an index. Injected `scan` for tests. */
import fs from "node:fs"
import path from "node:path"

import { all, flagOn, has, last, parseArgs, type ParsedArgs } from "../args.ts"
import { loadConfig } from "../config.ts"
import { assertRealDirChain, assertStorePath, pruneRuns, writeFileNoFollow } from "../evidence.ts"
import { pruneRootCache } from "../run/run-scan.ts"
import { readTrace } from "../trace.ts"
import { mapLimit, parseTargetList, renderIndex, type BatchReportRow } from "./batch.ts"
import { renderJson } from "./json.ts"
import { buildOverview } from "./overview.ts"
import { renderPdf } from "./pdf.ts"
import { renderSarif } from "./sarif.ts"

export interface ReportDeps {
  scan: (
    args: ParsedArgs,
    root: string,
    internal?: { deferPrune?: boolean },
  ) => Promise<number>
}

export async function reportCommand(
  args: ParsedArgs,
  root: string,
  deps: ReportDeps,
): Promise<number> {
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
  const store = path.resolve(root, ".openscan")
  try {
    // Every existing component below the scanned root must be a real directory: mkdirSync and
    // the file writes follow a symlinked reports/ or stamp directory.
    assertRealDirChain(root, outputDir)
    if (outputDir === store || outputDir.startsWith(store + path.sep)) assertStorePath(root)
  } catch (error) {
    console.error(`report: ${String(error)}`)
    return 1
  }
  fs.mkdirSync(outputDir, { recursive: true })

  const passThrough: string[] = []
  for (const id of all(args, "plugin")) passThrough.push("--plugin", id)
  for (const flag of ["allow-active", "allow-credentialed", "allow-remote"]) {
    if (flagOn(args, flag)) passThrough.push(`--${flag}`)
  }
  for (const flag of ["preset", "policy", "api-spec", "attack-spec", "sort", "fail-on", "fail-on-new", "concurrency", "max-duration"]) {
    const value = last(args, flag)
    if (value !== undefined) passThrough.push(`--${flag}`, value)
  }
  for (const flag of ["scope-note", "scope-owner", "authorization"]) {
    const value = last(args, flag)
    if (value !== undefined) passThrough.push(`--${flag}`, value)
  }

  const rawWidth = last(args, "target-concurrency")
  const width = rawWidth === undefined ? 1 : Number(rawWidth)
  if (!Number.isInteger(width) || width <= 0) {
    console.error("report: --target-concurrency needs a positive integer")
    return 1
  }
  const rows = await mapLimit(targets, width, async (target): Promise<BatchReportRow> => {
    console.error(`report: scanning ${target.raw}`)
    const jsonFile = path.join(outputDir, `${target.id}.json`)
    const scanTarget = target.kind === "host" ? `host:${target.value}` : target.raw
    const exitCode = await deps.scan(
      parseArgs(["--target", scanTarget, "--format", "json", "--output", jsonFile, ...passThrough]),
      root,
      { deferPrune: width > 1 },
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
        writeFileNoFollow(out, body)
        reportName = path.basename(out)
      }
    }
    return {
      target: target.raw,
      id: target.id,
      ...(runId !== undefined ? { runId } : {}),
      exitCode,
      total,
      bySeverity,
      report: reportName,
    }
  })
  if (width > 1) {
    // One prune after the pool drains: a finishing target must not delete a sibling's live run.
    const newest = rows
      .map((row) => row.runId)
      .filter((id): id is string => id !== undefined)
      .sort()
      .at(-1)
    if (newest !== undefined) pruneRuns(root, loadConfig(root).settings.keepRuns, newest)
    // The per-target scans deferred their pruning, so the cache is pruned here as well.
    pruneRootCache(root)
  }
  const index = renderIndex(rows, format)
  writeFileNoFollow(path.join(outputDir, "index.json"), index.json)
  writeFileNoFollow(path.join(outputDir, "index.md"), index.markdown)
  console.error(`report: ${rows.length} target(s) → ${path.relative(root, outputDir)}`)
  return rows.some((row) => row.exitCode !== 0) ? 1 : 0
}
