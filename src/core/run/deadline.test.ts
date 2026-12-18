import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { PluginManifestSchema } from "../schema.ts"
import { runScan, type RunnerOptions } from "../runner.ts"
import { readTrace } from "../trace.ts"
import { armDeadline, deadlineExceeded } from "./deadline.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-deadline-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function plugin(root: string, id: string, script: string): RegisteredPlugin {
  const manifest = PluginManifestSchema.parse({
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.0.0",
    description: "fixture",
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    command: { argv: ["node", "-e", script, "{target}"], parser: "sarif", timeoutMs: 10_000 },
  }) as PluginManifest
  const dir = path.join(root, "plugins", id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(manifest))
  return { manifest, dir, state: "available", missingBinaries: [] }
}

function options(root: string, plugins: RegisteredPlugin[], budgetMs = 0): RunnerOptions {
  return {
    root,
    target: { id: "fixture", kind: "path", path: root },
    plugins,
    settings: {
      concurrency: 1,
      commandTimeoutMs: 30_000,
      codeTimeoutMs: 30_000,
      maxStdoutBytes: 1024 * 1024,
      maxStderrBytes: 64 * 1024,
      keepRuns: 10,
      cache: false,
      budgetMs,
    },
  }
}

describe("armDeadline", () => {
  it("returns the caller's signal unchanged with no budget", () => {
    const parent = new AbortController().signal
    const deadline = armDeadline(parent, 0)
    expect(deadline.signal).toBe(parent)
    expect(deadline.deadlineAt).toBeUndefined()
    deadline.dispose()
  })

  it("aborts when the budget expires and pins the boundary", async () => {
    const deadline = armDeadline(undefined, 30)
    expect(deadline.deadlineAt).toBeTypeOf("number")
    expect(deadlineExceeded(deadline.deadlineAt, deadline.deadlineAt! - 1)).toBe(false)
    expect(deadlineExceeded(deadline.deadlineAt, deadline.deadlineAt!)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(deadline.signal.aborted).toBe(true)
    deadline.dispose()
  })
})

describe("run deadline", () => {
  it("stops a long sleeper quickly and records the deadline", async () => {
    const root = tempDir()
    const started = Date.now()
    const result = await runScan({
      ...options(root, [plugin(root, "slow", "setTimeout(() => {}, 10000)")], 200),
    })
    expect(Date.now() - started).toBeLessThan(3_000)
    expect(result.plugins[0]?.outcome).toBe("timeout")
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as {
      deadline?: { budgetMs: number; at: string }
    }
    expect(meta.deadline?.budgetMs).toBe(200)
    expect(typeof meta.deadline?.at).toBe("string")
  })

  it("does not start a plugin after the deadline", async () => {
    const root = tempDir()
    const result = await runScan({
      ...options(root, [plugin(root, "first", "setTimeout(() => {}, 5000)"), plugin(root, "second", "0")], 100),
    })
    expect(result.plugins.map((entry) => entry.outcome)).toEqual(["timeout", "timeout"])
    const events = readTrace(result.paths.tracePath)
    expect(
      events.some((event) => event.plugin === "second" && event.event === "plugin-checkpoint"),
    ).toBe(true)
    expect(events.some((event) => event.plugin === "second" && event.event === "exec")).toBe(false)
  })

  it("writes no deadline record without a budget", async () => {
    const root = tempDir()
    const result = await runScan({ ...options(root, [plugin(root, "fast", "0")]) })
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as { deadline?: unknown }
    expect(meta.deadline).toBeUndefined()
  })
})
