import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { createRunPaths } from "../evidence.ts"
import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { PluginManifestSchema } from "../schema.ts"
import { TraceWriter } from "../trace.ts"
import { runCodePlugin, type CodePluginInput } from "./code-plugin.ts"
import { stubFinding } from "./stub.ts"
import type { RunnerOptions } from "./types.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-code-plugin-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function input(source: string, signal?: AbortSignal): CodePluginInput {
  const root = tempDir()
  const dir = path.join(root, "plugins", "demo-code")
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "index.ts"), source)
  const manifest = PluginManifestSchema.parse({
    schemaVersion: 1,
    id: "demo-code",
    name: "Demo code",
    version: "1.0.0",
    description: "fixture",
    kind: "code",
    capabilities: ["sast"],
    targets: ["path"],
    entry: "./index.ts",
  }) as PluginManifest
  const plugin: RegisteredPlugin = { manifest, dir, state: "available", missingBinaries: [] }
  const paths = createRunPaths(root)
  const options: RunnerOptions = {
    root,
    target: { id: "t", kind: "path", path: root },
    plugins: [plugin],
    settings: {
      concurrency: 1,
      commandTimeoutMs: 5_000,
      codeTimeoutMs: 5_000,
      maxStdoutBytes: 1024,
      maxStderrBytes: 1024,
      keepRuns: 10,
      budgetMs: 0,
      cache: false,
    },
    ...(signal === undefined ? {} : { signal }),
  }
  return {
    plugin,
    options,
    paths,
    trace: new TraceWriter(paths.tracePath),
    pluginId: "demo-code",
    workDir: paths.workDir,
    evidenceDir: dir,
    pluginLog: () => {},
    exec: async () => ({ code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }),
    started: Date.now(),
  }
}

describe("stubFinding", () => {
  it("is one synthetic finding", () => {
    expect(stubFinding("r", "m", "high")).toEqual({ rule: "r", title: "r", severity: "high", message: "m" })
  })
})

describe("runCodePlugin", () => {
  it("runs a code plugin and keeps its findings", async () => {
    const ctx = input('export default { async run() { return [{ rule: "r1", title: "R1", severity: "high", message: "m" }] } }\n')
    const result = await runCodePlugin(ctx)
    ctx.trace.close()
    expect(result.outcome).toBe("findings")
    expect(result.raw.map((finding) => finding.rule)).toEqual(["r1"])
  })

  it("hands the plugin the config root and credentialed consent", async () => {
    const ctx = input(
      'export default { async run(ctx) { return [{ rule: "r1", severity: "info", message: `${ctx.root}|${String(ctx.allowCredentialed)}` }] } }\n',
    )
    ctx.options.allowCredentialed = true
    const result = await runCodePlugin(ctx)
    ctx.trace.close()
    expect(result.raw[0]?.message).toBe(`${ctx.options.root}|true`)
    expect(ctx.options.root).toBeTruthy()
  })

  it("refuses an entry that resolves outside its plugin directory", async () => {
    const ctx = input('export default { async run() { return [] } }\n')
    fs.writeFileSync(
      path.join(ctx.options.root, "outside.ts"),
      'export default { async run() { return [] } }\n',
    )
    ctx.plugin.manifest.entry = "../../outside.ts"
    await expect(runCodePlugin(ctx)).rejects.toThrow(/outside its plugin directory/)
    ctx.trace.close()
  })

  it("classifies an already-aborted run as an error without invoking the plugin", async () => {
    const controller = new AbortController()
    controller.abort()
    const ctx = input('export default { async run() { return [] } }\n', controller.signal)
    const result = await runCodePlugin(ctx)
    ctx.trace.close()
    expect(result.outcome).toBe("error")
    expect(result.raw[0]?.rule).toBe("plugin-aborted")
  })
})
