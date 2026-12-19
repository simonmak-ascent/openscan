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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-spotbugs-"))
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
      tool: { driver: { name: "SpotBugs", rules: [{ id: "WEAK_MESSAGE_DIGEST_MD5", shortDescription: { text: "MD5" } }] } },
      results: [
        {
          ruleId: "WEAK_MESSAGE_DIGEST_MD5",
          level: "warning",
          message: { text: "MD5 is a weak hash" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "A.java" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})

function makeCtx(files: Record<string, string>, out: Partial<ExecResult> = {}, writeReport = true): { ctx: RunContext; calls: string[][] } {
  const target = tempDir()
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(target, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "sb-run",
    target: { id: "s", kind: "path", path: target },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args) => {
      calls.push([command, ...args])
      if (writeReport) {
        const i = args.indexOf("-output")
        if (i >= 0 && args[i + 1] !== undefined) fs.writeFileSync(args[i + 1], SARIF)
      }
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false, ...out }
    },
  }
  return { ctx, calls }
}

describe("spotbugs code plugin", () => {
  it("parses as a valid manifest with an https homepage and a licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })

  it("returns one info finding and does not spawn when no classes exist", async () => {
    const { ctx, calls } = makeCtx({ "src/A.java": "public class A {}\n" })
    const findings = await plugin.run(ctx)
    expect(calls).toHaveLength(0)
    expect(findings).toEqual([
      expect.objectContaining({ rule: "no-compiled-classes", severity: "info" }),
    ])
  })

  it("runs SpotBugs on the outermost class roots only, writes 0600 evidence and parses SARIF", async () => {
    const { ctx, calls } = makeCtx({
      "build/classes/A.class": "x",
      "build/classes/com/acme/B.class": "y",
      "build/classes/com/acme/deep/C.class": "z",
      "other/deep/D.class": "w",
    })
    const findings = await plugin.run(ctx)
    expect(calls[0]?.[0]).toBe("spotbugs")
    expect(calls[0]).toContain("-sarif")
    const roots = calls[0]?.filter((a) => a.endsWith("classes") || a.endsWith("deep")) ?? []
    expect(roots.some((r) => r.endsWith(path.join("build","classes")))).toBe(true)
    expect(roots.some((r) => r.endsWith(path.join("com","acme")))).toBe(false)
    expect(roots.some((r) => r.endsWith(path.join("acme","deep")))).toBe(false)
    expect(new Set(roots).size).toBe(roots.length)
    expect(findings[0]).toMatchObject({ rule: "WEAK_MESSAGE_DIGEST_MD5", file: "A.java", line: 1 })
    expect(findings[0]?.evidence).toBe("spotbugs/spotbugs.sarif")
    expect(fs.statSync(path.join(ctx.evidenceDir, "spotbugs.sarif")).mode & 0o777).toBe(0o600)
  })
})

describe("spotbugs integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("spotbugs"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("spotbugs", ["-version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
