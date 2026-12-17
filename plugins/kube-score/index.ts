/**
 * kube-score code plugin: discovers YAML manifests under the target and scores them as one
 * SARIF report through the shared sarif parser.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import { parseOutput } from "../../src/core/parsers/index.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const MAX_FILES = 300
const SKIP_DIRS = new Set([".git", "node_modules", ".openscan", "dist", "target"])

function findManifests(root: string): string[] {
  const found: string[] = []
  const stack = [root]
  while (stack.length > 0 && found.length <= MAX_FILES) {
    const dir = stack.pop()
    if (dir === undefined) break
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) stack.push(full)
      } else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) {
        found.push(full)
        if (found.length > MAX_FILES) break
      }
    }
  }
  const truncated = found.length > MAX_FILES
  found.sort()
  return [...found.slice(0, MAX_FILES), ...(truncated ? ["__TRUNCATED__"] : [])]
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the kube-score plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const discovered = findManifests(target)
    const truncated = discovered[discovered.length - 1] === "__TRUNCATED__"
    const files = truncated ? discovered.slice(0, -1) : discovered
    if (truncated) {
      ctx.log(`kube-score: more than ${MAX_FILES} YAML files found; the scan covers the first ${MAX_FILES} (sorted)`)
      ctx.trace("files-capped", { limit: MAX_FILES })
    }
    if (files.length === 0) return []
    const result = await ctx.exec("kube-score", ["score", "--output-format", "sarif", ...files], {
      timeoutMs: 240_000,
    })
    if (result.stdout.trim() === "") {
      if (result.code === 0) return []
      throw new Error(`kube-score produced no SARIF (exit ${String(result.code)})`)
    }
    writePrivate(path.join(ctx.evidenceDir, "kube-score.sarif"), result.stdout)
    return parseOutput("sarif", result.stdout, { plugin: "kube-score", evidence: ["kube-score/kube-score.sarif"] })
  },
}

export default plugin
