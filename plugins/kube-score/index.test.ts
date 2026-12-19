import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

import { PluginManifestSchema } from "../../src/core/schema.ts"

import type { ExecResult, RunContext } from "../../src/core/plugin.ts"
import plugin from "./index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-kubescore-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const SARIF = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "kube-score", rules: [{ id: "container-image-tag", shortDescription: { text: "Image tag" } }] } },
      results: [
        {
          ruleId: "container-image-tag",
          level: "error",
          message: { text: "The image tag has no explicit version" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "file:///t/pod.yaml" }, region: { startLine: 8 } } }],
        },
      ],
    },
  ],
})

function makeCtx(files: Record<string, string>, out: Partial<ExecResult> = {}): { ctx: RunContext; calls: string[][] } {
  const target = tempDir()
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(target, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  const calls: string[][] = []
  const ctx: RunContext = {
    runId: "kube-run",
    target: { id: "k", kind: "path", path: target },
    workDir: tempDir(),
    evidenceDir: tempDir(),
    log: () => {},
    trace: () => {},
    args: [],
    resolvedArgs: [],
    signal: new AbortController().signal,
    exec: async (command, args) => {
      calls.push([command, ...args])
      return { code: 0, signal: null, stdout: SARIF, stderr: "", timedOut: false, truncated: false, ...out }
    },
  }
  return { ctx, calls }
}

describe("kube-score code plugin", () => {
  it("parses as a valid manifest with an https homepage and a licence", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })

  it("discovers YAML manifests, skips node_modules and parses SARIF", async () => {
    const { ctx, calls } = makeCtx({
      "pod.yaml": "kind: Pod\n",
      "sub/other.yml": "kind: Deployment\n",
      "notes.txt": "not yaml\n",
      "node_modules/x.yaml": "kind: Pod\n",
    })
    const findings = await plugin.run(ctx)
    const argv = calls[0] ?? []
    expect(argv.slice(0, 3)).toEqual(["kube-score", "score", "--output-format"])
    expect(argv).toContain("sarif")
    const files = argv.slice(4)
    expect(files).toHaveLength(2)
    expect(files.some((f) => f.includes("node_modules"))).toBe(false)
    expect(files.some((f) => f.endsWith("notes.txt"))).toBe(false)
    expect(findings[0]).toMatchObject({ rule: "container-image-tag", severity: "high", line: 8 })
    expect(findings[0]?.evidence).toBe("kube-score/kube-score.sarif")
    expect(fs.statSync(path.join(ctx.evidenceDir, "kube-score.sarif")).mode & 0o777).toBe(0o600)
  })

  it("does not spawn when no YAML manifests exist", async () => {
    const { ctx, calls } = makeCtx({ "readme.md": "hello\n" })
    expect(await plugin.run(ctx)).toEqual([])
    expect(calls).toHaveLength(0)
  })
})

describe("kube-score integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("kube-score"))("pins the installed binary's help or version output", () => {
    const result = spawnSync("kube-score", ["version"], { encoding: "utf8", timeout: 30_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
