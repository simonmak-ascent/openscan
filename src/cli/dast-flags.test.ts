import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { parseArgs } from "../core/args.ts"
import { scan } from "./scan-command.ts"
import { retest } from "./retest-command.ts"
import { SARIF_ONE_HIGH, cleanupWorkspaces, workspace } from "./test-helpers.ts"

afterEach(cleanupWorkspaces)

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
          argv: [
            "node",
            "-e",
            `const fs=require('node:fs');fs.writeFileSync(process.argv[1]+'/received.txt',process.argv.slice(2).join('|'));process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`,
            "{target}",
          ],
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

  it("refuses a reference when the consent flag is explicitly false", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "s3cr3t\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(
      scan(parseArgs(["--target", targetDir, "--allow-credentialed=false", "--plugin", "demo"]), root),
    ).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("refuses a reference without --allow-credentialed", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "s3cr3t\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("fails before a run starts when a runnable plugin's reference cannot resolve", async () => {
    const { root, targetDir } = workspace()
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { demo: ["-H", "X-Token: {env:OPENSCAN_TEST_MISSING}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("fails before a run starts when a reference file is empty", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("ignores an unset reference for a plugin this run does not execute", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "other")
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { other: ["{env:OPENSCAN_TEST_MISSING}"] })
    await expect(
      scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
  })

  it("ignores an unset reference for an unavailable plugin", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "ghost", { requires: { binaries: ["definitely-not-a-real-binary-xyz"] } })
    delete process.env.OPENSCAN_TEST_MISSING
    writeConfig(root, { ghost: ["{env:OPENSCAN_TEST_MISSING}"] })
    const out = path.join(root, "out.json")
    await expect(
      scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "ghost", "--format", "json", "--output", out]), root),
    ).resolves.toBe(0)
    expect(fs.readFileSync(out, "utf8")).toContain("plugin-unavailable")
  })

  it("passes when a file reference resolves and records the reference, not the value", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(path.join(root, "token.txt"), "s3cr3t\n")
    writeConfig(root, { demo: ["--token", "{file:token.txt}"] })
    await expect(
      scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]), root),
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

  it("passes a configured ZAP context file and user to the ZAP plugins", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "zap-baseline")
    fs.writeFileSync(path.join(root, "zap-context.xml"), "<context/>")
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        plugins: { override: { "zap-baseline": "./plugins/zap-baseline" } },
        dast: { zap: { contextFile: "zap-context.xml", user: "scan-user" } },
      }),
    )
    await expect(
      scan(
        parseArgs(["--target", targetDir, "--plugin", "zap-baseline", "--format", "json", "--output", path.join(root, "out.json")]),
        root,
      ),
    ).resolves.toBe(0)
    const received = fs.readFileSync(path.join(targetDir, "received.txt"), "utf8")
    expect(received).toContain(`-n|${path.join(root, "zap-context.xml")}|-U|scan-user`)
  })

  it("applies a named policy's plugins, args and consent", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        plugins: { enable: [], args: { demo: ["--base"] } },
        policies: { "dast-light": { enable: ["demo"], args: { demo: ["--extra"] }, safety: { allowActive: true } } },
      }),
    )
    await expect(
      scan(
        parseArgs(["--target", targetDir, "--policy", "dast-light", "--format", "json", "--output", path.join(root, "out.json")]),
        root,
      ),
    ).resolves.toBe(0)
    expect(fs.readFileSync(path.join(targetDir, "received.txt"), "utf8")).toContain("--base|--extra")
  })

  it("fails on new findings on a first run: no baseline means everything is new", async () => {
    const { root, targetDir } = workspace()
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "demo", "--fail-on-new", "high", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(2)
  })

  it("passes --api-spec to schemathesis as its first arg", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "schemathesis")
    fs.writeFileSync(path.join(root, "openapi.json"), "{}")
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { override: { schemathesis: "./plugins/schemathesis" } } }),
    )
    await expect(
      scan(
        parseArgs(["--target", targetDir, "--plugin", "schemathesis", "--api-spec", "openapi.json", "--format", "json", "--output", path.join(root, "out.json")]),
        root,
      ),
    ).resolves.toBe(0)
    expect(fs.readFileSync(path.join(targetDir, "received.txt"), "utf8")).toContain("openapi.json")
  })

  it("retest re-runs a finished run's plugins against the same target", async () => {
    const { root, targetDir } = workspace()
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
    const [runId] = fs.readdirSync(path.join(root, ".openscan", "runs"))
    // The descriptor inside the scanned tree is gone: the recorded locator is used as-is.
    fs.rmSync(path.join(targetDir, "target.json"))
    await expect(
      retest(parseArgs(["retest", runId!, "--format", "json", "--output", path.join(root, "out2.json")]), root),
    ).resolves.toBe(0)
    const runs = fs.readdirSync(path.join(root, ".openscan", "runs")).sort()
    expect(runs).toHaveLength(2)
    // The forwarded flags were honoured and the plugin set came from the first run, not the caller.
    expect(fs.existsSync(path.join(root, "out2.json"))).toBe(true)
    const second = JSON.parse(
      fs.readFileSync(path.join(root, ".openscan", "runs", runs[1]!, "run.json"), "utf8"),
    ) as { plugins: { id: string }[] }
    expect(second.plugins.map((entry) => entry.id)).toEqual(["demo"])
  })

  it("retest of an unknown run is a usage error", async () => {
    const { root } = workspace()
    await expect(retest(parseArgs(["retest", "nope"]), root)).resolves.toBe(1)
  })

  it("refuses --api-spec without schemathesis or with a missing file", async () => {
    const { root, targetDir } = workspace()
    await expect(scan(parseArgs(["--target", targetDir, "--api-spec", "openapi.json"]), root)).resolves.toBe(1)
    addPlugin(root, "schemathesis")
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { override: { schemathesis: "./plugins/schemathesis" } } }),
    )
    await expect(
      scan(parseArgs(["--target", targetDir, "--plugin", "schemathesis", "--api-spec", "absent.json"]), root),
    ).resolves.toBe(1)
  })

  it("fails on new findings only: the baseline run passes, a new plugin trips exit 2", async () => {
    const { root, targetDir } = workspace()
    const common = ["--target", targetDir, "--format", "json", "--output", path.join(root, "out.json")]
    await expect(scan(parseArgs([...common, "--plugin", "demo"]), root)).resolves.toBe(0)
    // The first run is the baseline: the same finding is no longer new.
    await expect(scan(parseArgs([...common, "--plugin", "demo", "--fail-on-new", "high"]), root)).resolves.toBe(0)
    addPlugin(root, "demo2")
    await expect(
      scan(parseArgs([...common, "--plugin", "demo2", "--fail-on-new", "high"]), root),
    ).resolves.toBe(2)
  })

  it("rejects an unknown policy, including an inherited property name", async () => {
    const { root, targetDir } = workspace()
    for (const name of ["nope", "toString"]) {
      await expect(scan(parseArgs(["--target", targetDir, "--policy", name]), root)).resolves.toBe(1)
    }
  })

  it("refuses a configured ZAP context file that does not exist", async () => {
    const { root, targetDir } = workspace()
    addPlugin(root, "zap-baseline")
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        plugins: { override: { "zap-baseline": "./plugins/zap-baseline" } },
        dast: { zap: { contextFile: "absent.xml" } },
      }),
    )
    await expect(scan(parseArgs(["--target", targetDir, "--plugin", "zap-baseline"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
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
      scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--format", "json", "--output", path.join(root, "out.json")]), root),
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
      scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--format", "json", "--output", path.join(root, "out.json")]), root),
    ).resolves.toBe(0)
  })

  it("fails before a run starts when a referenced file does not exist", async () => {
    const { root, targetDir } = workspace()
    writeConfig(root, { demo: ["--token", "{file:absent.txt}"] })
    await expect(scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo"]), root)).resolves.toBe(1)
    expect(runDirs(root)).toEqual([])
  })

  it("fails before a run starts when a resolved entry is over the length cap", async () => {
    const { root, targetDir } = workspace()
    process.env.OPENSCAN_TEST_LONG = "x".repeat(9000)
    try {
      writeConfig(root, { demo: ["{env:OPENSCAN_TEST_LONG}"] })
      await expect(scan(parseArgs(["--target", targetDir, "--allow-credentialed", "--plugin", "demo"]), root)).resolves.toBe(1)
      expect(runDirs(root)).toEqual([])
    } finally {
      delete process.env.OPENSCAN_TEST_LONG
    }
  })
})
