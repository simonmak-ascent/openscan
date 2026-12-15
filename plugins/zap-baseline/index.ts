/**
 * ZAP baseline as a code plugin: the script writes its JSON report to a file (writing it to
 * /dev/stdout fails when stdout is a pipe), so the plugin runs it with -J into the evidence
 * directory and parses the report back.
 */
import fs from "node:fs"
import path from "node:path"

import { parseZap } from "../../src/core/parsers/zap.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.url
    if (target === undefined) throw new Error("the zap-baseline plugin needs a URL target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const report = path.join(ctx.evidenceDir, "zap.json")
    const result = await ctx.exec("zap-baseline.py", ["-J", report, `-t${target}`], {
      timeoutMs: 240_000,
    })
    if (!fs.existsSync(report)) {
      throw new Error(
        `ZAP wrote no report (exit ${String(result.code)}): ${result.stderr.slice(-500)}`,
      )
    }
    // The script writes the report itself; tighten it to the evidence contract (0600).
    fs.chmodSync(report, 0o600)
    return parseZap(fs.readFileSync(report, "utf8")).map((finding) => ({
      ...finding,
      evidence: "zap-baseline/zap.json",
    }))
  },
}

export default plugin
