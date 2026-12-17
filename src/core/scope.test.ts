import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { Target } from "./plugin.ts"
import {
  AuthorizationRecordSchema,
  ScopeError,
  decide,
  loadScope,
  summarizeScope,
  type AuthorizationRecord,
} from "./scope.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-scope-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const NOW = new Date("2026-12-17T00:00:00Z")
const BASE = {
  schemaVersion: 1,
  owner: "ascent-partners",
  engagement: "2026-Q4",
  hosts: [{ host: "example.com" }],
  expiresAt: "2030-01-01T00:00:00Z",
}
function record(over: Record<string, unknown> = {}): AuthorizationRecord {
  return AuthorizationRecordSchema.parse({ ...BASE, ...over })
}
const url = (value: string): Target => ({ id: "t", kind: "url", url: value })
const host = (value: string): Target => ({ id: "t", kind: "host", host: value })

describe("record schema", () => {
  it("accepts a minimal record and the documented optionals", () => {
    expect(AuthorizationRecordSchema.safeParse(BASE).success).toBe(true)
    for (const extra of [
      { hosts: [{ host: "10.0.0.0/8" }] },
      { evidence: { ref: "letter.pdf" } },
      { evidence: { ref: "letter.pdf", sha256: "a".repeat(64) } },
      { window: { from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" }, expiresAt: undefined },
      { hosts: [{ host: "example.com", ports: [8443], pathPrefixes: ["/app"], methods: ["POST"] }] },
    ]) {
      expect(AuthorizationRecordSchema.safeParse({ ...BASE, ...extra }).success).toBe(true)
    }
  })

  it("rejects the documented invalid shapes", () => {
    const invalid = [
      { ...BASE, surprise: true },
      { ...BASE, schemaVersion: 2 },
      { ...BASE, hosts: [] },
      { ...BASE, hosts: [{ host: "example.com", ports: [] }] },
      { ...BASE, hosts: [{ host: "example.com", pathPrefixes: [] }] },
      { ...BASE, hosts: [{ host: "*" }] },
      { ...BASE, hosts: [{ host: "**" }] },
      { ...BASE, hosts: [{ host: "a.*.b" }] },
      { ...BASE, hosts: [{ host: "example.com:443" }] },
      { ...BASE, hosts: [{ host: "example.com", ports: [0] }] },
      { ...BASE, hosts: [{ host: "example.com", ports: [65536] }] },
      { ...BASE, hosts: [{ host: "example.com", pathPrefixes: ["app"] }] },
      { ...BASE, hosts: [{ host: "example.com", methods: ["post"] }] },
      { ...BASE, window: { from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" } },
      { ...BASE, expiresAt: undefined },
      { ...BASE, window: { from: "2026-12-31T00:00:00Z", to: "2026-12-01T00:00:00Z" } },
    ]
    for (const value of invalid) expect(AuthorizationRecordSchema.safeParse(value).success).toBe(false)
  })
})

describe("loader", () => {
  it("names the file on a missing, non-JSON or invalid record", () => {
    const dir = tempDir()
    expect(() => loadScope(path.join(dir, "missing.json"))).toThrow(ScopeError)
    const bad = path.join(dir, "bad.json")
    fs.writeFileSync(bad, "{not json")
    expect(() => loadScope(bad)).toThrow(/bad\.json.*not valid JSON/)
    const wrong = path.join(dir, "wrong.json")
    fs.writeFileSync(wrong, JSON.stringify({ schemaVersion: 1 }))
    expect(() => loadScope(wrong)).toThrow(ScopeError)
  })

  it("hashes the exact bytes and keeps the source path", () => {
    const dir = tempDir()
    const file = path.join(dir, "auth.json")
    const text = JSON.stringify(BASE)
    fs.writeFileSync(file, text)
    const loaded = loadScope(file)
    expect(loaded.source).toBe(file)
    expect(loaded.sha256).toBe(crypto.createHash("sha256").update(text).digest("hex"))
  })
})

describe("matching", () => {
  it("matches an exact host case-insensitively", () => {
    expect(decide(url("https://EXAMPLE.com/"), record(), NOW).allowed).toBe(true)
    expect(decide(url("https://other.com/"), record(), NOW).allowed).toBe(false)
  })

  it("strips IPv6 brackets on the target and the entry", () => {
    const r = record({ hosts: [{ host: "2001:db8::1" }] })
    expect(decide(host("[2001:db8::1]:443"), r, NOW).allowed).toBe(true)
    const bracketed = record({ hosts: [{ host: "[2001:db8::2]" }] })
    expect(decide(host("[2001:db8::2]:443"), bracketed, NOW).allowed).toBe(true)
  })

  it("wildcards at any depth by dot boundary, never the apex or a look-alike", () => {
    const r = record({ hosts: [{ host: "*.example.com" }] })
    expect(decide(url("https://a.example.com/"), r, NOW).allowed).toBe(true)
    expect(decide(url("https://a.b.example.com/"), r, NOW).allowed).toBe(true)
    expect(decide(url("https://example.com/"), r, NOW).allowed).toBe(false)
    expect(decide(url("https://evil-example.com/"), r, NOW).allowed).toBe(false)
  })

  it("matches IPs inside a CIDR entry and refuses a hostname against one", () => {
    const r = record({ hosts: [{ host: "10.0.0.0/8" }, { host: "2001:db8::/32" }] })
    expect(decide(host("10.1.2.3:443"), r, NOW).allowed).toBe(true)
    expect(decide(host("11.0.0.1:443"), r, NOW).allowed).toBe(false)
    expect(decide(host("[2001:db8::5]:443"), r, NOW).allowed).toBe(true)
    expect(decide(url("https://example.com/"), r, NOW).allowed).toBe(false)
  })

  it("rejects a wildcard entry carrying a port", () => {
    expect(
      AuthorizationRecordSchema.safeParse({ ...BASE, hosts: [{ host: "*.example.com:443" }] }).success,
    ).toBe(false)
  })

  it("refuses a CIDR target when the entry pins a port", () => {
    const decision = decide(host("10.0.0.0/8"), record({ hosts: [{ host: "10.0.0.0/8", ports: [443] }] }), NOW)
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toMatch(/port cannot be proven/)
  })

  it("matches a CIDR target only against the identical block, and needs an explicit anyPort", () => {
    const refused = decide(host("10.0.0.0/8"), record({ hosts: [{ host: "10.0.0.0/8" }] }), NOW)
    expect(refused.allowed).toBe(false)
    expect(refused.reason).toMatch(/port cannot be proven/)
    expect(
      decide(host("10.0.0.0/8"), record({ hosts: [{ host: "10.0.0.0/8", anyPort: true }] }), NOW).allowed,
    ).toBe(true)
    const otherBlock = decide(host("10.0.0.0/8"), record({ hosts: [{ host: "10.0.0.0/16" }] }), NOW)
    expect(otherBlock.allowed).toBe(false)
    expect(otherBlock.reason).toMatch(/CIDR containment is not evaluated/)
  })

  it("uses {80,443} by default and checks a known port", () => {
    expect(decide(url("https://example.com/"), record(), NOW).allowed).toBe(true)
    expect(decide(url("http://example.com/"), record(), NOW).allowed).toBe(true)
    expect(decide(url("http://example.com:8080/"), record(), NOW).allowed).toBe(false)
    expect(
      decide(url("http://example.com:8080/"), record({ hosts: [{ host: "example.com", ports: [8080] }] }), NOW)
        .allowed,
    ).toBe(true)
  })

  it("refuses a host target whose port cannot be proven", () => {
    const r = record({ hosts: [{ host: "example.com", ports: [8443] }] })
    const decision = decide(host("example.com"), r, NOW)
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toMatch(/port cannot be proven/)
    expect(decide(host("example.com:8443"), r, NOW).allowed).toBe(true)
    expect(decide(host("example.com:8080"), r, NOW).allowed).toBe(false)
  })

  it("matches paths on a segment boundary, normalises one trailing slash and defaults to /", () => {
    const r = record({ hosts: [{ host: "example.com", pathPrefixes: ["/app/"] }] })
    expect(decide(url("https://example.com/app"), r, NOW).allowed).toBe(true)
    expect(decide(url("https://example.com/app/x"), r, NOW).allowed).toBe(true)
    expect(decide(url("https://example.com/apple"), r, NOW).allowed).toBe(false)
    expect(decide(url("https://example.com/anything"), record(), NOW).allowed).toBe(true)
  })

  it("refuses a target path with an encoded separator", () => {
    const r = record({ hosts: [{ host: "example.com", pathPrefixes: ["/app"] }] })
    const decision = decide(url("https://example.com/app/..%2fadmin"), r, NOW)
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toMatch(/encoded separator/)
  })

  it("does not decode an encoded separator", () => {
    const r = record({ hosts: [{ host: "example.com", pathPrefixes: ["/app"] }] })
    expect(decide(url("https://example.com/app%2fx"), r, NOW).allowed).toBe(false)
  })

  it("does not change the decision on methods", () => {
    const r = record({ hosts: [{ host: "example.com", methods: ["POST"] }] })
    expect(decide(url("https://example.com/"), r, NOW).allowed).toBe(true)
  })
})

describe("time", () => {
  it("compares window bounds as instants, not strings", () => {
    expect(
      AuthorizationRecordSchema.safeParse({
        ...BASE,
        expiresAt: undefined,
        window: { from: "2026-12-17T03:00:00+08:00", to: "2026-12-17T00:00:00Z" },
      }).success,
    ).toBe(true)
    expect(
      AuthorizationRecordSchema.safeParse({
        ...BASE,
        expiresAt: undefined,
        window: { from: "2026-12-17T02:00:00Z", to: "2026-12-17T09:00:00+08:00" },
      }).success,
    ).toBe(false)
  })

  it("is inclusive at both ends of the window and expiresAt", () => {
    const at = "2026-12-17T00:00:00Z"
    const r = record({ expiresAt: at })
    expect(decide(url("https://example.com/"), r, new Date(Date.parse(at) - 1)).allowed).toBe(true)
    expect(decide(url("https://example.com/"), r, new Date(at)).allowed).toBe(true)
    expect(decide(url("https://example.com/"), r, new Date(Date.parse(at) + 1)).allowed).toBe(false)

    const w = record({ expiresAt: undefined, window: { from: at, to: "2026-12-18T00:00:00Z" } })
    expect(decide(url("https://example.com/"), w, new Date(Date.parse(at) - 1)).allowed).toBe(false)
    expect(decide(url("https://example.com/"), w, new Date(at)).allowed).toBe(true)
    expect(decide(url("https://example.com/"), w, new Date("2026-12-18T00:00:00Z")).allowed).toBe(true)
    expect(decide(url("https://example.com/"), w, new Date("2026-12-18T00:00:01Z")).allowed).toBe(false)
  })
})

describe("loopback and path targets", () => {
  it("always exempts loopback, even for an expired record", () => {
    const expired = record({ expiresAt: "2020-01-01T00:00:00Z" })
    expect(decide(url("http://127.0.0.1:3000/"), expired, NOW).allowed).toBe(true)
    expect(decide(url("http://localhost:3000/"), expired, NOW).allowed).toBe(true)
    expect(decide(host("127.0.0.0/8"), expired, NOW).allowed).toBe(true)
    expect(decide(host("::1/128"), expired, NOW).allowed).toBe(true)
  })

  it("reports no network scope for a path target", () => {
    const decision = decide({ id: "t", kind: "path", path: "/tmp/x" }, record(), NOW)
    expect(decision.allowed).toBe(true)
    expect(decision.reason).toMatch(/no network scope/)
  })
})

describe("summary", () => {
  it("records the decision and the union of entry fields", () => {
    const loaded = loadScope(
      (() => {
        const dir = tempDir()
        const file = path.join(dir, "auth.json")
        fs.writeFileSync(
          file,
          JSON.stringify({
            ...BASE,
            hosts: [{ host: "example.com", ports: [443], pathPrefixes: ["/app"], methods: ["GET"] }],
          }),
        )
        return file
      })(),
    )
    const summary = summarizeScope(loaded, url("https://example.com/app"), NOW)
    expect(summary).toMatchObject({
      outcome: "allowed",
      owner: "ascent-partners",
      engagement: "2026-Q4",
      hosts: ["example.com"],
      ports: [443],
      pathPrefixes: ["/app"],
      methods: ["GET"],
      schemaVersion: 1,
      evaluatedAt: NOW.toISOString(),
      recordSha256: loaded.sha256,
      ref: loaded.source,
    })
    expect(summarizeScope(loaded, url("https://example.com/other"), NOW)).toMatchObject({
      outcome: "refused",
    })
  })
})
