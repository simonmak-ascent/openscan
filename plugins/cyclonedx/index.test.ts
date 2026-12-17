import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { ExecResult, RunContext } from "../../src/core/plugin.ts"
import plugin from "./index.ts"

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
    signal: new AbortController().signal,
    exec: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args])
      return { code, signal: null, stdout, stderr: "", timedOut: false, truncated: false }
    },
  }
  return { ctx, calls }
}

describe("cyclonedx code plugin", () => {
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
