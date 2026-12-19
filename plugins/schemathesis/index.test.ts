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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-schemathesis-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

// Shape captured from schemathesis 4.36.2 `--report ndjson`: one ScenarioFinished event per case,
// with failures under recorder.checks[caseId][].failure_info.failure.
const failureEvent = JSON.stringify({
  ScenarioFinished: {
    phase: "coverage",
    status: "failure",
    recorder: {
      label: "GET /missing",
      cases: { ubVYmf: { value: { method: "GET", path: "/missing" } } },
      checks: {
        ubVYmf: [
          {
            name: "status_code_conformance",
            status: "failure",
            failure_info: {
              failure: {
                type: "UndefinedStatusCode",
                code: "ST103",
                operation: "GET /missing",
                title: "Undocumented status code",
                message: "Received: 404\nDocumented: 200",
                severity: "medium",
              },
            },
          },
        ],
      },
      interactions: { ubVYmf: { request: { method: "GET", uri: "http://127.0.0.1:3000/missing", headers: { Authorization: "Bearer ghp_SYNTHETICTOKEN0123456789abcdefghijklmn" } } } },
    },
  },
})
const okEvent = JSON.stringify({ ScenarioFinished: { status: "success", recorder: { checks: {} } } })

function makeCtx(lines: string[], args: string[] = ["openapi.yaml"]): { ctx: RunContext; calls: string[][] } {
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "st-run",
    target: { id: "api", kind: "url", url: "http://127.0.0.1:3000" },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args,
    resolvedArgs: args,
    signal: new AbortController().signal,
    exec: async (command, argv): Promise<ExecResult> => {
      calls.push([command, ...argv])
      const dir = argv[argv.indexOf("--report-dir") + 1]
      if (dir !== undefined) fs.writeFileSync(path.join(dir, "ndjson-test.ndjson"), lines.join("\n"))
      return { code: 1, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
    },
  }
  return { ctx, calls }
}

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("schemathesis code plugin", () => {
  it("is an exclusive DAST code plugin", () => {
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.exclusive).toBe(true)
    expect(manifest.kind).toBe("code")
  })

  it("runs the coverage phase against the target with the spec from args", async () => {
    const { ctx, calls } = makeCtx([okEvent])
    await plugin.run(ctx)
    expect(calls[0]?.slice(0, 4)).toEqual(["schemathesis", "run", path.resolve("openapi.yaml"), "--url"])
    expect(calls[0]).toContain("http://127.0.0.1:3000")
    expect(calls[0]).toContain("ndjson")
    expect(calls[0]?.[calls[0].indexOf("--rate-limit") + 1]).toBe("5/s")
  })

  it("maps failed checks to findings without copying request headers", async () => {
    const { ctx } = makeCtx([okEvent, failureEvent])
    const findings = await plugin.run(ctx)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "ST103", title: "Undocumented status code", severity: "medium", url: "http://127.0.0.1:3000/missing" })
    expect(findings[0]?.message).toContain("GET /missing")
    expect(JSON.stringify(findings)).not.toContain("ghp_SYNTHETICTOKEN")
    expect(fs.existsSync(path.join(ctx.evidenceDir, "report.ndjson"))).toBe(true)
    expect(findings[0]?.evidence).toBe("schemathesis/report.ndjson")
  })

  it("throws on a timeout, on an exit outside {0,1} and tolerates a truncated final line", async () => {
    const timedOut = makeCtx([okEvent])
    const exec = timedOut.ctx.exec
    timedOut.ctx.exec = async (c, a, o) => ({ ...(await exec(c, a, o)), code: null, timedOut: true })
    await expect(plugin.run(timedOut.ctx)).rejects.toThrow(/timed out/)

    const fatal = makeCtx([okEvent])
    const exec2 = fatal.ctx.exec
    fatal.ctx.exec = async (c, a, o) => ({ ...(await exec2(c, a, o)), code: 2 })
    await expect(plugin.run(fatal.ctx)).rejects.toThrow(/could not complete/)

    const truncated = makeCtx([okEvent, '{"ScenarioFinished": {"status": "fail'])
    expect(await plugin.run(truncated.ctx)).toEqual([])
  })

  it("returns no findings for a clean run and refuses a missing spec", async () => {
    expect(await plugin.run(makeCtx([okEvent]).ctx)).toEqual([])
    await expect(plugin.run(makeCtx([okEvent], []).ctx)).rejects.toThrow(/spec path/)
  })
})

describe("schemathesis integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("schemathesis"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("schemathesis", ["--version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
