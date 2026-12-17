/**
 * cyclonedx-cli code plugin: validates a CycloneDX BOM file and reports a fixed-text finding
 * when validation fails. The tool echoes the BOM in its report, so the raw log stays in
 * evidence (0600) and never in a finding.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the cyclonedx plugin needs a BOM file path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const result = await ctx.exec(
      "cyclonedx",
      ["validate", "--input-file", target, "--input-format", "json", "--fail-on-errors"],
      { timeoutMs: 120_000 },
    )
    if (result.code === 0) return []
    const log = `${result.stdout}${result.stderr}`
    if (log.trim() !== "") writePrivate(path.join(ctx.evidenceDir, "validate.log"), log)
    // Exit 1 covers both an invalid BOM and an I/O/usage error, so the report text decides:
    // only a documented validation failure is a finding; anything else is a plugin error.
    if (!log.includes("Validation failed")) {
      throw new Error(`cyclonedx-cli could not validate the BOM (exit ${String(result.code)})`)
    }
    return [
      {
        rule: "invalid-bom",
        severity: "medium",
        message: "the CycloneDX BOM failed schema validation; details are in the evidence log",
        evidence: "cyclonedx/validate.log",
      },
    ]
  },
}

export default plugin
