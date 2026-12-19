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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-capa-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const REPORT = JSON.stringify({
  meta: { version: "10.0.0", argv: ["-j", "-r", "rules", "/bin/ls"], sample: { sha256: "x" } },
  rules: { "write file on Linux": { meta: { name: "write file on Linux", namespace: "host-interaction/file-system/write" }, source: "", matches: [["1", ["cap"]]] } },
})

function makeCtx(args: string[], out: Partial<ExecResult> = [] as never): { ctx: RunContext; calls: string[][] } {
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "capa-run",
    target: { id: "c", kind: "path", path: path.join(tempDir(), "sample.bin") },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args,
    resolvedArgs: args,
    signal: new AbortController().signal,
    exec: async (command, argv) => {
      calls.push([command, ...argv])
      return { code: 0, signal: null, stdout: REPORT, stderr: "", timedOut: false, truncated: false, ...out }
    },
  }
  return { ctx, calls }
}

describe("capa code plugin", () => {
  it("is a binary-capability code plugin with its licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.kind).toBe("code")
    expect(manifest.capabilities).toEqual(["binary"])
    expect(manifest.links?.license).toBe("Apache-2.0")
  })

  it("places operator rules before the sample path", async () => {
    const { ctx, calls } = makeCtx(["-r", "/rules"])
    await plugin.run(ctx)
    expect(calls[0]).toEqual(["capa", "-j", "-r", "/rules", ctx.target.path])
  })

  it("refuses to run without rules and never copies captures", async () => {
    await expect(plugin.run(makeCtx([]).ctx)).rejects.toThrow(/rule path/)
    const { ctx } = makeCtx(["-r", "/rules"])
    const findings = await plugin.run(ctx)
    expect(JSON.stringify(findings)).not.toContain('"cap"')
    expect(JSON.stringify(findings)).not.toContain("/bin/ls")
  })
})

describe("capa integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("capa"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("capa", ["-h"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
