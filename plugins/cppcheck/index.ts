/**
 * Cppcheck code plugin: runs cppcheck with SARIF output (written to stderr), keeps the raw
 * report as evidence and parses it through the shared sarif parser.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import { parseOutput } from "../../src/core/parsers/index.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the cppcheck plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const reportPath = path.join(ctx.workDir, "cppcheck.sarif")
    const result = await ctx.exec(
      "cppcheck",
      [
        "--enable=warning,style,performance,portability",
        "--output-format=sarif",
        "--quiet",
        `--output-file=${reportPath}`,
        target,
      ],
      { timeoutMs: 240_000 },
    )
    let text = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, "utf8") : ""
    if (text.trim() === "") text = result.stderr.trim() !== "" ? result.stderr : result.stdout
    if (text.trim() === "") {
      if (result.code === 0) return []
      throw new Error(`cppcheck produced no SARIF (exit ${String(result.code)})`)
    }
    writePrivate(path.join(ctx.evidenceDir, "cppcheck.sarif"), text)
    return parseOutput("sarif", text, {
      plugin: "cppcheck",
      evidence: ["cppcheck/cppcheck.sarif"],
    })
  },
}

export default plugin
