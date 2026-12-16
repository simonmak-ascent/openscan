/**
 * Kubescape as a code plugin: it writes a JSON report to a file, so the shared file-report
 * helper runs it against the path target and parses the report back.
 */
import { runFileReport } from "../_lib/file-report.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the kubescape plugin needs a path target")
    return runFileReport(ctx, {
      command: "kubescape",
      args: ["scan", "{target}", "--format", "json", "--output", "{report}"],
      target,
      parser: "kubescape-json",
      reportName: "kubescape.json",
      evidence: "kubescape/kubescape.json",
    })
  },
}

export default plugin
