import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import { aiCommand } from "./ai-command.ts"
import { scan } from "./scan-command.ts"
import { retest } from "./retest-command.ts"
import { SARIF_ONE_HIGH, cleanupWorkspaces, workspace } from "./test-helpers.ts"

afterEach(cleanupWorkspaces)

describe("cli command modules", () => {
  it("scan without a target is a usage error", async () => {
    expect(await scan(parseArgs([]), process.cwd())).toBe(1)
  })

  it("ai rejects an unknown subcommand", async () => {
    expect(await aiCommand(parseArgs(["ai", "nope"]), process.cwd())).toBe(1)
  })

  it("suppresses a matching finding from the report and the --fail-on exit code", async () => {
    const { root, targetDir } = workspace()
    const out = path.join(root, "out.json")
    const run = (): Promise<number> =>
      scan(
        parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", out, "--fail-on", "high"]),
        root,
      )
    await expect(run()).resolves.toBe(2)
    const first = JSON.parse(fs.readFileSync(out, "utf8")) as { findings: { id: string }[] }
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ triage: { suppress: [{ fingerprint: first.findings[0]!.id, reason: "accepted in this test" }] } }),
    )
    await expect(run()).resolves.toBe(0)
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toMatchObject({
      findings: [],
      summary: { total: 0, suppressed: 1 },
    })
  })

  it("scopes the report to the lines a git range changed", async () => {
    const { root, targetDir } = workspace()
    const git = (...gitArgs: string[]): void => {
      execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...gitArgs], { stdio: "ignore" })
    }
    git("init")
    fs.writeFileSync(path.join(targetDir, "a.ts"), "first\nsecond\n")
    fs.writeFileSync(path.join(targetDir, "b.ts"), "b\n")
    git("add", ".")
    git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "init")
    const out = path.join(root, "diff.json")
    const run = (): Promise<number> =>
      scan(
        parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", out, "--changed-only", "HEAD"]),
        root,
      )
    fs.writeFileSync(path.join(targetDir, "a.ts"), "changed\nsecond\n")
    await expect(run()).resolves.toBe(0)
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toMatchObject({
      findings: [{ location: { file: "a.ts", line: 1 } }],
      summary: { outsideDiff: 0 },
    })
    git("add", ".")
    git("-c", "user.email=t@example.test", "-c", "user.name=test", "commit", "-m", "change")
    fs.writeFileSync(path.join(targetDir, "b.ts"), "b changed\n")
    const errors: string[] = []
    const spy = vi.spyOn(console, "error").mockImplementation((...values: unknown[]) => {
      errors.push(values.map(String).join(" "))
    })
    try {
      await expect(run()).resolves.toBe(0)
    } finally {
      spy.mockRestore()
    }
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toMatchObject({
      findings: [],
      summary: { outsideDiff: 1 },
    })
    expect(errors.some((line) => line.includes("1 outside the diff"))).toBe(true)
  })

  it("dates a finding to the run that first reported it", async () => {
    const { root, targetDir } = workspace()
    const out = path.join(root, "aged.json")
    const run = (): Promise<number> =>
      scan(parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", out]), root)
    await expect(run()).resolves.toBe(0)
    const firstRun = JSON.parse(fs.readFileSync(out, "utf8")) as { findings: { firstSeen?: string }[] }
    const firstMeta = JSON.parse(
      fs.readFileSync(path.join(root, ".openscan", "runs", fs.readdirSync(path.join(root, ".openscan", "runs"))[0]!, "run.json"), "utf8"),
    ) as { startedAt: string }
    // The current run is part of the history: a brand-new finding is dated to this scan.
    expect(firstRun.findings[0]?.firstSeen).toBe(firstMeta.startedAt)
    const runs = fs.readdirSync(path.join(root, ".openscan", "runs"))
    const started = runs
      .map(
        (id) =>
          (
            JSON.parse(fs.readFileSync(path.join(root, ".openscan", "runs", id, "run.json"), "utf8")) as {
              startedAt: string
            }
          ).startedAt,
      )
      .sort()[0]
    await expect(run()).resolves.toBe(0)
    const findings = (JSON.parse(fs.readFileSync(out, "utf8")) as { findings: { firstSeen?: string }[] }).findings
    expect(findings[0]?.firstSeen).toBe(started)
  })
})

describe("attack flag usage", () => {
  it("refuses --attack-spec on a path target", async () => {
    const { root, targetDir } = workspace()
    const code = await scan(
      parseArgs(["--target", targetDir, "--plugin", "demo", "--attack-spec", "spec.json", "--allow-active"]),
      root,
    )
    expect(code).toBe(1)
  })

  it("ignores a configured plugins.args.attack when the attack plugin is not runnable", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { enable: ["demo"], args: { attack: ["spec.json"] } } }),
    )
    const code = await scan(
      parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]),
      root,
    )
    expect(code).toBe(0)
  })
})
