import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { RegisteredPlugin } from "../registry.ts"
import { runScan } from "./run-scan.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("runScan", () => {
  it("parses findings when the exit code is declared as findings", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("lab-findings", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)}); process.exit(1)`],
          parser: "sarif",
          exitCodes: { findings: [1] },
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("findings")
    expect(result.plugins[0]?.exitCode).toBe(1)
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.severity).toBe("high")
    expect(result.findings[0]?.owasp).toBeUndefined()
    expect(result.findings[0]?.evidence).toEqual(["lab-findings/stdout.log"])
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as {
      plugins: { id: string; manifestSha256: string }[]
    }
    expect(meta.plugins[0]?.id).toBe("lab-findings")
    expect(meta.plugins[0]?.manifestSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(fs.statSync(result.paths.runJson).mode & 0o777).toBe(0o600)
    expect(fs.statSync(result.paths.dir).mode & 0o777).toBe(0o700)
  })

  it("writes the trace checkpoints in order and never copies raw stdout", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("trace-tool", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    const events = readTrace(result.paths.tracePath)
    expect(events.map((event) => event.event)).toEqual([
      "run-start",
      "plugin-start",
      "preflight",
      "exec",
      "parse",
      "normalise",
      "dedupe",
      "run-end",
    ])
    expect(events[0]?.plugin).toBeNull()
    expect(events[1]?.plugin).toBe("trace-tool")
    // The SARIF message "one result" must never reach the trace.
    expect(JSON.stringify(events)).not.toContain("one result")
  })

  it("traces an unavailable plugin with its install hint and no exec", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("ghost-trace", {
        requires: { binaries: ["definitely-not-a-binary-xyz"] },
        install: { hint: "brew install ghost" },
      }),
      "unavailable",
    )
    plugin.missingBinaries = ["definitely-not-a-binary-xyz"]
    const result = await runScan(options(root, [plugin]))
    const events = readTrace(result.paths.tracePath)
    const names = events.map((event) => event.event)
    expect(names).toContain("plugin-unavailable")
    expect(names).not.toContain("exec")
    expect(events.find((event) => event.event === "plugin-unavailable")?.data.hint).toBe(
      "brew install ghost",
    )
  })

  it("removes the run directory it created when the run throws, and keeps a completed one", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("vanishing", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    fs.rmSync(path.join(plugin.dir, "plugin.json"))
    await expect(runScan(options(root, [plugin]))).rejects.toThrow()
    const runsDir = path.join(root, ".openscan", "runs")
    expect(fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []).toEqual([])

    const root2 = tempDir()
    const ok = fixture(
      root2,
      manifest("kept", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const result = await runScan(options(root2, [ok]))
    expect(fs.existsSync(result.paths.dir)).toBe(true)
  })

  it("marks a finding that already existed in the previous run", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("stable-tool", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const first = await runScan(options(root, [plugin]))
    expect(first.findings[0]?.newSinceBaseline).toBeUndefined()
    const second = await runScan(options(root, [plugin]))
    expect(second.findings[0]?.newSinceBaseline).toBe(false)
  })

  it("turns a fatal exit into one plugin-error finding carrying the stderr tail", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("fatal-tool", {
        command: {
          argv: ["node", "-e", "process.stderr.write('boom detail'); process.exit(3)"],
          parser: "sarif",
          exitCodes: { fatal: [3] },
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("error")
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-error")
    expect(result.findings[0]?.message).toContain("boom detail")
  })

  it("records a timeout as plugin-timeout", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("slow-tool", {
        command: { argv: ["node", "-e", "setInterval(() => {}, 1000)"], parser: "sarif", timeoutMs: 300 },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("timeout")
    expect(result.plugins[0]?.timedOut).toBe(true)
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
  })

  it("never spawns a plugin whose binary is missing, and quotes the install hint", async () => {
    const root = tempDir()
    const marker = path.join(root, "spawned.txt")
    const plugin = fixture(root, manifest("ghost-tool", {
      requires: { binaries: ["definitely-not-a-binary-xyz"] },
      install: { hint: "brew install ghost-tool" },
      command: {
        argv: ["definitely-not-a-binary-xyz", marker],
        parser: "sarif",
      },
    }), "unavailable")
    plugin.missingBinaries = ["definitely-not-a-binary-xyz"]
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("unavailable")
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-unavailable")
    expect(result.findings[0]?.message).toContain("brew install ghost-tool")
    expect(fs.existsSync(marker)).toBe(false)
  })

  it("runs a code plugin in-process with the run context", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "code-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "code-demo", name: "Code", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx: { target: { id: string }; log: (m: string) => void; workDir: string }) => {
    ctx.log("hello from " + ctx.target.id)
    return [{ rule: "code-rule", severity: "medium", message: "from code plugin", cwe: ["CWE-79"] }]
  },
}\n`)
    const value = manifest("code-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("findings")
    expect(result.findings[0]?.rule).toBe("code-rule")
    expect(result.findings[0]?.owasp).toBe("A05:2025")
    expect(
      fs.readFileSync(path.join(result.paths.dir, "code-demo", "plugin.log"), "utf8"),
    ).toContain("hello from fixture")
  })
})

