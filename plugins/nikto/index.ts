/**
 * Nikto as a code plugin: it writes its XML report to a file, so the shared file-report helper
 * runs it against the URL target and parses the report back. XML, not JSON: nikto's JSON writer
 * is intermittent and absent before 2.6, while XML exists in every version.
 */
import { runFileReport } from "../_lib/file-report.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.url
    if (target === undefined) throw new Error("the nikto plugin needs a URL target")
    return runFileReport(ctx, {
      command: "nikto",
      args: ["-h", "{target}", "-o", "{report}", "-Format", "xml", "-nointeractive"],
      target,
      parser: "nikto-xml",
      reportName: "nikto.xml",
      evidence: "nikto/nikto.xml",
    })
  },
}

export default plugin
