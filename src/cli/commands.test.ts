import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import { aiCommand } from "./ai-command.ts"
import { scan } from "./scan-command.ts"
import { SARIF_ONE_HIGH } from "./test-helpers.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

/** A path target with one command plugin that emits one high SARIF finding. */
function workspace(): { root: string; targetDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-commands-"))
  scratch.push(root)
  const targetDir = path.join(root, "target")
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
  const pluginDir = path.join(root, "plugins", "demo")
  fs.mkdirSync(pluginDir, { recursive: true })
  fs.writeFileSync(
    path.join(pluginDir, "plugin.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "demo",
      name: "Demo",
      version: "0.1.0",
      description: "fixture",
      kind: "command",
      capabilities: ["sast"],
      targets: ["path"],
      command: {
        argv: [
          "node",
          "-e",
          `const fs=require('node:fs');fs.writeFileSync(process.argv[1]+'/received.txt',process.argv.slice(2).join('|'));process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`,
          "{target}",
        ],
        parser: "sarif",
      },
    }),
  )
  return { root, targetDir }
}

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

describe("reference preflight", () => {
  function writeConfig(root: string, args: Record<string, string[]>): void {
    fs.writeFileSync(path.join(root, "openscan.config.json"), JSON.stringify({ plugins: { args } }))
  }

  function addPlugin(root: string, id: string, overrides: Record<string, unknown> = {}): void {
    const dir = path.join(root, "plugins", id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, "plugin.json"),
      JSON.stringify({
        schemaVersion: 1,
        id,
        name: id,
        version: "0.1.0",
        description: "fixture",
        kind: "command",
        capabilities: ["sast"],
        targets: ["path"],
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`, "{target}"],
          parser: "sarif",
        },
        ...overrides,
      }),
    )
  }

  function runDirs(root: string): string[] {
    const runs = path.join(root, ".openscan", "runs")
    return fs.existsSync(runs) ? fs.readdirSync(runs) : []
  }

  it("fails before a run starts when a runnable plugin's reference cannot resolve", async () => {
    const { root, targetDir } = workspace()
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { demo: ["-H", "X-Token: {env:OPENSCAN_TEST_MISSING}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("fails before a run starts when a reference file is empty", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("ignores an unset reference for a plugin this run does not execute", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "other")
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { other: ["{env:OPENSCAN_TEST_MISSING}"] })
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
  })

  it("ignores an unset reference for an unavailable plugin", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "ghost", { requires: { binaries: ["definitely-not-a-real-binary-xyz"] } })
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { ghost: ["{env:OPENSCAN_TEST_MISSING}"] })
    const out = path.join(root, "out.json")
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "ghost", "--format", "json", "--output", out]), root),
    ).resolves.toBe(0)
    expect(fs.readFileSync(out, "utf8")).toContain("plugin-unavailable")
  })

  it("passes when a file reference resolves and records the reference, not the value", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "s3cr3t\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
    const [runId] = runDirs(root)
    const runJson = fs.readFileSync(path.join(root, ".openscan", "runs", runId, "run.json"), "utf8")
    expect(runJson).toContain("{file:token.txt}")
    expect(runJson).not.toContain("s3cr3t")
    // The child proves the CLI path resolved it: the reference itself never reaches argv.
    const received = fs.readFileSync(path.join(targetDir, "received.txt"), "utf8")
    expect(received).toContain("--token|s3cr3t")
    expect(received).not.toContain("{file:token.txt}")
  })

  it("ignores an unset reference for a disabled plugin", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "other")
    delete process.env.OPENSCAN_TEST_MISSING
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        plugins: {
          enable: ["demo", "other"],
          disable: ["other"],
          args: { other: ["{env:OPENSCAN_TEST_MISSING}"] },
        },
      }),
    )
    await expect(
      scan(parseArgs(["--target", targetDir, "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
  })

  it("ignores an unset reference for a DAST plugin skipped without --allow-active", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "dast-tool", { capabilities: ["dast"], targets: ["path"] })
    delete process.env.OPENSCAN_TEST_MISSING
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        plugins: {
          enable: ["demo", "dast-tool"],
          args: { "dast-tool": ["{env:OPENSCAN_TEST_MISSING}"] },
        },
      }),
    )
    await expect(
      scan(parseArgs(["--target", targetDir, "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
  })

  it("fails before a run starts when a referenced file does not exist", async () => {
    const { root, targetDir } = workspace()
    writeConfig(root, { demo: ["--token", "{file:absent.txt}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("fails before a run starts when a resolved entry is over the length cap", async () => {
    const { root, targetDir } = workspace()
    process.env.OPENSCAN_TEST_LONG = "x".repeat(9000)
    try {
      writeConfig(root, { demo: ["{env:OPENSCAN_TEST_LONG}"] })
      await expect(scan(parseArgs(["--target", targetDir, "--plugin", "demo"]), root)).resolves.toBe(1)
      expect(runDirs(root)).toEqual([])
    } finally {
      delete process.env.OPENSCAN_TEST_LONG
    }
  })
})
