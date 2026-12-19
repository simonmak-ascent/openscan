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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-syft-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const BOM = JSON.stringify({ bomFormat: "CycloneDX", specVersion: "1.7", components: [] })

function makeCtx(writeBom = true): { ctx: RunContext; calls: string[][] } {
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "syft-run",
    target: { id: "s", kind: "path", path: tempDir() },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args])
      if (writeBom) {
        const out = args[args.indexOf("-o") + 1]
        const file = out?.split("=")[1]
        if (file !== undefined) fs.writeFileSync(file, BOM)
      }
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
    },
  }
  return { ctx, calls }
}

describe("syft code plugin", () => {
  it("parses as a valid manifest with an https homepage and a licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })

  it("writes the BOM to evidence 0600 and reports one info finding", async () => {
    const { ctx, calls } = makeCtx()
    const findings = await plugin.run(ctx)
    expect(calls[0]?.[0]).toBe("syft")
    expect(calls[0]).toContain(`cyclonedx-json=${path.join(ctx.evidenceDir, "bom.cdx.json")}`)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "sbom-generated", severity: "info", evidence: "syft/bom.cdx.json" })
    expect(fs.statSync(path.join(ctx.evidenceDir, "bom.cdx.json")).mode & 0o777).toBe(0o600)
  })

  it("throws when syft wrote no BOM", async () => {
    const { ctx } = makeCtx(false)
    await expect(plugin.run(ctx)).rejects.toThrow(/wrote no SBOM/)
  })
})

describe("syft integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("syft"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("syft", ["version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
