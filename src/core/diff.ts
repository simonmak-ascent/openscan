/** Diff scoping: which lines of which files a git range touched. */
import { execFileSync } from "node:child_process"
import path from "node:path"

export interface ChangedFile {
  /** Repo-relative POSIX path. */
  file: string
  /** Added line ranges, inclusive; empty when the file changed without adding lines. */
  lines: [number, number][]
}

/** One git revision expression. It may never start with `-`, so it cannot become a flag. */
export const GIT_RANGE = /^[^\s-][^\s]*$/

/** Output shape options pinned so paths are unquoted, `b/`-prefixed and target-relative. */
const DIFF_CONFIG = [
  "-c",
  "core.quotePath=false",
  "-c",
  "diff.noprefix=false",
  "-c",
  "diff.mnemonicPrefix=false",
]

function git(root: string, args: string[]): string {
  return execFileSync("git", ["-C", root, ...DIFF_CONFIG, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
}

/** Parse `git diff --unified=0` into per-file added ranges. */
export function parseDiff(diff: string): ChangedFile[] {
  const files = new Map<string, number[]>()
  let current: string | undefined
  let next = 0
  let remaining = 0
  for (const line of diff.split(/\r?\n/)) {
    if (remaining > 0) {
      const added = current === undefined ? undefined : files.get(current)
      if (line.startsWith("+")) {
        added?.push(next)
        next += 1
        remaining -= 1
      } else if (line.startsWith(" ")) {
        next += 1
        remaining -= 1
      }
      // A removed line consumes the old side only, and "\ No newline" consumes nothing.
      continue
    }
    if (line.startsWith("+++ /dev/null")) {
      current = undefined
      continue
    }
    const header = /^\+\+\+ b\/(.*)$/.exec(line)
    if (header?.[1] !== undefined) {
      current = header[1]
      if (!files.has(current)) files.set(current, [])
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk?.[1] !== undefined) {
      next = Number(hunk[1])
      remaining = hunk[2] === undefined ? 1 : Number(hunk[2])
    }
  }
  return [...files].map(([file, added]) => {
    const lines: [number, number][] = []
    for (const start of added) {
      const last = lines[lines.length - 1]
      if (last !== undefined && start === last[1] + 1) last[1] = start
      else lines.push([start, start])
    }
    return { file, lines }
  })
}

/** Changed paths from `git diff --name-status`, including binary, mode-only and renamed files. */
export function parseNameStatus(output: string): string[] {
  const files: string[] = []
  for (const line of output.split(/\r?\n/)) {
    if (line === "") continue
    const [status, first, second] = line.split("\t")
    if (status === undefined || first === undefined || status.startsWith("D")) continue
    files.push(status.startsWith("R") || status.startsWith("C") ? (second ?? first) : first)
  }
  return files
}

/** The git range's changed files in the repository at `root`, target-relative. */
export function changedFiles(root: string, range: string): ChangedFile[] {
  const common = ["--relative", "--no-color", "--no-ext-diff", "--no-textconv", range, "--"]
  const byFile = new Map(
    parseDiff(git(root, ["diff", "--unified=0", ...common])).map((entry) => [entry.file, entry.lines]),
  )
  for (const file of parseNameStatus(git(root, ["diff", "--name-status", ...common]))) {
    if (!byFile.has(file)) byFile.set(file, [])
  }
  return [...byFile].map(([file, lines]) => ({ file, lines }))
}

/** A finding path as a POSIX path relative to the target root, whichever form the tool printed. */
export function relativeTo(root: string, file: string): string {
  const absolute = path.isAbsolute(file) ? file : path.resolve(root, file)
  return path.relative(root, absolute).split(path.sep).join("/")
}

/** True when the file changed and, given a line, that line is inside an added range. */
export function withinRange(file: string, line: number | undefined, changed: readonly ChangedFile[]): boolean {
  const entry = changed.find((candidate) => candidate.file === file)
  if (entry === undefined) return false
  if (line === undefined) return true
  return entry.lines.some(([start, end]) => line >= start && line <= end)
}
