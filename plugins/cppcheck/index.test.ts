import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

import type { ExecResult, RunContext } from "../../src/core/plugin.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import plugin from "./index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-cppcheck-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const SARIF = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "Cppcheck", rules: [{ id: "uninitvar", shortDescription: { text: "uninitvar" } }] } },
      results: [
        {
          ruleId: "uninitvar",
          level: "error",
          message: { text: "Uninitialized variable: x" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "sample.c" }, region: { startLine: 3 } } }],
        },
      ],
    },
  ],
})

function makeCtx(
  out: Partial<ExecResult> = {},
  report: string | null = SARIF,
): { ctx: RunContext; calls: string[][] } {
  const calls: string[][] = []
  const workDir = tempDir()
  const ctx: RunContext = {
    runId: "cpp-run",
    target: { id: "cpp", kind: "path", path: tempDir() },
    workDir,
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args) => {
      calls.push([command, ...args])
      const fileArg = args.find((arg) => arg.startsWith("--output-file="))
      if (report !== null && fileArg !== undefined) {
        fs.writeFileSync(fileArg.slice("--output-file=".length), report)
      }
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false, ...out }
    },
  }
  return { ctx, calls }
}

describe("cppcheck code plugin", () => {
  it("is an opt-in GPL code plugin carrying the licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.kind).toBe("code")
    expect(manifest.links?.license).toBe("GPL-3.0-or-later")
    expect(manifest.capabilities).toEqual(["sast"])
  })

  it("reads SARIF from stderr, keeps the raw report as 0600 evidence and parses it", async () => {
    const { ctx, calls } = makeCtx()
    const findings = await plugin.run(ctx)
    expect(calls[0]?.[0]).toBe("cppcheck")
    expect(calls[0]).toContain("--output-format=sarif")
    expect(calls[0]?.some((arg) => arg.startsWith("--output-file="))).toBe(true)
    expect(findings[0]).toMatchObject({ rule: "uninitvar", severity: "high", file: "sample.c", line: 3 })
    expect(findings[0]?.evidence).toBe("cppcheck/cppcheck.sarif")
    expect(fs.statSync(path.join(ctx.evidenceDir, "cppcheck.sarif")).mode & 0o777).toBe(0o600)
    expect(fs.readFileSync(path.join(ctx.evidenceDir, "cppcheck.sarif"), "utf8")).toBe(SARIF)
  })

  it("returns no findings on a clean run and throws when a failing run emitted nothing", async () => {
    expect(await plugin.run(makeCtx({}, null).ctx)).toEqual([])
    await expect(plugin.run(makeCtx({ code: 1 }, null).ctx)).rejects.toThrow(/produced no SARIF/)
  })
})

describe("cppcheck integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("cppcheck"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("cppcheck", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
