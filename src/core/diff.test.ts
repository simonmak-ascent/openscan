import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { GIT_RANGE, changedFiles, parseDiff, parseNameStatus, relativeTo, withinRange } from "./diff.ts"

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,2 +1,3 @@
 unchanged
+added one
+added two
@@ -10,0 +12,1 @@
+added later
@@ -19,0 +20,2 @@
+++ b/not-a-header
+real added
diff --git a/src/gone.ts b/src/gone.ts
deleted file mode 100644
--- a/src/gone.ts
+++ /dev/null
@@ -1,3 +0,0 @@
-old
-old
-old
diff --git a/src/old.ts b/src/new.ts
similarity index 90%
rename from src/old.ts
rename to src/new.ts
--- a/src/old.ts
+++ b/src/new.ts
@@ -5,0 +6,2 @@
+line six
+line seven
`

describe("parseDiff", () => {
  const changed = parseDiff(DIFF)

  it("collects added ranges per file, ignores deletions and drops deleted files", () => {
    expect(changed).toEqual([
      { file: "src/a.ts", lines: [[2, 3], [12, 12], [20, 21]] },
      { file: "src/new.ts", lines: [[6, 7]] },
    ])
  })

  it("returns nothing for an empty diff", () => {
    expect(parseDiff("")).toEqual([])
  })
})

describe("withinRange", () => {
  const changed = parseDiff(DIFF)

  it("accepts a line inside an added range, a changed file without a line, and nothing else", () => {
    expect(withinRange("src/a.ts", 2, changed)).toBe(true)
    expect(withinRange("src/a.ts", 12, changed)).toBe(true)
    expect(withinRange("src/a.ts", 4, changed)).toBe(false)
    expect(withinRange("src/a.ts", undefined, changed)).toBe(true)
    expect(withinRange("src/new.ts", 6, changed)).toBe(true)
    expect(withinRange("src/other.ts", 6, changed)).toBe(false)
    expect(withinRange("src/gone.ts", 1, changed)).toBe(false)
  })
})

describe("relativeTo", () => {
  it("normalises absolute and relative paths against the target root", () => {
    expect(relativeTo("/repo", "/repo/src/a.ts")).toBe("src/a.ts")
    expect(relativeTo("/repo", "src/a.ts")).toBe("src/a.ts")
    expect(relativeTo("/repo", "../repo/src/a.ts")).toBe("src/a.ts")
  })
})

describe("parseNameStatus", () => {
  it("keeps every changed path but deleted ones, taking the new side of a rename", () => {
    expect(
      parseNameStatus(
        ["M\tsrc/a.ts", "A\tsrc/new.ts", "D\tsrc/gone.ts", "R100\tsrc/old.ts\tsrc/renamed.ts", "B\tsrc/bin.dat", ""].join("\n"),
      ),
    ).toEqual(["src/a.ts", "src/new.ts", "src/renamed.ts", "src/bin.dat"])
  })
})

describe("GIT_RANGE", () => {
  it("accepts revisions and ranges but never a flag or a space", () => {
    for (const range of ["HEAD", "origin/main...HEAD", "HEAD~2", "v1.0.0..main", "main@{1}", "@", "@{-1}"]) {
      expect(GIT_RANGE.test(range), range).toBe(true)
    }
    for (const range of ["--cached", "-n1", "", "HEAD main", "--output=/x"]) {
      expect(GIT_RANGE.test(range), range).toBe(false)
    }
  })
})

describe("changedFiles", () => {
  it("never runs a target-configured textconv command", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-diff-textconv-"))
    try {
      const sentinel = path.join(root, "SENTINEL")
      const git = (...gitArgs: string[]): void => {
        execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...gitArgs], { stdio: "ignore" })
      }
      git("init")
      fs.writeFileSync(path.join(root, ".gitattributes"), "*.txt diff=evil\n")
      git("config", "diff.evil.textconv", `sh -c 'echo x > ${sentinel}; echo converted'`)
      fs.writeFileSync(path.join(root, "note.txt"), "one\n")
      git("add", ".")
      git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "one")
      fs.writeFileSync(path.join(root, "note.txt"), "one\ntwo\n")
      git("add", ".")
      git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "two")
      const changed = changedFiles(root, "HEAD~1..HEAD")
      expect(changed).toContainEqual({ file: "note.txt", lines: [[2, 2]] })
      expect(fs.existsSync(sentinel)).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("includes a mode-only change that has no textual hunk", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-diff-"))
    try {
      const git = (...gitArgs: string[]): void => {
        execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...gitArgs], { stdio: "ignore" })
      }
      git("init")
      fs.writeFileSync(path.join(root, "run.sh"), "echo hi\n")
      git("add", ".")
      git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "init")
      fs.chmodSync(path.join(root, "run.sh"), 0o755)
      expect(changedFiles(root, "HEAD")).toContainEqual({ file: "run.sh", lines: [] })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
