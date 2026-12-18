import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { preflightPathTarget, runScan, withTargetSeparator } from "../runner.ts"
import { runPlugin } from "./run-plugin.ts"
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

void runPlugin
