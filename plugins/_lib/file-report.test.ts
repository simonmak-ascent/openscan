import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { RunContext } from "../../src/core/plugin.ts"
import { DEFAULT_MAX_REPORT_BYTES, runFileReport } from "./file-report.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-file-report-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const HADOLINT = JSON.stringify([
  { file: "Dockerfile", line: 1, code: "DL3008", level: "warning", message: "Pin versions" },
])

function fakeContext(
  evidenceDir: string,
  onExec: (command: string, args: string[]) => void,
  args: string[] = [],
  resolvedArgs: string[] = args,
): RunContext {
  return {
    runId: "test-run",
    target: { id: "t", kind: "path", path: "/tmp" },
    workDir: tempDir(),
    evidenceDir,
    log: () => {},
    trace: () => {},
    args,
    resolvedArgs,
    signal: new AbortController().signal,
    exec: async (command, argv) => {
      onExec(command, argv)
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
    },
  }
}

describe("runFileReport", () => {
  it("spreads the resolved args, not the raw reference list", async () => {
    const evidenceDir = tempDir()
    let seen: string[] | undefined
    const ctx = fakeContext(
      evidenceDir,
      (_command, args) => {
        seen = args
        fs.writeFileSync(path.join(evidenceDir, "hadolint.json"), HADOLINT)
      },
      ["--token", "{env:HADOLINT_TOKEN}"],
      ["--token", "resolved"],
    )
    await runFileReport(ctx, {
      command: "hadolint",
      args: ["--format", "json"],
      target: "Dockerfile",
      parser: "hadolint-json",
      reportName: "hadolint.json",
      evidence: "hadolint/hadolint.json",
    })
    expect(seen).toEqual(["--format", "json", "--token", "resolved", "Dockerfile"])
  })

  it("runs the tool with flags, plugin args, then the target, and parses the report", async () => {
    const evidenceDir = tempDir()
    let seen: { command: string; args: string[] } | undefined
    const ctx = fakeContext(
      evidenceDir,
      (command, args) => {
        seen = { command, args }
        fs.writeFileSync(path.join(evidenceDir, "hadolint.json"), HADOLINT)
      },
      ["--extra"],
    )
    const findings = await runFileReport(ctx, {
      command: "hadolint",
      args: ["--format", "json"],
      target: "Dockerfile",
      parser: "hadolint-json",
      reportName: "hadolint.json",
      evidence: "hadolint/hadolint.json",
    })
    expect(seen).toEqual({ command: "hadolint", args: ["--format", "json", "--extra", "Dockerfile"] })
    expect(findings[0]).toMatchObject({ rule: "DL3008", severity: "medium" })
    expect(findings[0]?.evidence).toBe("hadolint/hadolint.json")
    expect(fs.statSync(path.join(evidenceDir, "hadolint.json")).mode & 0o777).toBe(0o600)
  })

  it("expands {target}, {report} and {reportDir} inside flags without appending the target twice", async () => {
    const evidenceDir = tempDir()
    let seen: string[] = []
    const ctx = fakeContext(evidenceDir, (_command, args) => {
      seen = args
      fs.writeFileSync(path.join(evidenceDir, "kics.json"), "[]")
    })
    await runFileReport(ctx, {
      command: "kics",
      args: ["scan", "-p", "{target}", "-o", "{reportDir}", "--report-formats", "json"],
      target: "/work/project",
      parser: "dockle-json",
      reportName: "kics.json",
      evidence: "kics/kics.json",
    })
    expect(seen).toEqual([
      "scan",
      "-p",
      "/work/project",
      "-o",
      evidenceDir,
      "--report-formats",
      "json",
    ])
    expect(seen.filter((arg) => arg === "/work/project")).toHaveLength(1)
  })

  it("refuses a report path that escapes the evidence directory", async () => {
    const ctx = fakeContext(tempDir(), () => {})
    await expect(
      runFileReport(ctx, {
        command: "tool",
        args: [],
          target: "x",
        parser: "hadolint-json",
        reportName: "../../etc/passwd",
        evidence: "tool/out.json",
      }),
    ).rejects.toThrow(/escapes the evidence directory/)
  })

  it("refuses a report over the byte cap", async () => {
    const evidenceDir = tempDir()
    const ctx = fakeContext(evidenceDir, () => {
      fs.writeFileSync(path.join(evidenceDir, "big.json"), "[]".padEnd(200, " "))
    })
    await expect(
      runFileReport(ctx, {
        command: "tool",
        args: [],
          target: "x",
        parser: "dockle-json",
        reportName: "big.json",
        maxBytes: 10,
        evidence: "tool/out.json",
      }),
    ).rejects.toThrow(/over the 10-byte cap/)
    expect(DEFAULT_MAX_REPORT_BYTES).toBe(10 * 1024 * 1024)
  })

  it("reports a missing report with the tool's exit code", async () => {
    const ctx = fakeContext(tempDir(), () => {})
    await expect(
      runFileReport(ctx, {
        command: "tool",
        args: [],
          target: "x",
        parser: "dockle-json",
        evidence: "tool/out.json",
      }),
    ).rejects.toThrow(/wrote no report/)
  })

  it("returns no findings when the run was aborted and the tool wrote no report", async () => {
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
      runFileReport(ctx, {
        command: "tool",
        args: [],
        target: "x",
        parser: "dockle-json",
        evidence: "tool/out.json",
      }),
    ).resolves.toEqual([])
  })

  it("still reports a missing report after an exec timeout (not an abort)", async () => {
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
      runFileReport(ctx, {
        command: "tool",
        args: [],
        target: "x",
        parser: "dockle-json",
        evidence: "tool/out.json",
      }),
    ).rejects.toThrow(/wrote no report/)
  })

  it("parses a complete-items-only XML report written before a timeout", async () => {
    const evidenceDir = tempDir()
    const partial = `<?xml version="1.0" ?>\n<niktoscans>\n<item id="1"><description>Missing header</description><uri>/</uri></item>\n`
    const ctx: RunContext = {
      ...fakeContext(evidenceDir, () => {}),
      exec: async () => {
        fs.writeFileSync(path.join(evidenceDir, "nikto.xml"), partial)
        return { code: null, signal: "SIGTERM", stdout: "", stderr: "", timedOut: true, truncated: false }
      },
    }
    const findings = await runFileReport(ctx, {
      command: "nikto",
      args: [],
      target: "x",
      parser: "nikto-xml",
      reportName: "nikto.xml",
      evidence: "nikto/nikto.xml",
    })
    expect(findings).toHaveLength(1)
    expect(findings[0]?.rule).toBe("1")
  })
})
