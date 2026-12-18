import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { preflightPathTarget, runScan, withTargetSeparator } from "../runner.ts"
import { loadScope } from "../scope.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("scope", () => {
  const dastManifest = (id: string): PluginManifest =>
    manifest(id, { capabilities: ["dast"], targets: ["url"] })
  const urlTarget = { id: "u", kind: "url" as const, url: "http://127.0.0.1:1/" }

  it("scope: records the operator note and owner in run.json", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-tool"))
    const result = await runScan({
      ...options(root, [plugin]),
      scope: { note: "targets/owasp-lab owned by ops", owner: "ops" },
    })
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as {
      scope?: { note: string; owner?: string; recordedAt: string }
    }
    expect(meta.scope).toMatchObject({ note: "targets/owasp-lab owned by ops", owner: "ops" })
    expect(typeof meta.scope?.recordedAt).toBe("string")
  })

  it("scope: traces unconfirmed active DAST when no note was recorded", async () => {
    const root = tempDir()
    const plugin = fixture(root, dastManifest("dast-scope"))
    const result = await runScan({ ...options(root, [plugin]), target: urlTarget, allowActive: true })
    const event = readTrace(result.paths.tracePath).find((entry) => entry.event === "scope-unconfirmed")
    expect(event?.plugin).toBe("dast-scope")
    expect(String(event?.data.reason)).toContain("scope")
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as { scope?: unknown }
    expect(meta.scope).toBeUndefined()
  })

  it("scope: no checkpoint without allow-active or for a non-DAST plugin", async () => {
    const root = tempDir()
    const dast = fixture(root, dastManifest("dast-scope"))
    const withoutActive = await runScan({ ...options(root, [dast]), target: urlTarget })
    expect(
      readTrace(withoutActive.paths.tracePath).some((entry) => entry.event === "scope-unconfirmed"),
    ).toBe(false)
    const plain = fixture(root, manifest("plain-scope"))
    const withActive = await runScan({ ...options(root, [plain]), allowActive: true })
    expect(
      readTrace(withActive.paths.tracePath).some((entry) => entry.event === "scope-unconfirmed"),
    ).toBe(false)
  })
})

describe("scope authorization", () => {
  const NOW = new Date("2026-12-17T00:00:00Z")
  function recordFile(host: string): string {
    const file = path.join(tempDir(), "auth.json")
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        owner: "o",
        engagement: "e",
        hosts: [{ host }],
        expiresAt: "2030-01-01T00:00:00Z",
      }),
    )
    return file
  }

  it("scope: records the authorization summary with and without a note", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-tool"))
    const authorization = loadScope(recordFile("example.com"))
    const withNote = await runScan({
      ...options(root, [plugin]),
      scope: { note: "n" },
      authorization,
      now: NOW,
    })
    const meta = JSON.parse(fs.readFileSync(withNote.paths.runJson, "utf8")) as {
      scope?: { note?: string; authorization?: { outcome: string; recordSha256: string; evaluatedAt: string } }
    }
    expect(meta.scope?.note).toBe("n")
    expect(meta.scope?.authorization).toMatchObject({
      outcome: "allowed",
      recordSha256: authorization.sha256,
      evaluatedAt: NOW.toISOString(),
    })
    const only = await runScan({ ...options(root, [plugin]), authorization, now: NOW })
    const meta2 = JSON.parse(fs.readFileSync(only.paths.runJson, "utf8")) as {
      scope?: { note?: string; authorization?: { outcome: string } }
    }
    expect(meta2.scope?.note).toBeUndefined()
    expect(meta2.scope?.authorization?.outcome).toBe("allowed")
  })

  it("scope: refuses an out-of-scope record before spawning", async () => {
    const root = tempDir()
    const plugin = fixture(root, manifest("scope-host", { targets: ["host"] }))
    const result = await runScan({
      ...options(root, [plugin]),
      target: { id: "h", kind: "host", host: "example.com" },
      authorization: loadScope(recordFile("other.com")),
      now: NOW,
    })
    expect(result.plugins[0]?.outcome).toBe("scope-refused")
    const events = readTrace(result.paths.tracePath)
    expect(events.some((entry) => entry.event === "scope-refused")).toBe(true)
    expect(events.some((entry) => entry.event === "exec")).toBe(false)
    expect(result.findings.some((finding) => finding.rule === "scope-refused")).toBe(true)
    const meta = JSON.parse(fs.readFileSync(result.paths.runJson, "utf8")) as { tools?: unknown[] }
    expect(meta.tools).toEqual([])
  })
})
