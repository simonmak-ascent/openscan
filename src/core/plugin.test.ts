/**
 * Type-level contract test: `plugin.ts` exports only types, so this file is compiled by
 * `pnpm typecheck` and exercises the documented manifest/finding shapes at compile time.
 */
import { describe, expect, it } from "vitest"
import type { PluginManifest, RawFinding, RunContext, SecurityPlugin } from "./plugin.ts"

const manifest: PluginManifest = {
  schemaVersion: 1,
  id: "demo-plugin",
  name: "Demo",
  version: "1.0.0",
  description: "Test fixture for the plugin contract.",
  kind: "code",
  capabilities: ["sast"],
  targets: ["path"],
  entry: "./index.ts",
  links: { homepage: "https://example.test", repository: "https://example.test/repo", license: "MIT" },
  valueAdd: "Adds a normalised finding on top of the tool's own output.",
}

const plugin: SecurityPlugin = {
  manifest,
  run: async (ctx) => [
    {
      rule: "demo-rule",
      severity: "info",
      message: `ran for ${ctx.target.id}`,
      owasp: "A05",
      remediation: "Upgrade the package.",
      confidence: 0.8,
      fixable: true,
    } satisfies RawFinding,
  ],
}

describe("plugin contract", () => {
  it("RunContext carries optional root and allowCredentialed fields", () => {
    const empty: Pick<RunContext, "root" | "allowCredentialed"> = {}
    const set: Pick<RunContext, "root" | "allowCredentialed"> = { root: "/repo", allowCredentialed: true }
    expect(empty).toEqual({})
    expect(set.root).toBe("/repo")
    expect(set.allowCredentialed).toBe(true)
  })

  it("accepts a code plugin whose manifest follows the documented shape", () => {
    expect(plugin.manifest.id).toMatch(/^[a-z][a-z0-9-]*$/)
    expect(plugin.manifest.schemaVersion).toBe(1)
    expect(plugin.manifest.kind).toBe("code")
  })

  it("returns raw findings from run(ctx)", async () => {
    const findings = await plugin.run({
      runId: "test-run",
      target: { id: "t", kind: "path", path: "/tmp" },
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
    expect(findings).toHaveLength(1)
    expect(findings[0]?.owasp).toBe("A05")
  })
})
