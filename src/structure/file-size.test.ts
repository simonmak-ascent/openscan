import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/** Phase 0's modularity budget: no hand-written source file grows past this. */
export const LIMIT = 400

/**
 * The debt still to be paid down, seeded from the first run's own measurement and capped at the
 * measured count: an entry may only shrink, and must be deleted once the file is at or under LIMIT.
 */
export const ALLOWLIST: Record<string, number> = {
  "src/cli.test.ts": 1059,
  "src/cli.ts": 829,
  "src/docs-pages.test.ts": 474,
  "src/docs-pages.ts": 770,
  "src/docs-site.ts": 434,
}

export interface MeasuredFile {
  path: string
  lines: number
}

/** Every violation of the budget, as named messages; pure so the rule itself is testable. */
export function violations(
  files: MeasuredFile[],
  allowlist: Record<string, number> = ALLOWLIST,
  limit = LIMIT,
): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const file of files) {
    const cap = allowlist[file.path]
    if (cap === undefined) {
      if (file.lines > limit) problems.push(`${file.path}: ${file.lines} lines exceeds ${limit}`)
      continue
    }
    seen.add(file.path)
    if (file.lines > cap) {
      problems.push(`${file.path}: ${file.lines} lines exceeds its allowlisted cap ${cap}`)
    }
    if (file.lines <= limit) {
      problems.push(`${file.path}: ${file.lines} lines is at or under ${limit}; remove its allowlist entry`)
    }
  }
  for (const file of Object.keys(allowlist)) {
    if (!seen.has(file)) problems.push(`${file}: allowlisted but missing`)
  }
  return problems
}

function countLines(file: string): number {
  const text = fs.readFileSync(file, "utf8")
  if (text === "") return 0
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0)
}

function measure(root: string): MeasuredFile[] {
  const found: MeasuredFile[] = []
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") walk(full)
      } else if (entry.name.endsWith(".ts")) {
        found.push({ path: path.relative(root, full).split(path.sep).join("/"), lines: countLines(full) })
      }
    }
  }
  for (const base of ["src", "plugins"]) walk(path.join(root, base))
  return found.sort((a, b) => a.path.localeCompare(b.path))
}

describe("file-size budget", () => {
  it("holds for every source file", () => {
    expect(violations(measure(process.cwd()))).toEqual([])
  })

  it("fails a new oversized file, an allowlisted file that grows, and a stale entry", () => {
    const allowlist = { "src/big.ts": 450, "src/shrunk.ts": 401 }
    expect(violations([{ path: "src/new.ts", lines: 401 }], {})).toEqual([
      "src/new.ts: 401 lines exceeds 400",
    ])
    expect(violations([{ path: "src/big.ts", lines: 451 }, { path: "src/shrunk.ts", lines: 350 }], allowlist)).toEqual([
      "src/big.ts: 451 lines exceeds its allowlisted cap 450",
      "src/shrunk.ts: 350 lines is at or under 400; remove its allowlist entry",
    ])
    expect(violations([{ path: "src/big.ts", lines: 450 }], allowlist)).toEqual([
      "src/shrunk.ts: allowlisted but missing",
    ])
    expect(violations([{ path: "src/big.ts", lines: 450 }, { path: "src/shrunk.ts", lines: 401 }], allowlist)).toEqual([])
  })
})
