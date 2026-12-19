import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

import { PluginManifestSchema } from "../../src/core/schema.ts"

import type { ExecResult, RunContext } from "../../src/core/plugin.ts"
import plugin from "./index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-sqlfluff-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const REPORT = JSON.stringify([
  {
    filepath: "sample.sql",
    violations: [
      { start_line_no: 1, start_line_pos: 8, code: "AM04", description: "Unknown number of result columns", name: "ambiguous.column_count" },
    ],
  },
])

function fakeContext(exec: (args: string[]) => ExecResult, args: string[] = []): { ctx: RunContext; seen: string[][] } {
  const target = tempDir()
  const evidenceDir = tempDir()
  const seen: string[][] = []
  const ctx: RunContext = {
    runId: "test-run",
    target: { id: "t", kind: "path", path: target },
    workDir: tempDir(),
    evidenceDir,
    log: () => {},
    trace: () => {},
    args,
    resolvedArgs: args,
    signal: new AbortController().signal,
    exec: async (command, argv) => {
      seen.push([command, ...argv])
      return exec(argv)
    },
  }
  return { ctx, seen }
}

describe("sqlfluff code plugin", () => {
  it("parses as a valid manifest with an https homepage and a licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })

  it("defaults to the ansi dialect, writes evidence 0600 and maps violations", async () => {
    const { ctx, seen } = fakeContext(() => ({
      code: 1, signal: null, stdout: REPORT, stderr: "", timedOut: false, truncated: false,
    }))
    const findings = await plugin.run(ctx)
    const argv = seen[0] ?? []
    expect(argv.slice(0, 5)).toEqual(["sqlfluff", "lint", "--format", "json", "--dialect"])
    expect(argv[5]).toBe("ansi")
    expect(argv[argv.length - 1]).toBe(ctx.target.path)
    expect(findings[0]).toMatchObject({ rule: "AM04", severity: "low", file: "sample.sql", line: 1, column: 8 })
    expect(findings[0]?.evidence).toBe("sqlfluff/sqlfluff.json")
    expect(fs.statSync(path.join(ctx.evidenceDir, "sqlfluff.json")).mode & 0o777).toBe(0o600)
  })

  it("lets an operator --dialect replace the default and inserts args before the target", async () => {
    const { ctx, seen } = fakeContext(
      () => ({ code: 0, signal: null, stdout: "[]", stderr: "", timedOut: false, truncated: false }),
      ["--dialect", "postgres"],
    )
    expect(await plugin.run(ctx)).toEqual([])
    const argv = seen[0] ?? []
    expect(argv).toEqual(["sqlfluff", "lint", "--format", "json", "--dialect", "postgres", ctx.target.path])
  })
})

describe("sqlfluff integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("sqlfluff"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("sqlfluff", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
