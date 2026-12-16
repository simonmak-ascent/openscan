/**
 * Nikto as a code plugin: it writes its JSON report to a file, so the shared file-report helper
 * runs it against the URL target and parses the report back.
 */
import { runFileReport } from "../_lib/file-report.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.url
    if (target === undefined) throw new Error("the nikto plugin needs a URL target")
    return runFileReport(ctx, {
      command: "nikto",
      args: ["-h", "{target}", "-o", "{report}", "-Format", "json", "-nointeractive"],
      target,
      parser: "nikto-json",
      reportName: "nikto.json",
      evidence: "nikto/nikto.json",
    })
  },
}

export default plugin
