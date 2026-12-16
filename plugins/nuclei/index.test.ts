import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"

import { parseOutput } from "../../src/core/parsers/index.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("nuclei adapter", () => {
  it("is an exclusive DAST adapter with a safe flag-valued target and no time cap", () => {
    expect(manifest.id).toBe("nuclei")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.exclusive).toBe(true)
    if (manifest.kind === "command") {
      expect(manifest.command.argv).toContain("-u={target}")
      // 0 means no overall cap; the process still stops on abort.
      expect(manifest.command.timeoutMs).toBe(0)
      for (const flag of ["-rl", "-c", "-ni", "-timeout", "-retries"]) {
        expect(manifest.command.argv).toContain(flag)
      }
    }
  })

  it("wires the nuclei-jsonl parser", () => {
    const findings = parseOutput(
      "nuclei-jsonl",
      `${JSON.stringify({ "template-id": "t", info: { severity: "high", name: "T" } })}\n`,
      { plugin: "nuclei", evidence: [] },
    )
    expect(findings[0]?.severity).toBe("high")
  })
})

describe("nuclei integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("nuclei"))("pins the installed binary's version command", () => {
    const result = spawnSync("nuclei", ["-version"], { encoding: "utf8", timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
    const declared =
      manifest.kind === "command" ? (manifest.command.exitCodes?.findings ?? [0]) : [0]
    expect(declared).toContain(result.status)
  })
})
