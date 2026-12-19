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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-cyclonedx-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const ECHOED = 'Validation failed:\nSome properties did not match the required schema\nOn instance: :\n{"components":[{"licenses":[{"license":{"name":"ghp_SYNTHETICTOKEN0123456789abcdefghijklmn"}}]}]}'

function makeCtx(code: number, stdout = ""): { ctx: RunContext; calls: string[][] } {
  const bom = path.join(tempDir(), "bom.cdx.json")
  fs.writeFileSync(bom, "{\"bomFormat\":\"CycloneDX\"}")
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "cdx-run",
    target: { id: "bom", kind: "path", path: bom },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args])
      return { code, signal: null, stdout, stderr: "", timedOut: false, truncated: false }
    },
  }
  return { ctx, calls }
}

describe("cyclonedx code plugin", () => {
  it("parses as a valid manifest with an https homepage and a licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })

  it("validates with --fail-on-errors and returns no findings on success", async () => {
    const { ctx, calls } = makeCtx(0, "BOM validated successfully.")
    expect(await plugin.run(ctx)).toEqual([])
    expect(calls[0]).toEqual(["cyclonedx", "validate", "--input-file", ctx.target.path, "--input-format", "json", "--fail-on-errors"])
    expect(fs.existsSync(path.join(ctx.evidenceDir, "validate.log"))).toBe(false)
  })

  it("reports a fixed-text finding and keeps the echoed BOM in evidence only", async () => {
    const { ctx } = makeCtx(1, ECHOED)
    expect(ECHOED).toContain("Validation failed")
    const findings = await plugin.run(ctx)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "invalid-bom", severity: "medium", evidence: "cyclonedx/validate.log" })
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
    const log = path.join(ctx.evidenceDir, "validate.log")
    expect(fs.statSync(log).mode & 0o777).toBe(0o600)
    expect(fs.readFileSync(log, "utf8")).toContain("ghp_SYNTHETICTOKEN")
  })

  it("throws a fixed error when the failure is not a validation failure", async () => {
    const { ctx } = makeCtx(1, "error: input file not found")
    await expect(plugin.run(ctx)).rejects.toThrow(/could not validate the BOM/)
  })
})

describe("cyclonedx integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("cyclonedx"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("cyclonedx", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
