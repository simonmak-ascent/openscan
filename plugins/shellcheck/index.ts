/**
 * ShellCheck code plugin: discovers shell files under the target, runs shellcheck in batches
 * with `--format=json1`, writes the raw JSON to evidence and maps comments to raw findings.
 * Source excerpts are never copied into a finding.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import { assertJsonDepth } from "../../src/core/parsers/index.ts"
import type { PluginModule, RawFinding, RunContext, Severity } from "../../src/core/plugin.ts"

const MAX_FILES = 500
const BATCH_SIZE = 100
const SKIP_DIRS = new Set([".git", "node_modules", ".openscan", "dist", "target"])

interface ShellcheckComment {
  file?: string
  line?: number
  column?: number
  level?: string
  code?: number
  message?: string
}

interface ShellcheckReport {
  comments?: ShellcheckComment[]
}

const SHELLCHECK_LEVELS: Record<string, Severity> = {
  error: "high",
  warning: "medium",
  info: "low",
}

function severityFromShellcheck(level: string | undefined): Severity {
  return SHELLCHECK_LEVELS[(level ?? "").toLowerCase()] ?? "info"
}

function looksLikeShell(file: string): boolean {
  if (/\.(sh|bash)$/i.test(file)) return true
  let head: string
  try {
    const fd = fs.openSync(file, "r")
    const buffer = Buffer.alloc(128)
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0)
    fs.closeSync(fd)
    head = buffer.subarray(0, read).toString("utf8")
  } catch {
    return false
  }
  const first = head.split("\n")[0] ?? ""
  return /^#!.*\b(?:ba|da|k|z)?sh\b/.test(first)
}

function findShellFiles(root: string): { files: string[]; truncated: boolean } {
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
      } else if (entry.isFile() && looksLikeShell(full)) {
        found.push(full)
        if (found.length > MAX_FILES) break
      }
    }
  }
  const truncated = found.length > MAX_FILES
  return { files: found.slice(0, MAX_FILES).sort(), truncated }
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the shellcheck plugin needs a path target")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const { files, truncated } = findShellFiles(target)
    if (truncated) {
      ctx.log(`shellcheck: more than ${MAX_FILES} shell files found; the scan covers the first ${MAX_FILES} (sorted)`)
      ctx.trace("files-capped", { limit: MAX_FILES })
    }
    if (files.length === 0) return []
    const findings: RawFinding[] = []
    let batchIndex = 0
    for (let start = 0; start < files.length; start += BATCH_SIZE) {
      batchIndex += 1
      const batch = files.slice(start, start + BATCH_SIZE)
      const result = await ctx.exec(
        "shellcheck",
        ["--format=json1", "--norc", "-x", "--", ...batch],
        { timeoutMs: 240_000 },
      )
      const name = batchIndex === 1 ? "shellcheck.json" : `shellcheck-${batchIndex}.json`
      const label = `shellcheck/${name}`
      if (result.stdout.trim() !== "") {
        writePrivate(path.join(ctx.evidenceDir, name), result.stdout)
      }
      if (result.stdout.trim() === "") {
        if (result.code === 0 || result.code === 1) continue
        throw new Error(`shellcheck exited ${String(result.code)} without JSON output`)
      }
      assertJsonDepth(result.stdout)
      let report: ShellcheckReport
      try {
        report = JSON.parse(result.stdout) as ShellcheckReport
      } catch {
        throw new Error("shellcheck output is not JSON")
      }
      for (const comment of report.comments ?? []) {
        const file =
          comment.file === undefined
            ? undefined
            : path.isAbsolute(comment.file)
              ? path.relative(target, comment.file).split(/[\\/]/).join("/")
              : comment.file
        findings.push({
          rule: `SC${String(comment.code ?? 0)}`,
          severity: severityFromShellcheck(comment.level),
          message: comment.message ?? "shellcheck finding",
          ...(file !== undefined ? { file } : {}),
          ...(comment.line !== undefined ? { line: comment.line } : {}),
          ...(comment.column !== undefined ? { column: comment.column } : {}),
          evidence: label,
        })
      }
    }
    return findings
  },
}

export default plugin
