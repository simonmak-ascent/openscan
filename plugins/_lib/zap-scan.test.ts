import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { RunContext } from "../../src/core/plugin.ts"
import { runZapScan } from "./zap-scan.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-zap-lib-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const REPORT = JSON.stringify({
  site: [
    {
      alerts: [
        {
          pluginid: "10038",
          alert: "CSP header not set",
          riskcode: "2",
          cweid: "693",
          instances: [{ uri: "http://127.0.0.1:8099/" }],
        },
      ],
    },
  ],
})

function fakeContext(
  evidenceDir: string,
  exec: (
    command: string,
    args: string[],
    options?: { timeoutMs?: number; env?: Record<string, string> },
  ) => void,
  args: string[] = [],
  resolvedArgs: string[] = args,
): RunContext {
  return {
    runId: "test-run",
    target: { id: "site", kind: "url", url: "http://127.0.0.1:8099/" },
    workDir: tempDir(),
    evidenceDir,
    log: () => {},
    trace: () => {},
    args,
    resolvedArgs,
    signal: new AbortController().signal,
    exec: async (command, argv, options) => {
      exec(command, argv, options)
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
    },
  }
}

describe("runZapScan", () => {
  it("spreads the resolved args, not the raw reference list", async () => {
    const evidenceDir = tempDir()
    let seen: string[] | undefined
    const ctx = fakeContext(
      evidenceDir,
      (_command, args) => {
        seen = args
        fs.writeFileSync(path.join(evidenceDir, "zap.json"), REPORT)
      },
      ["-H", "Authorization: Bearer {env:ZAP_TOKEN}"],
      ["-H", "Authorization: Bearer resolved-token"],
    )
    await runZapScan(ctx, { script: "zap-baseline.py", evidence: "zap-baseline/zap.json" })
    expect(seen?.slice(3)).toEqual(["-H", "Authorization: Bearer resolved-token"])
  })

  it("runs the named script with -J, -t<target> then the plugin args, and labels the evidence", async () => {
    const evidenceDir = tempDir()
    let seen: { command: string; args: string[] } | undefined
    const ctx = fakeContext(
      evidenceDir,
      (command, args) => {
        seen = { command, args }
        fs.writeFileSync(path.join(evidenceDir, "zap.json"), REPORT)
      },
      ["-z", "-config api.disablekey=true"],
    )
    const findings = await runZapScan(ctx, {
      script: "zap-baseline.py",
      evidence: "zap-baseline/zap.json",
    })
    expect(seen?.command).toBe("zap-baseline.py")
    expect(seen?.args.slice(0, 2)).toEqual(["-J", path.join(evidenceDir, "zap.json")])
    expect(seen?.args[2]).toBe("-t=http://127.0.0.1:8099/".replace("=", ""))
    expect(seen?.args.slice(3)).toEqual(["-z", "-config api.disablekey=true"])
    expect(findings[0]?.rule).toBe("10038")
    expect(findings[0]?.evidence).toBe("zap-baseline/zap.json")
    expect(fs.statSync(path.join(evidenceDir, "zap.json")).mode & 0o777).toBe(0o600)
  })

  it("throws the ZAP wrote no report error with the stderr tail", async () => {
    const ctx = fakeContext(tempDir(), () => {})
    await expect(
      runZapScan(ctx, { script: "zap-full-scan.py", evidence: "zap-full/zap.json" }),
    ).rejects.toThrow(/ZAP wrote no report/)
  })

  it("returns no findings when an aborted run wrote no report", async () => {
    const evidenceDir = tempDir()
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async () => ({
        code: null,
        signal: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        truncated: false,
        aborted: true,
      }),
    }
    await expect(
      runZapScan(ctx, { script: "zap-full-scan.py", evidence: "zap-full/zap.json" }),
    ).resolves.toEqual([])
    expect(fs.existsSync(path.join(ctx.workDir, "zap-home"))).toBe(false)
  })

  it("still throws the ZAP wrote no report error after an exec timeout", async () => {
    const evidenceDir = tempDir()
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async () => ({
        code: null,
        signal: null,
        stdout: "",
        stderr: "",
        timedOut: true,
        truncated: false,
        aborted: false,
      }),
    }
    await expect(
      runZapScan(ctx, { script: "zap-full-scan.py", evidence: "zap-full/zap.json" }),
    ).rejects.toThrow(/ZAP wrote no report/)
  })

  it("runs the script uncapped so scan.codeTimeoutMs is the only bound", async () => {
    const evidenceDir = tempDir()
    let seen: { timeoutMs?: number; env?: Record<string, string> } | undefined
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async (_command, _args, options) => {
        seen = options
        fs.writeFileSync(path.join(evidenceDir, "zap.json"), REPORT)
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
      },
    }
    await runZapScan(ctx, { script: "zap-baseline.py", evidence: "zap-baseline/zap.json" })
    expect(seen).toEqual({ timeoutMs: 0, env: { ZAP_DATA_DIR: path.join(ctx.workDir, "zap-home") } })
  })

  it("keeps ZAP's data directory inside the work dir and removes it after the run", async () => {
    const evidenceDir = tempDir()
    let seenHome: string | undefined
    let existedDuring = false
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async (_command, _args, options) => {
        seenHome = options?.env?.ZAP_DATA_DIR
        existedDuring = seenHome !== undefined && fs.existsSync(seenHome)
        if (seenHome !== undefined) fs.writeFileSync(path.join(seenHome, "zap.log"), "x")
        fs.writeFileSync(path.join(evidenceDir, "zap.json"), REPORT)
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
      },
    }
    await runZapScan(ctx, { script: "zap-baseline.py", evidence: "zap-baseline/zap.json" })
    const expected = path.join(ctx.workDir, "zap-home")
    expect(seenHome).toBe(expected)
    expect(existedDuring).toBe(true)
    expect(fs.existsSync(expected)).toBe(false)
    expect(fs.statSync(path.join(evidenceDir, "zap.json")).mode & 0o777).toBe(0o600)
  })

  it("removes the ZAP data directory when the run writes no report", async () => {
    const evidenceDir = tempDir()
    let seenHome: string | undefined
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async (_command, _args, options) => {
        seenHome = options?.env?.ZAP_DATA_DIR
        if (seenHome !== undefined) fs.mkdirSync(seenHome, { recursive: true })
        return { code: 1, signal: null, stdout: "", stderr: "boom", timedOut: false, truncated: false }
      },
    }
    await expect(
      runZapScan(ctx, { script: "zap-full-scan.py", evidence: "zap-full/zap.json" }),
    ).rejects.toThrow(/ZAP wrote no report/)
    expect(seenHome).toBe(path.join(ctx.workDir, "zap-home"))
    expect(fs.existsSync(path.join(ctx.workDir, "zap-home"))).toBe(false)
  })

  it("needs a URL target", async () => {
    const dir = tempDir()
    const ctx = fakeContext(dir, () => {})
    ctx.target = { id: "p", kind: "path", path: dir }
    await expect(
      runZapScan(ctx, { script: "zap-baseline.py", evidence: "zap-baseline/zap.json" }),
    ).rejects.toThrow(/needs a URL target/)
  })
})
