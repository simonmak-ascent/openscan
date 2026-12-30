/**
 * Shared body of code plugins that wrap a tool writing its report to a file.
 *
 * The report always lives inside `ctx.evidenceDir` (an escaping path is refused), is tightened
 * to the evidence contract (0600) after the tool writes it, is refused above an explicit byte cap,
 * and is parsed through the named parser. Extra plugin args from `plugins.args` are appended after
 * the tool's own flags and before the target.
 */
import fs from "node:fs"
import path from "node:path"

import { parseOutput } from "../../src/core/parsers/index.ts"
import type { ParserId, RawFinding, RunContext } from "../../src/core/plugin.ts"

export const DEFAULT_MAX_REPORT_BYTES = 10 * 1024 * 1024

export interface FileReportSpec {
  /** The tool executable on PATH. */
  command: string
  /** The tool's own flags (before any plugin args and the target). */
  args: string[]
  /** The target argument (a path or URL), passed last. */
  target: string
  parser: ParserId
  /** Report file name inside the evidence directory (default `report.json`). */
  reportName?: string
  /** Refuse a report larger than this many bytes (default 10 MiB). */
  maxBytes?: number
  /** Evidence label recorded on each finding, e.g. `kics/kics.json`. */
  evidence: string
}

export async function runFileReport(
  ctx: RunContext,
  spec: FileReportSpec,
): Promise<RawFinding[]> {
  fs.mkdirSync(ctx.evidenceDir, { recursive: true })
  const root = path.resolve(ctx.evidenceDir)
  const report = path.resolve(root, spec.reportName ?? "report.json")
  if (report !== root && !report.startsWith(`${root}${path.sep}`)) {
    throw new Error(`report path escapes the evidence directory: ${report}`)
  }

  // {target}, {report} and {reportDir} may appear inside the tool's own flags; when {target}
  // is used there the target is not appended again.
  const values: Record<string, string> = {
    target: spec.target,
    report,
    reportDir: path.dirname(report),
  }
  const expand = (value: string): string =>
    value.replace(/\{(target|report|reportDir)\}/g, (_match, key: string) => values[key] ?? "")
  // resolvedArgs is ctx.args with its secret references resolved; ctx.args stays raw.
  const flags = [...spec.args.map(expand), ...ctx.resolvedArgs]
  const usesTarget = spec.args.some((value) => value.includes("{target}"))
  const result = await ctx.exec(spec.command, usesTarget ? flags : [...flags, spec.target])
  if (!fs.existsSync(report)) {
    // Only a code-budget abort is a clean timeout; an exec-level timeout with no report is an error.
    if (result.aborted === true) return []
    throw new Error(
      `${spec.command} wrote no report (exit ${String(result.code)}): ${result.stderr.slice(-500)}`,
    )
  }
  // The tool wrote the file itself; tighten it to the evidence contract.
  fs.chmodSync(report, 0o600)
  const maxBytes = spec.maxBytes ?? DEFAULT_MAX_REPORT_BYTES
  const size = fs.statSync(report).size
  if (size > maxBytes) {
    throw new Error(`${spec.command} report is ${size} bytes, over the ${maxBytes}-byte cap`)
  }
  const plugin = spec.evidence.split("/")[0] ?? "plugin"
  return parseOutput(spec.parser, fs.readFileSync(report, "utf8"), {
    plugin,
    evidence: [spec.evidence],
  })
}
