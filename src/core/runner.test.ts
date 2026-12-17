import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "./plugin.ts"
import type { RegisteredPlugin } from "./registry.ts"
import { assertJsonDepth } from "./parsers/index.ts"
import {
  childEnv,
  execCaptured,
  preflightPathTarget,
  runScan,
  withTargetSeparator,
  type RunnerOptions,
} from "./runner.ts"
import { loadScope } from "./scope.ts"
import { readTrace } from "./trace.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-runner-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function manifest(id: string, overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.0.0",
    description: "Runner fixture.",
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    command: { argv: ["node", "-e", "0"], parser: "sarif" },
    ...overrides,
  }
}

function fixture(root: string, value: PluginManifest, state: RegisteredPlugin["state"] = "available"): RegisteredPlugin {
  const dir = path.join(root, "plugins", value.id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
  return { manifest: value, dir, state, missingBinaries: [] }
}

function options(root: string, plugins: RegisteredPlugin[]): RunnerOptions {
  return {
    root,
    target: { id: "fixture", kind: "path", path: root },
    plugins,
    settings: {
      concurrency: 2,
      commandTimeoutMs: 5_000,
      codeTimeoutMs: 5_000,
      maxStdoutBytes: 1024 * 1024,
      maxStderrBytes: 64 * 1024,
      keepRuns: 10,
    },
  }
}

const sarifWithOneResult = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "fixture", rules: [{ id: "r1", shortDescription: { text: "R1" } }] } },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "one result" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "src/a.ts" }, region: { startLine: 3 } } }],
        },
      ],
    },
  ],
})

