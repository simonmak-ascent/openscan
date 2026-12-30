import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import { scan } from "./scan-command.ts"
import { cleanupWorkspaces, workspace } from "./test-helpers.ts"

afterEach(() => {
  cleanupWorkspaces()
  vi.restoreAllMocks()
})

function silence(): void {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
}

function writeSuppressionConfig(root: string): void {
  fs.writeFileSync(
    path.join(root, "openscan.config.json"),
    JSON.stringify({ triage: { suppress: [{ rule: "r1", reason: "accepted" }] } }),
  )
}

interface Sarif {
  runs: {
    properties: { suppressed: number }
    results: { ruleId: string; suppressions?: { kind: string; justification?: string }[] }[]
  }[]
}

describe("SARIF results for suppressed findings", () => {
  it("renders a suppressed finding as a result carrying a suppression", async () => {
    const { root, targetDir } = workspace()
    writeSuppressionConfig(root)
    silence()
    const out = path.join(root, "out.sarif")
    const code = await scan(
      parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "sarif", "--output", out]),
      root,
    )
    expect(code).toBe(0)
    const sarif = JSON.parse(fs.readFileSync(out, "utf8")) as Sarif
    expect(sarif.runs[0]?.properties.suppressed).toBe(1)
    const result = sarif.runs[0]?.results.find((entry) => entry.ruleId === "demo.r1")
    expect(result?.suppressions).toEqual([
      { kind: "external", justification: "suppressed by triage policy" },
    ])
  })

  it("omits a suppressed finding that is outside the changed-only diff scope", async () => {
    const { root, targetDir } = workspace()
    writeSuppressionConfig(root)
    const git = (...gitArgs: string[]): void => {
      execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...gitArgs], { stdio: "ignore" })
    }
    git("init")
    fs.writeFileSync(path.join(targetDir, "a.ts"), "first\n")
    fs.writeFileSync(path.join(targetDir, "b.ts"), "b\n")
    git("add", ".")
    git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "init")
    fs.writeFileSync(path.join(targetDir, "b.ts"), "b changed\n")
    silence()
    const out = path.join(root, "scoped.sarif")
    const code = await scan(
      parseArgs([
        "--target",
        targetDir,
        "--plugin",
        "demo",
        "--format",
        "sarif",
        "--output",
        out,
        "--changed-only",
        "HEAD",
      ]),
      root,
    )
    expect(code).toBe(0)
    const sarif = JSON.parse(fs.readFileSync(out, "utf8")) as Sarif
    expect(sarif.runs[0]?.results).toEqual([])
  })
})
