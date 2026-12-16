/**
 * Wapiti as a code plugin: it writes its JSON report to a file, so the shared file-report
 * helper runs it against the URL target and parses the report back.
 */
import { runFileReport } from "../_lib/file-report.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.url
    if (target === undefined) throw new Error("the wapiti plugin needs a URL target")
    return runFileReport(ctx, {
      command: "wapiti",
      args: ["-u", "{target}", "-f", "json", "-o", "{report}"],
      target,
      parser: "wapiti-json",
      reportName: "wapiti.json",
      evidence: "wapiti/wapiti.json",
    })
  },
}

export default plugin