describe("execCaptured", () => {
  it("scrubs the environment: a planted token is not visible to the child", async () => {
    process.env.OPENSCAN_TEST_TOKEN = "planted-secret"
    try {
      expect(childEnv()).not.toHaveProperty("OPENSCAN_TEST_TOKEN")
      const result = await execCaptured("node", [
        "-e",
        "process.stdout.write(process.env.OPENSCAN_TEST_TOKEN ?? 'absent')",
      ])
      expect(result.stdout).toBe("absent")
      const passed = await execCaptured(
        "node",
        ["-e", "process.stdout.write(process.env.OPENSCAN_TEST_TOKEN ?? 'absent')"],
        { env: childEnv(["OPENSCAN_TEST_TOKEN"]) },
      )
      expect(passed.stdout).toBe("planted-secret")
    } finally {
      delete process.env.OPENSCAN_TEST_TOKEN
    }
  })

  it("sets the telemetry opt-outs and passes a proxy through only when present", () => {
    const env = childEnv()
    expect(env.DO_NOT_TRACK).toBe("1")
    expect(env.SEMGREP_SEND_METRICS).toBe("off")
    expect(env.HTTP_PROXY).toBeUndefined()
    process.env.HTTP_PROXY = "http://proxy.test:3128"
    try {
      expect(childEnv().HTTP_PROXY).toBe("http://proxy.test:3128")
    } finally {
      delete process.env.HTTP_PROXY
    }
  })

  it("caps output and records truncation", async () => {
    const result = await execCaptured("node", ["-e", "process.stdout.write('x'.repeat(4096))"], {
      maxStdoutBytes: 1024,
    })
    expect(result.stdout.length).toBe(1024)
    expect(result.truncated).toBe(true)
  })

  it("runs a command adapter with no time cap when the manifest sets timeoutMs 0", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("uncapped-tool", {
        command: {
          argv: ["node", "-e", `setTimeout(() => process.stdout.write(${JSON.stringify(sarifWithOneResult)}), 400)`, "{target}"],
          parser: "sarif",
          timeoutMs: 0,
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 100
    const result = await runScan(opts)
    expect(result.plugins[0]?.timedOut).toBe(false)
    expect(result.plugins[0]?.outcome).toBe("findings")
  })

  it("kills a child that outlives its timeout", async () => {
    const started = Date.now()
    const result = await execCaptured("node", ["-e", "setInterval(() => {}, 1000)"], {
      timeoutMs: 300,
    })
    expect(result.timedOut).toBe(true)
    expect(Date.now() - started).toBeLessThan(5_000)
  })
})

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

describe("scope", () => {
  const dastManifest = (id: string): PluginManifest =>
    manifest(id, { capabilities: ["dast"], targets: ["url"] })
  const urlTarget = { id: "u", kind: "url" as const, url: "http://127.0.0.1:1/" }

  it("scope: records the operator note and owner in run.json", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-tool"))
    const result = await runScan({
      ...options(root, [plugin]),
      scope: { note: "targets/owasp-lab owned by ops", owner: "ops" },
    })
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as {
      scope?: { note: string; owner?: string; recordedAt: string }
    }
    expect(meta.scope).toMatchObject({ note: "targets/owasp-lab owned by ops", owner: "ops" })
    expect(typeof meta.scope?.recordedAt).toBe("string")
  })

  it("scope: traces unconfirmed active DAST when no note was recorded", async () => {
    const root = tempDir()
    const plugin = fixture(root, dastManifest("dast-scope"))
    const result = await runScan({ ...options(root, [plugin]), target: urlTarget, allowActive: true })
    const event = readTrace(result.paths.tracePath).find((entry) => entry.event === "scope-unconfirmed")
    expect(event?.plugin).toBe("dast-scope")
    expect(String(event?.data.reason)).toContain("scope")
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as { scope?: unknown }
    expect(meta.scope).toBeUndefined()
  })

  it("scope: no checkpoint without allow-active or for a non-DAST plugin", async () => {
    const root = tempDir()
    const dast = fixture(root, dastManifest("dast-scope"))
    const withoutActive = await runScan({ ...options(root, [dast]), target: urlTarget })
    expect(
      readTrace(withoutActive.paths.tracePath).some((entry) => entry.event === "scope-unconfirmed"),
    ).toBe(false)
    const plain = fixture(root, manifest("plain-scope"))
    const withActive = await runScan({ ...options(root, [plain]), allowActive: true })
    expect(
      readTrace(withActive.paths.tracePath).some((entry) => entry.event === "scope-unconfirmed"),
    ).toBe(false)
  })
})

describe("scope authorization", () => {
  const NOW = new Date("2026-12-17T00:00:00Z")
  function recordFile(host: string): string {
    const file = path.join(tempDir(), "auth.json")
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        owner: "o",
        engagement: "e",
        hosts: [{ host }],
        expiresAt: "2030-01-01T00:00:00Z",
      }),
    )
    return file
  }

  it("scope: records the authorization summary with and without a note", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-tool"))
    const authorization = loadScope(recordFile("example.com"))
    const withNote = await runScan({
      ...options(root, [plugin]),
      scope: { note: "n" },
      authorization,
      now: NOW,
    })
    const meta = JSON.parse(fs.readFileSync(withNote.paths.runJson, "utf8")) as {
      scope?: { note?: string; authorization?: { outcome: string; recordSha256: string; evaluatedAt: string } }
    }
    expect(meta.scope?.note).toBe("n")
    expect(meta.scope?.authorization).toMatchObject({
      outcome: "allowed",
      recordSha256: authorization.sha256,
      evaluatedAt: NOW.toISOString(),
    })
    const only = await runScan({ ...options(root, [plugin]), authorization, now: NOW })
    const meta2 = JSON.parse(fs.readFileSync(only.paths.runJson, "utf8")) as {
      scope?: { note?: string; authorization?: { outcome: string } }
    }
    expect(meta2.scope?.note).toBeUndefined()
    expect(meta2.scope?.authorization?.outcome).toBe("allowed")
  })

  it("scope: refuses an out-of-scope record before spawning", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-host", { targets: ["host"] }))
    const result = await runScan({
      ...options(root, [plugin]),
      target: { id: "h", kind: "host", host: "example.com" },
      authorization: loadScope(recordFile("other.com")),
      now: NOW,
    })
    expect(result.plugins[0]?.outcome).toBe("scope-refused")
    const events = readTrace(result.paths.tracePath)
    expect(events.some((entry) => entry.event === "scope-refused")).toBe(true)
    expect(events.some((entry) => entry.event === "exec")).toBe(false)
    expect(result.findings.some((finding) => finding.rule === "scope-refused")).toBe(true)
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as { tools?: unknown[] }
    expect(meta.tools).toEqual([])
  })
})

