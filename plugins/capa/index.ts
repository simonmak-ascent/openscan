/**
 * capa code plugin: a code plugin because the rule set is operator-supplied and must be placed
 * before the sample path (`capa -j -r <rules> <target>`); plugins.args on a command adapter would
 * land after the runner's `--`, where capa reads them as sample paths.
 */
import { parseCapaJson } from "../../src/core/parsers/capa.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the capa plugin needs a path target")
    if (ctx.args.length === 0) {
      throw new Error("the capa plugin needs a rule path: pass -r <rules dir> through plugins.args")
    }
    const result = await ctx.exec("capa", ["-j", ...ctx.args, target], { timeoutMs: 600_000 })
    if (result.code !== 0 || result.timedOut) {
      throw new Error(`capa failed (exit ${String(result.code)}${result.timedOut ? ", timed out" : ""})`)
    }
    return parseCapaJson(result.stdout)
  },
}

export default plugin
