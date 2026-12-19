import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

import type { RunContext } from "../../src/core/plugin.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import plugin from "./index.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-kubescape-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

let seen: { command: string; args: string[] } | undefined

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("kubescape adapter", () => {
  it("carries a valid path manifest", () => {
    expect(manifest.id).toBe("kubescape")
    expect(manifest.kind).toBe("code")
    expect(manifest.targets).toEqual(["path"])
  })

  it("runs Kubescape into the evidence directory and parses the report", async () => {
    const evidenceDir = tempDir()
    const ctx: RunContext = {
      runId: "t",
      target: { id: "t", kind: "path", path: "/work/manifests" },
      workDir: tempDir(),
      evidenceDir,
      log: () => {},
      trace: () => {},
      args: [],
      resolvedArgs: [],
      signal: new AbortController().signal,
      exec: async (command, args) => {
        seen = { command, args }
        fs.writeFileSync(
          path.join(evidenceDir, "kubescape.json"),
          JSON.stringify({ results: [{ resourceSource: { relativePath: "a.yaml" }, controls: [{ controlID: "C-1", name: "Privileged", status: { status: "failed" }, severity: { scoreFactor: 9 } }] }] }),
        )
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
      },
    }
    const findings = await plugin.run(ctx)
    expect(seen?.command).toBe("kubescape")
    expect(seen?.args.slice(0, 2)).toEqual(['scan', '/work/manifests'])
    expect(findings[0]).toMatchObject({ rule: "C-1", severity: "critical", file: "a.yaml" })
  })
})

describe("kubescape integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("kubescape"))("prints its version", () => {
    const result = spawnSync("kubescape", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