describe("plugin args", () => {
  const argvEcho = `const a=process.argv.slice(1);process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:a.join('|')}}]}]}))`

  it("appends plugin args to a command adapter's argv in order and records them", async () => {
    const root = tempDir()
    const withArgs = fixture(
      root,
      manifest("args-tool", {
        command: { argv: ["node", "-e", argvEcho, "{target}"], parser: "sarif" },
      }),
    )
    const withoutArgs = fixture(root, manifest("plain-tool", {
      command: { argv: ["node", "-e", argvEcho, "{target}"], parser: "sarif" },
    }))
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const result = await runScan({
      ...options(root, [withArgs, withoutArgs]),
      target: { id: "t", kind: "path", path: targetPath },
      pluginArgs: { "args-tool": ["--extra", "value"] },
    })
    const message = result.findings.find((f) => f.plugin === "args-tool")?.message ?? ""
    expect(message).toBe(`${targetPath}|--extra|value`)
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as {
      plugins: { id: string; args?: string[] }[]
    }
    expect(meta.plugins.find((p) => p.id === "args-tool")?.args).toEqual(["--extra", "value"])
    expect(meta.plugins.find((p) => p.id === "plain-tool")?.args).toBeUndefined()
    const exec = readTrace(result.paths.tracePath).find(
      (e) => e.event === "exec" && e.plugin === "args-tool",
    )
    expect(exec?.data.args).toEqual(["--extra", "value"])
    expect(readTrace(result.paths.tracePath).some((e) => e.event === "secret-arg")).toBe(false)
  })

  it("hands plugin args to a code plugin", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "code-args")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "code-args", name: "Code", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx: { args: readonly string[]; log: (m: string) => void }) => {
    ctx.log("args:" + ctx.args.join(","))
    return []
  },
}\n`)
    const value = manifest("code-args", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const withArgs = await runScan({ ...options(root, [plugin]), pluginArgs: { "code-args": ["a", "b"] } })
    expect(
      fs.readFileSync(path.join(withArgs.paths.dir, "code-args", "plugin.log"), "utf8"),
    ).toContain("args:a,b")
    const without = await runScan(options(root, [plugin]))
    expect(fs.readFileSync(path.join(without.paths.dir, "code-args", "plugin.log"), "utf8")).toContain(
      "args:",
    )
    expect(fs.readFileSync(path.join(without.paths.dir, "code-args", "plugin.log"), "utf8")).not.toContain(
      "args:a,b",
    )
  })
})

describe("runner hardening · run-scan", () => {


















  it("does not use another target's run as the baseline", async () => {
    const root = tempDir()
    const sarif = sarifWithOneResult
    const plugin = fixture(
      root,
      manifest("same-id-tool", {
        command: { argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarif)})`], parser: "sarif" },
      }),
    )
    const targetA = { id: "same", kind: "path" as const, path: path.join(root, "a") }
    const targetB = { id: "same", kind: "path" as const, path: path.join(root, "b") }
    fs.mkdirSync(targetA.path, { recursive: true })
    fs.mkdirSync(targetB.path, { recursive: true })
    await runScan({ ...options(root, [plugin]), target: targetA })
    const second = await runScan({ ...options(root, [plugin]), target: targetB })
    expect(second.findings[0]?.newSinceBaseline).toBeUndefined()
  })
})
