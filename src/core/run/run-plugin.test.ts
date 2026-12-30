import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { preflightPathTarget, runScan, withTargetSeparator } from "../runner.ts"
import { runPlugin } from "./run-plugin.ts"
import { CacheStore } from "../cache.ts"
import { loadScope } from "../scope.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("runner hardening · run-plugin", () => {


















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
  it("serves a second identical scan from the cache: no throw, hit recorded, exit code replayed", async () => {
    const root = tempDir()
    const value = manifest("cache-demo", {
      command: {
        argv: [
          "node",
          "-e",
          `process.stdout.write(${JSON.stringify(sarifWithOneResult)}); process.exit(1)`,
          "{target}",
        ],
        parser: "sarif",
        exitCodes: { findings: [1] },
      },
    })
    const plugin = fixture(root, value)
    const cache = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 10, maxBytes: 1024 * 1024 })
    const first = await runScan({ ...options(root, [plugin]), cache })
    expect(first.plugins[0]?.outcome).toBe("findings")
    expect(first.plugins[0]?.exitCode).toBe(1)
    const second = await runScan({ ...options(root, [plugin]), cache })
    expect(second.plugins[0]?.outcome).toBe("findings")
    expect(second.plugins[0]?.exitCode).toBe(1)
    expect(
      readTrace(second.paths.tracePath).some((event) => JSON.stringify(event.data ?? {}).includes("plugin:cache-hit")),
    ).toBe(true)
    const files = fs.readdirSync(second.paths.dir, { recursive: true }) as string[]
    expect(files.some((file) => file.endsWith("stdout.log"))).toBe(true)
    expect(files.some((file) => file.endsWith("stderr.log"))).toBe(true)
  })
  it("passes a code plugin's per-call env override without widening the allowlist", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "env-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "env-demo", name: "Env", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx) => {
    const result = await ctx.exec(process.execPath, ["-e", "process.stdout.write(JSON.stringify({override: process.env.ZAP_DATA_DIR ?? null, token: process.env.OPENSCAN_TEST_TOKEN ?? null}))"], { env: { ZAP_DATA_DIR: "override-value" } })
    return [{ rule: "env-probe", severity: "info", message: result.stdout }]
  },
}\n`)
    const value = manifest("env-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    process.env.OPENSCAN_TEST_TOKEN = "planted-secret"
    try {
      const result = await runScan(options(root, [plugin]))
      expect(result.findings[0]?.message).toBe('{"override":"override-value","token":null}')
    } finally {
      delete process.env.OPENSCAN_TEST_TOKEN
    }
  })
  it("never caches a secret scanner's raw output", async () => {
    const root = tempDir()
    const value = manifest("secret-demo", {
      capabilities: ["secrets"],
      command: {
        argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`, "{target}"],
        parser: "sarif",
      },
    })
    const plugin = fixture(root, value)
    const cache = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 10, maxBytes: 1024 * 1024 })
    const first = await runScan({ ...options(root, [plugin]), cache })
    expect(first.plugins[0]?.outcome).toBe("findings")
    const second = await runScan({ ...options(root, [plugin]), cache })
    expect(second.plugins[0]?.outcome).toBe("findings")
    expect(
      readTrace(second.paths.tracePath).some((event) => JSON.stringify(event.data ?? {}).includes("plugin:cache-hit")),
    ).toBe(false)
    expect(cache.size).toBe(0)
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
    opts.partialGraceMs = 200
    const started = Date.now()
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
    expect(Date.now() - started).toBeLessThan(3_000)
  })
  it("keeps findings from a code plugin that settles after the code budget expires", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "late-demo")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "late-demo", name: "Late", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx) => {
    await ctx.exec(process.execPath, ["-e", "setInterval(() => {}, 1000)"])
    return [{ rule: "late-finding", severity: "info", message: "settled after the budget" }]
  },
}\n`)
    const value = manifest("late-demo", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const opts = options(root, [plugin])
    opts.settings.codeTimeoutMs = 200
    opts.partialGraceMs = 2_000
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("plugin-timeout")
    expect(rules).toContain("late-finding")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ partial: true, reason: "code-timeout", findings: 1 })
  })
  it("returns promptly when an external abort arrives during the code-timeout grace", async () => {
    const root = tempDir()
    const dir = path.join(root, "plugins", "hang-grace")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.ts"), `export default {
  manifest: { schemaVersion: 1, id: "hang-grace", name: "Hang", version: "1.0.0",
    description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: () => new Promise(() => {}),
}\n`)
    const value = manifest("hang-grace", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    const live = new AbortController()
    const opts = { ...options(root, [plugin]), signal: live.signal }
    opts.settings.codeTimeoutMs = 150
    opts.partialGraceMs = 3_000
    const started = Date.now()
    setTimeout(() => live.abort(), 400)
    const result = await runScan(opts)
    expect(Date.now() - started).toBeLessThan(1_500)
    expect(result.plugins[0]?.outcome).toBe("timeout")
  })
  it("caps a manifest timeoutMs with an explicit operator scan.timeoutMs", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("slow-manifest", {
        command: { argv: ["node", "-e", "setInterval(() => {}, 1000)"], parser: "sarif", timeoutMs: 3_000 },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 200
    opts.settings.commandTimeoutMsExplicit = true
    const started = Date.now()
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
    expect(Date.now() - started).toBeLessThan(1_500)
  })
  it("lets a manifest timeoutMs win when the operator set no scan.timeoutMs", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("manifest-wins", {
        command: { argv: ["node", "-e", "setInterval(() => {}, 1000)"], parser: "sarif", timeoutMs: 300 },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 5_000
    opts.settings.commandTimeoutMsExplicit = false
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
  })
  it("caps a manifest timeoutMs 0 with an explicit operator scan.timeoutMs", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("zero-manifest", {
        command: {
          argv: ["node", "-e", "setTimeout(() => {}, 2000)"],
          parser: "sarif",
          timeoutMs: 0,
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 300
    opts.settings.commandTimeoutMsExplicit = true
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
  })
  it("never caches cacheExcluded SAST adapters but caches a plain one", async () => {
    for (const id of ["bandit", "semgrep", "opengrep", "njsscan", "gosec", "devskim"]) {
      const root = tempDir()
      const plugin = fixture(
        root,
        manifest(`clone-${id}`, {
          cacheExcluded: true,
          command: {
            argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
            parser: "sarif",
          },
        }),
      )
      const cache = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 10, maxBytes: 1024 * 1024 })
      const result = await runScan({ ...options(root, [plugin]), cache })
      expect(result.plugins[0]?.outcome, id).toBe("findings")
      expect(cache.size, id).toBe(0)
    }
    const root = tempDir()
    const plain = fixture(
      root,
      manifest("plain-sast", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const cache = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 10, maxBytes: 1024 * 1024 })
    await runScan({ ...options(root, [plain]), cache })
    expect(cache.size).toBe(1)
  })
  it("falls back to settings.commandTimeoutMs when the manifest sets no timeoutMs", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("no-manifest-timeout", {
        command: { argv: ["node", "-e", "setInterval(() => {}, 1000)"], parser: "sarif" },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 300
    opts.settings.commandTimeoutMsExplicit = true
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("timeout")
  })
})

void runPlugin
