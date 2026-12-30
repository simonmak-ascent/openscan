/**
 * Shared body of the ZAP code plugins (zap-baseline, zap-full).
 *
 * The ZAP scripts write their JSON report to a file (writing it to /dev/stdout fails when
 * stdout is a pipe), so the plugin runs the script with -J into the evidence directory, then
 * parses the report back into raw findings. Extra plugin arguments from `plugins.args` are
 * appended after the target so operators can pass ZAP options (`-z`), a context file (`-n`),
 * a user (`-U`) or rule config (`-c`). It spreads `ctx.resolvedArgs`, so a
 * `{env:NAME}`/`{file:path}` reference is resolved while `ctx.args` stays the raw, recorded list.
 * ZAP's own data directory (add-ons, session DB) is redirected into the plugin work directory
 * through `ZAP_DATA_DIR` and removed after the run, so nothing is left under `$HOME`.
 */
import fs from "node:fs"
import path from "node:path"

import { parseZap } from "../../src/core/parsers/zap.ts"
import type { ExecResult, RawFinding, RunContext } from "../../src/core/plugin.ts"

export interface ZapScanOptions {
  /** The ZAP script on PATH, e.g. `zap-baseline.py`. */
  script: string
  /** Evidence label recorded on each finding, e.g. `zap-baseline/zap.json`. */
  evidence: string
  /** Report file name inside the evidence directory. */
  reportName?: string
}

export async function runZapScan(ctx: RunContext, options: ZapScanOptions): Promise<RawFinding[]> {
  const target = ctx.target.url
  if (target === undefined) throw new Error(`the ${options.script} plugin needs a URL target`)
  fs.mkdirSync(ctx.evidenceDir, { recursive: true })
  const report = path.join(ctx.evidenceDir, options.reportName ?? "zap.json")
  const zapHome = path.join(ctx.workDir, "zap-home")
  fs.mkdirSync(zapHome, { recursive: true })
  // Uncapped at the exec level: the code-plugin budget (scan.codeTimeoutMs) is the only wall bound.
  let result: ExecResult
  try {
    result = await ctx.exec(
      options.script,
      ["-J", report, `-t${target}`, ...ctx.resolvedArgs],
      { timeoutMs: 0, env: { ZAP_DATA_DIR: zapHome } },
    )
  } finally {
    try {
      fs.rmSync(zapHome, { recursive: true, force: true })
    } catch {
      // best-effort cleanup: a failure here must not hide the findings or the report error
    }
  }
  if (!fs.existsSync(report)) {
    // Only a code-budget abort is a clean timeout; an exec-level timeout with no report is an error.
    if (result.aborted === true) return []
    throw new Error(
      `ZAP wrote no report (exit ${String(result.code)}): ${result.stderr.slice(-500)}`,
    )
  }
  // The script writes the report itself; tighten it to the evidence contract (0600).
  fs.chmodSync(report, 0o600)
  return parseZap(fs.readFileSync(report, "utf8")).map((finding) => ({
    ...finding,
    evidence: options.evidence,
  }))
}
