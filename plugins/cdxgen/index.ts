/**
 * cdxgen code plugin: writes a CycloneDX SBOM into evidence and reports one informational finding.
 */
import fs from "node:fs"
import path from "node:path"

import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the cdxgen plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const bom = path.join(ctx.evidenceDir, "bom.cdx.json")
    const result = await ctx.exec("cdxgen", ["-o", bom, target], { timeoutMs: 240_000 })
    if (result.code !== 0 || result.timedOut) {
      throw new Error(`cdxgen failed (exit ${String(result.code)}${result.timedOut ? ", timed out" : ""})`)
    }
    if (!fs.existsSync(bom)) {
      throw new Error(`cdxgen wrote no SBOM (exit ${String(result.code)})`)
    }
    fs.chmodSync(bom, 0o600)
    const size = fs.statSync(bom).size
    return [
      {
        rule: "sbom-generated",
        severity: "info",
        message: `CycloneDX SBOM written to evidence (${size} bytes); it is an inventory, not a vulnerability list`,
        evidence: "cdxgen/bom.cdx.json",
      },
    ]
  },
}

export default plugin
