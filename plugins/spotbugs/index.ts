/**
 * SpotBugs code plugin: discovers compiled classes under the target, runs SpotBugs with SARIF
 * output into the evidence directory and parses it through the shared sarif parser.
 */
import fs from "node:fs"
import path from "node:path"

import { parseOutput } from "../../src/core/parsers/index.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

const MAX_CLASS_ROOTS = 100
const SKIP_DIRS = new Set([".git", "node_modules", ".openscan", "dist"])

/**
 * Outermost classpath roots: a directory that directly contains .class files is recorded and not
 * descended into, so SpotBugs gets the root (com/) once rather than every leaf package and never
 * the same classes twice.
 */
function findClassDirs(root: string): { roots: string[]; truncated: boolean } {
  const found: string[] = []
  const stack = [root]
  while (stack.length > 0 && found.length <= MAX_CLASS_ROOTS) {
    const dir = stack.pop()
    if (dir === undefined) break
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    if (entries.some((entry) => entry.isFile() && entry.name.endsWith(".class"))) {
      found.push(dir)
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) stack.push(path.join(dir, entry.name))
    }
  }
  const truncated = found.length > MAX_CLASS_ROOTS
  return { roots: found.slice(0, MAX_CLASS_ROOTS).sort(), truncated }
}

/** SpotBugs reports are normally small; refuse to read an unbounded file into memory. */
const MAX_REPORT_BYTES = 10 * 1024 * 1024

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the spotbugs plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const { roots: classDirs, truncated } = findClassDirs(target)
    if (truncated) {
      ctx.log(`spotbugs: more than ${MAX_CLASS_ROOTS} class roots found; the scan covers the first ${MAX_CLASS_ROOTS} (sorted)`)
      ctx.trace("files-capped", { limit: MAX_CLASS_ROOTS })
    }
    if (classDirs.length === 0) {
      return [
        {
          rule: "no-compiled-classes",
          severity: "info",
          message: "no compiled .class files under the target; compile the project (or point at its build output) before a SpotBugs scan",
        },
      ]
    }
    const report = path.join(ctx.evidenceDir, "spotbugs.sarif")
    const result = await ctx.exec(
      "spotbugs",
      ["-textui", "-sarif", `-output`, report, ...classDirs],
      { timeoutMs: 240_000 },
    )
    if (!fs.existsSync(report)) {
      throw new Error(`SpotBugs wrote no SARIF report (exit ${String(result.code)})`)
    }
    fs.chmodSync(report, 0o600)
    if (fs.statSync(report).size > MAX_REPORT_BYTES) {
      throw new Error(`SpotBugs SARIF report exceeds ${MAX_REPORT_BYTES} bytes`)
    }
    return parseOutput("sarif", fs.readFileSync(report, "utf8"), {
      plugin: "spotbugs",
      evidence: ["spotbugs/spotbugs.sarif"],
    })
  },
}

export default plugin
