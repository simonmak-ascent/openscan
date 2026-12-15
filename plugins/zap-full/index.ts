/**
 * ZAP full scan (active: includes attack rules), opt-in and only behind --allow-active.
 * The outer code-plugin budget (scan.codeTimeoutMs) is the hard cap.
 */
import { runZapScan } from "../_lib/zap-scan.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    return runZapScan(ctx, {
      script: "zap-full-scan.py",
      timeoutMs: 900_000,
      evidence: "zap-full/zap.json",
    })
  },
}

export default plugin
