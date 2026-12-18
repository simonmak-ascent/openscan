import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { PluginManifestSchema } from "../schema.ts"
import { runScan, type RunnerOptions } from "../runner.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-inventory-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function plugin(root: string, id: string): RegisteredPlugin {
  const manifest = PluginManifestSchema.parse({
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.0.0",
    description: "fixture",
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    command: { argv: ["node", "-e", "0", "{target}"], parser: "sarif" },
    requires: { binaries: ["node"] },
  }) as PluginManifest
  const dir = path.join(root, "plugins", id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(manifest))
  return { manifest, dir, state: "available", missingBinaries: [] }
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
      budgetMs: 0,
      keepRuns: 10,
      cache: false,
    },
  }
}

describe("tool inventory injection", () => {
  it("probes once per plugin unless an inventory is injected", async () => {
    const root = tempDir()
    const plugins = ["a", "b", "c"].map((id) => plugin(root, id))
    let calls = 0
    const probe = (): string => {
      calls += 1
      return "v1"
    }
    await runScan({ ...options(root, plugins), probe })
    expect(calls).toBe(3)
    calls = 0
    await runScan({ ...options(root, plugins), tools: [] })
    expect(calls).toBe(0)
  })
})
