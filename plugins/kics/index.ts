/**
 * KICS as a code plugin: it writes results.json into an output directory, so the shared
 * file-report helper runs it against the target and parses the report back.
 */
import { runFileReport } from "../_lib/file-report.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the kics plugin needs a path target")
    return runFileReport(ctx, {
      command: "kics",
      args: ["scan", "-p", "{target}", "--report-formats", "json", "-o", "{reportDir}"],
      target,
      parser: "kics-json",
      reportName: "results.json",
      evidence: "kics/results.json",
    })
  },
}

export default plugin
