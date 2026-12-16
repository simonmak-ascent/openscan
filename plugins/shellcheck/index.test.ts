import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { ExecResult, RunContext } from "../../src/core/plugin.ts"
import plugin from "./index.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-shellcheck-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const REPORT = JSON.stringify({
  comments: [
    { file: "sample.sh", line: 3, column: 6, level: "info", code: 2086, message: "Double quote to prevent globbing" },
    { file: "sample.sh", line: 4, column: 8, level: "warning", code: 2115, message: "Use ${var:?}" },
  ],
})

function fakeContext(
  target: string,
  exec: (args: string[]) => ExecResult,
): { ctx: RunContext; seen: string[][] } {
  const evidenceDir = tempDir()
  const seen: string[][] = []
  const ctx: RunContext = {
    runId: "test-run",
    target: { id: "t", kind: "path", path: target },
    workDir: tempDir(),
    evidenceDir,
    log: () => {},
    trace: () => {},
    args: [],
    signal: new AbortController().signal,
    exec: async (command, args) => {
      seen.push([command, ...args])
      return exec(args)
    },
  }
  return { ctx, seen }
}

describe("shellcheck code plugin", () => {
  it("discovers shell files and ignores non-shell ones, node_modules and non-shell trees", async () => {
    const target = tempDir()
    fs.writeFileSync(path.join(target, "sample.sh"), "#!/bin/bash\necho $x\n")
    fs.writeFileSync(path.join(target, "tool"), "#!/usr/bin/env bash\necho ok\n")
    fs.writeFileSync(path.join(target, "notes.txt"), "not shell\n")
    fs.mkdirSync(path.join(target, "node_modules"))
    fs.writeFileSync(path.join(target, "node_modules", "skip.sh"), "#!/bin/bash\n")
    const { ctx, seen } = fakeContext(target, (args) => {
      const files = args.slice(args.indexOf("--") + 1)
      expect(files).toHaveLength(2)
      expect(files.some((f) => f.includes("node_modules"))).toBe(false)
      expect(files.some((f) => f.endsWith("notes.txt"))).toBe(false)
      return { code: 1, signal: null, stdout: REPORT, stderr: "", timedOut: false, truncated: false }
    })
    const findings = await plugin.run(ctx)
    expect(seen[0]?.slice(0, 5)).toEqual(["shellcheck", "--format=json1", "--norc", "-x", "--"])
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "SC2086", severity: "low", file: "sample.sh", line: 3, column: 6 })
    expect(findings[1]).toMatchObject({ rule: "SC2115", severity: "medium" })
    expect(findings[0]?.evidence).toBe("shellcheck/shellcheck.json")
    expect(fs.statSync(path.join(ctx.evidenceDir, "shellcheck.json")).mode & 0o777).toBe(0o600)
  })

  it("returns no findings without spawning on a tree with no shell files", async () => {
    const target = tempDir()
    fs.writeFileSync(path.join(target, "readme.md"), "hello\n")
    const { ctx, seen } = fakeContext(target, () => {
      throw new Error("must not spawn")
    })
    expect(await plugin.run(ctx)).toEqual([])
    expect(seen).toHaveLength(0)
  })
})
