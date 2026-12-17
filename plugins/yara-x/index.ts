/**
 * yara-x code plugin: yr needs --recursive for a directory target and refuses it for a file,
 * so the target is stat'ed first. JSON output goes through the shared yara-json parser, which
 * never copies matched strings.
 */
import fs from "node:fs"
import path from "node:path"

import { parseYaraJson } from "../../src/core/parsers/yara.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the yara-x plugin needs a path target")
    const rules = path.join(import.meta.dirname, "assets", "rules")
    const recursive = fs.statSync(target).isDirectory()
    const args = ["scan", "-o", "json", ...(recursive ? ["--recursive"] : []), rules, target]
    const result = await ctx.exec("yr", args, { timeoutMs: 240_000 })
    if (result.code !== 0 || result.timedOut) {
      throw new Error(`yr failed (exit ${String(result.code)}${result.timedOut ? ", timed out" : ""})`)
    }
    return parseYaraJson(result.stdout)
  },
}

export default plugin