describe("runner hardening", () => {
  it("inserts -- before a standalone target and never twice", () => {
    expect(withTargetSeparator(["tool", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--src={target}"])).toEqual(["tool", "--src={target}"])
  })

  it("refuses a symlink that escapes the target root", () => {
    const root = tempDir()
    const outside = tempDir()
    fs.writeFileSync(path.join(outside, "secret.txt"), "x")
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "escape.txt"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "escape.txt"))
    fs.writeFileSync(path.join(root, "inside.txt"), "y")
    fs.symlinkSync(path.join(root, "inside.txt"), path.join(root, "inside-link.txt"))
    expect(() => preflightPathTarget(root)).not.toThrow()
  })

  it("rejects a hostile target name", () => {
    const hostile = path.join(tempDir(), "-rf")
    fs.mkdirSync(hostile)
    expect(() => preflightPathTarget(hostile)).toThrow(/hostile target name/)
  })

  it("caps JSON nesting depth", () => {
    expect(() => assertJsonDepth("[".repeat(100) + "]".repeat(100))).toThrow(/depth cap/)
    expect(() => assertJsonDepth("[1,2,3]")).not.toThrow()
  })

  it("refuses an escaping symlink inside node_modules and only allows the ancestor workspace store", () => {
    const workspace = tempDir()
    fs.writeFileSync(path.join(workspace, "pnpm-workspace.yaml"), "packages:\n  - targets/*\n")
    const root = path.join(workspace, "targets", "demo")
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true })
    const outside = tempDir()
    fs.writeFileSync(path.join(outside, "secret.txt"), "s")
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "node_modules", "evil"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "node_modules", "evil"))
    // An unrelated node_modules outside the workspace is still an escape.
    const externalStore = path.join(outside, "node_modules", "pkg")
    fs.mkdirSync(externalStore, { recursive: true })
    fs.symlinkSync(externalStore, path.join(root, "node_modules", "pkg"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "node_modules", "pkg"))
    const workspaceStore = path.join(workspace, "node_modules", ".pnpm", "pkg", "node_modules", "pkg")
    fs.mkdirSync(workspaceStore, { recursive: true })
    fs.symlinkSync(workspaceStore, path.join(root, "node_modules", "pkg"))
    expect(() => preflightPathTarget(root)).not.toThrow()
  })

  it("fails closed when the target-owned walk exceeds its limit", () => {
    const root = tempDir()
    for (const name of ["a", "b", "c"]) fs.writeFileSync(path.join(root, name), "x")
    expect(() => preflightPathTarget(root, 2)).toThrow(/too large to preflight/)
  })

  it("never re-expands placeholders inside an attacker-controlled target path", async () => {
    const root = tempDir()
    const tricky = path.join(root, "a{workDir}b")
    fs.mkdirSync(tricky)
    const sarifEcho = `const a=process.argv.slice(1);process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:a.join('|')}}]}]}))`
    const plugin = fixture(
      root,
      manifest("echo-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{target}"], parser: "sarif" },
      }),
    )
    const opts = options(root, [plugin])
    opts.target = { id: "tricky", kind: "path", path: tricky }
    const result = await runScan(opts)
    expect(result.findings[0]?.message).toBe(tricky)
  })

  it("accepts a regular file as a path target", async () => {
    const root = tempDir()
    const file = path.join(root, "Cargo.lock")
    fs.writeFileSync(file, "version = 3\n")
    const sarifEcho = `process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:process.argv[1]}}]}]}))`
    const plugin = fixture(
      root,
      manifest("file-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{target}"], parser: "sarif" },
      }),
    )
    const opts = options(root, [plugin])
    opts.target = { id: "file", kind: "path", path: file }
    const result = await runScan(opts)
    expect(result.findings[0]?.message).toBe(file)
  })

  it("substitutes {pluginDir} with the adapter's own directory once", async () => {
    const root = tempDir()
    const sarifEcho = `process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:process.argv[1]}}]}]}))`
    const plugin = fixture(
      root,
      manifest("dir-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{pluginDir}"], parser: "sarif" },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings[0]?.message).toBe(path.join(root, "plugins", "dir-tool"))
  })

  it("never copies raw tool output into a parse-error finding or the trace", async () => {
    const root = tempDir()
    const secret = "AKIA-RAW-SECRET-IN-OUTPUT"
    const plugin = fixture(
      root,
      manifest("bad-json-tool", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"broken": "${secret}"')`],
          parser: "trivy-json",
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings[0]?.rule).toBe("plugin-parse-error")
    expect(JSON.stringify(result.findings)).not.toContain(secret)
    expect(JSON.stringify(readTrace(result.paths.tracePath))).not.toContain(secret)
  })

  it("partial: keeps parsed findings from stdout captured before a timeout", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-sarif", {
        command: {
          argv: [
            "node",
            "-e",
            `process.stdout.write(${JSON.stringify(sarifWithOneResult)}); setInterval(() => {}, 1000)`,
          ],
          parser: "sarif",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("timeout")
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("plugin-timeout")
    expect(rules).toContain("r1")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ partial: true, reason: "command-timeout" })
    const evidence = fs.readFileSync(
      path.join(result.paths.dir, "partial-sarif", "stdout.log"),
      "utf8",
    )
    expect(evidence).toContain('"ruleId":"r1"')
  })

  it("partial: retries on complete JSONL lines when the last line is half written", async () => {
    const root = tempDir()
    const complete = JSON.stringify({ "template-id": "tpl", info: { severity: "medium", name: "T" } })
    const payload = `${complete}\n{"template-id":"half"`
    const plugin = fixture(
      root,
      manifest("partial-jsonl", {
        command: {
          argv: [
            "node",
            "-e",
            `process.stdout.write(${JSON.stringify(payload)}); setInterval(() => {}, 1000)`,
          ],
          parser: "nuclei-jsonl",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("plugin-timeout")
    expect(rules).toContain("tpl")
  })

  it("partial: a buffer with no newline keeps only the timeout finding", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-none", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"broken":'); setInterval(() => {}, 1000)`],
          parser: "trivy-json",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
  })

  it("partial: invalid complete lines keep only the timeout finding", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-garbage", {
        command: {
          argv: ["node", "-e", `process.stdout.write('not-json\\n'); setInterval(() => {}, 1000)`],
          parser: "trivy-json",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ partial: true, reason: "command-timeout" })
  })

  it("reports a parse-timeout limit in the trace", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("parse-slow", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.parseTimeoutMs = -1
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("parse-error")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data.limit).toBe("timeout")
  })

  it("marks an interrupted code plugin as an error, not a timeout, and fails pre-aborted runs fast", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "abort-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "abort-demo", name: "Abort", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: (ctx: { signal: AbortSignal }) => new Promise((resolve) => {
    ctx.signal.addEventListener("abort", () => resolve([{ rule: "should-not-win", severity: "info", message: "x" }]))
  }),
}\n`)
    const value = manifest("abort-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const pre = new AbortController()
    pre.abort()
    const preResult = await runScan({ ...options(root, [plugin]), signal: pre.signal })
    expect(preResult.plugins[0]?.outcome).toBe("error")
    expect(preResult.findings[0]?.rule).toBe("plugin-aborted")
    expect(preResult.plugins[0]?.timedOut).toBe(false)
    const live = new AbortController()
    const opts = { ...options(root, [plugin]), signal: live.signal }
    setTimeout(() => live.abort(), 30)
    const liveResult = await runScan(opts)
    expect(liveResult.plugins[0]?.outcome).toBe("error")
    expect(liveResult.findings.map((finding) => finding.rule)).toContain("plugin-aborted")
    expect(liveResult.findings.map((finding) => finding.rule)).not.toContain("plugin-timeout")
  })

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

  it("classifies a code plugin that rejects on abort as timeout or aborted, not plugin-error", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "reject-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "reject-demo", name: "Reject", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: (ctx: { signal: AbortSignal }) => new Promise((_, reject) => {
    ctx.signal.addEventListener("abort", () => reject(new Error("aborted")))
  }),
}\n`)
    const value = manifest("reject-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const timeoutOpts = options(root, [plugin])
    timeoutOpts.settings.codeTimeoutMs = 150
    const timed = await runScan(timeoutOpts)
    expect(timed.plugins[0]?.outcome).toBe("timeout")
    expect(timed.plugins[0]?.timedOut).toBe(true)
    expect(timed.findings.map((finding) => finding.rule)).toContain("plugin-timeout")
    expect(readTrace(timed.paths.tracePath).some((event) => event.event === "exec")).toBe(true)
    const live = new AbortController()
    setTimeout(() => live.abort(), 30)
    const aborted = await runScan({ ...options(root, [plugin]), signal: live.signal })
    expect(aborted.plugins[0]?.outcome).toBe("error")
    expect(aborted.findings.map((finding) => finding.rule)).toContain("plugin-aborted")
  })

  it("times out a code plugin that never finishes", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "hang-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "hang-demo", name: "Hang", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: () => new Promise(() => {}),
}\n`)
    const value = manifest("hang-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const opts = options(root, [plugin])
    opts.settings.codeTimeoutMs = 200
    const started = Date.now()
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
    expect(Date.now() - started).toBeLessThan(3_000)
  })
})
