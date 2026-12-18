import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../core/plugin.ts"
import type { RegisteredPlugin } from "../core/registry.ts"
import { PluginManifestSchema } from "../core/schema.ts"
import { runScan, type RunnerOptions } from "../core/runner.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-bench-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function load(name: string): RegisteredPlugin {
  const dir = path.join(import.meta.dirname, "fixtures", name)
  const manifest = PluginManifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8")),
  ) as PluginManifest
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
      keepRuns: 10,
      budgetMs: 0,
      cache: false,
    },
  }
}

describe("bench fixtures", () => {
  it("sleep: a code plugin that writes marker lines and returns no findings", async () => {
    const root = tempDir()
    const marker = path.join(root, "marker.txt")
    process.env.OPENSCAN_BENCH_MARKER = marker
    try {
      const result = await runScan({
        ...options(root, [load("sleep")]),
        pluginArgs: { "bench-sleep": ["10"] },
      })
      expect(result.plugins[0]?.outcome).toBe("ok")
      expect(result.findings).toHaveLength(0)
      const lines = fs.readFileSync(marker, "utf8").trim().split("\n")
      expect(lines[0]).toMatch(/^start .+ \d+$/)
      expect(lines[1]).toMatch(/^end .+ \d+$/)
    } finally {
      delete process.env.OPENSCAN_BENCH_MARKER
    }
  })

  it("flood: 64 MiB of whitespace then an empty SARIF document still parses", async () => {
    const root = tempDir()
    // Parsing 64 MiB is bounded by the input, not by the 5 s default under a loaded suite.
    const result = await runScan({ ...options(root, [load("flood")]), parseTimeoutMs: 60_000 })
    expect(result.plugins[0]?.outcome).toBe("ok")
    expect(result.findings).toHaveLength(0)
  })

  it("partial: a timed-out adapter keeps the complete SARIF result it wrote", async () => {
    const root = tempDir()
    const result = await runScan(options(root, [load("partial")]))
    // The parsed result survives alongside the timeout finding that explains the kill.
    expect(result.findings.map((finding) => finding.rule).sort()).toEqual(["plugin-timeout", "r1"])
    expect(result.plugins[0]?.outcome).toBe("timeout")
  })
})
