/**
 * ZAP baseline (passive: spider + passive rules), as a code plugin over the shared ZAP module.
 */
import { runZapScan } from "../_lib/zap-scan.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    return runZapScan(ctx, {
      script: "zap-baseline.py",
      timeoutMs: 240_000,
      evidence: "zap-baseline/zap.json",
    })
  },
}

export default plugin
