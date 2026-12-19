import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import plugin from "./index.ts"

const manifest = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8"),
) as { schemaVersion: number; id: string; description: string; kind: string }

describe("my plugin", () => {
  it("has a valid manifest", () => {
    expect(manifest.schemaVersion).toBe(1)
    expect(manifest.id).toMatch(/^[a-z][a-z0-9-]*$/)
    expect(manifest.description.length).toBeGreaterThan(0)
    expect(["command", "code"]).toContain(manifest.kind)
  })

  it("returns raw findings from run(ctx)", async () => {
    const findings = await plugin.run({
      runId: "test-run",
      target: { id: "fixture", kind: "path", path: "/tmp" },
      workDir: "/tmp/work",
      evidenceDir: "/tmp/evidence",
      log: () => {},
      trace: () => {},
      args: [],
      resolvedArgs: [],
      signal: new AbortController().signal,
      exec: async () => ({
        code: 0,
        signal: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        truncated: false,
      }),
    })
    expect(findings.length).toBeGreaterThan(0)
    expect(findings[0]?.rule).toBe("example-rule")
  })
})
