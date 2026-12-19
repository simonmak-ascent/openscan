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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-yarax-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const REPORT = JSON.stringify({
  version: "1.25.0",
  matches: [
    { rule: "openscan_pem_private_key", file: "/t/key.pem", strings: [{ identifier: "$rsa", match: "LS0tLS1CRUdJTiBSU0Eg" }] },
  ],
})

function makeCtx(targetIsDir: boolean, out: Partial<ExecResult> = {}): { ctx: RunContext; calls: string[][] } {
  const target = tempDir()
  const targetPath = targetIsDir ? target : path.join(target, "sample.bin")
  if (!targetIsDir) fs.writeFileSync(targetPath, "x")
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "yx-run",
    target: { id: "y", kind: "path", path: targetPath },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args) => {
      calls.push([command, ...args])
      return { code: 0, signal: null, stdout: REPORT, stderr: "", timedOut: false, truncated: false, ...out }
    },
  }
  return { ctx, calls }
}

describe("yara-x code plugin", () => {
  it("is a binary-capability code plugin carrying its licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.kind).toBe("code")
    expect(manifest.capabilities).toEqual(["binary"])
    expect(manifest.links?.license).toBe("BSD-3-Clause")
  })

  it("passes --recursive for a directory target and not for a file", async () => {
    const dir = makeCtx(true)
    await plugin.run(dir.ctx)
    expect(dir.calls[0]).toContain("--recursive")
    const file = makeCtx(false)
    await plugin.run(file.ctx)
    expect(file.calls[0]).not.toContain("--recursive")
    expect(file.calls[0]?.[0]).toBe("yr")
  })

  it("never copies matched strings and throws on a failed run", async () => {
    const { ctx } = makeCtx(true)
    const findings = await plugin.run(ctx)
    expect(findings[0]).toMatchObject({ rule: "openscan_pem_private_key", severity: "medium" })
    expect(JSON.stringify(findings)).not.toContain("LS0tLS1CRUdJTiBSU0Eg")
    const failed = makeCtx(true, { code: 1 })
    await expect(plugin.run(failed.ctx)).rejects.toThrow(/yr failed/)
  })
})

describe("yara-x integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("yr"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("yr", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
