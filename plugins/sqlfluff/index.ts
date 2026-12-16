/**
 * SQLFluff code plugin: lints the target with JSON output, defaulting the dialect to `ansi`.
 * Operator args from `plugins.args` are inserted before the target; a `--dialect` override
 * replaces the default.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import { assertJsonDepth } from "../../src/core/parsers/index.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

interface SqlfluffViolation {
  start_line_no?: number
  start_line_pos?: number
  code?: string
  description?: string
  name?: string
}

interface SqlfluffFile {
  filepath?: string
  violations?: SqlfluffViolation[]
}

function toRelative(target: string, file: string | undefined): string | undefined {
  if (file === undefined) return undefined
  const relative = path.isAbsolute(file) ? path.relative(target, file) : file
  return relative.split(/[\\/]/).join("/")
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the sqlfluff plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const operatorArgs = [...ctx.args]
    const hasDialect = operatorArgs.some(
      (arg) => arg === "--dialect" || arg.startsWith("--dialect="),
    )
    const dialectArgs = hasDialect ? [] : ["--dialect", "ansi"]
    const result = await ctx.exec(
      "sqlfluff",
      ["lint", "--format", "json", ...dialectArgs, ...operatorArgs, target],
      { timeoutMs: 240_000 },
    )
    if (result.stdout.trim() === "") {
      if (result.code === 0 || result.code === 1) return []
      throw new Error(`sqlfluff exited ${String(result.code)} without JSON output`)
    }
    writePrivate(path.join(ctx.evidenceDir, "sqlfluff.json"), result.stdout)
    assertJsonDepth(result.stdout)
    let report: unknown
    try {
      report = JSON.parse(result.stdout)
    } catch {
      throw new Error("sqlfluff output is not JSON")
    }
    if (!Array.isArray(report)) throw new Error("sqlfluff-json: expected an array of files")
    const findings: RawFinding[] = []
    for (const file of report as SqlfluffFile[]) {
      for (const violation of file.violations ?? []) {
        const rel = toRelative(target, file.filepath)
        findings.push({
          rule: violation.code ?? "sqlfluff",
          ...(violation.name !== undefined ? { title: violation.name } : {}),
          severity: "low",
          message: violation.description ?? "sqlfluff violation",
          ...(rel !== undefined ? { file: rel } : {}),
          ...(violation.start_line_no !== undefined ? { line: violation.start_line_no } : {}),
          ...(violation.start_line_pos !== undefined ? { column: violation.start_line_pos } : {}),
          evidence: "sqlfluff/sqlfluff.json",
        })
      }
    }
    return findings
  },
}

export default plugin
