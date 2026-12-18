import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import type { RunnerOptions } from "../runner.ts"

const scratch: string[] = []

export function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-runner-"))
  scratch.push(dir)
  return dir
}

/** Each test file registers this with `afterEach(cleanup)`. */
export function cleanup(): void {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
}

export function manifest(id: string, overrides: Partial<PluginManifest> = {}): PluginManifest {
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

export function fixture(root: string, value: PluginManifest, state: RegisteredPlugin["state"] = "available"): RegisteredPlugin {
  const dir = path.join(root, "plugins", value.id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
  return { manifest: value, dir, state, missingBinaries: [] }
}

export function options(root: string, plugins: RegisteredPlugin[]): RunnerOptions {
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

export const sarifWithOneResult = JSON.stringify({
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
