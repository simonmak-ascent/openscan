import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  AttackSpecError,
  MAX_ATTACK_SPEC_BYTES,
  AttackModeSchema,
  hasMalformedMarker,
  loadAttackSpec,
  markersIn,
  parseAttackSpec,
  queryOf,
} from "./spec.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempFile(name: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-attack-spec-"))
  scratch.push(dir)
  const file = path.join(dir, name)
  fs.writeFileSync(file, content)
  return file
}

function base(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    name: "login probe",
    request: { method: "POST", url: "http://127.0.0.1:8080/login?u=§user§", headers: { "X-Test": "1" }, body: "password=§pass§" },
    payloads: { user: ["alice", "bob"], pass: ["x"] },
    mode: "cluster-bomb",
  }
}

function bad(patch: (spec: Record<string, unknown>) => void): () => unknown {
  return () => {
    const spec = base()
    patch(spec)
    return parseAttackSpec(spec)
  }
}

describe("attack spec schema", () => {
  it("parses a minimal spec and one of each mode, filling defaults", () => {
    for (const mode of AttackModeSchema.options) {
      const parsed = parseAttackSpec({ ...base(), mode })
      expect(parsed.mode).toBe(mode)
    }
    const parsed = parseAttackSpec(base())
    expect(parsed.severity).toBe("medium")
    expect(parsed.rate).toEqual({ concurrency: 1, timeoutMs: 10000 })
    expect(parsed.payloads.user).toEqual(["alice", "bob"])
  })

  it("parses every matcher/filter field", () => {
    const parsed = parseAttackSpec({
      ...base(),
      match: {
        status: [200, 302],
        minLength: 10,
        maxLength: 100,
        bodyIncludes: ["token"],
        bodyRegex: "id=\\d+",
        headerRegex: "^Set-Cookie:",
      },
      filter: { status: [404], bodyIncludes: ["not found"] },
      rate: { concurrency: 4, ratePerSecond: 5, timeoutMs: 2000 },
    })
    expect(parsed.match?.status).toEqual([200, 302])
    expect(parsed.filter?.bodyIncludes).toEqual(["not found"])
    expect(parsed.rate).toEqual({ concurrency: 4, ratePerSecond: 5, timeoutMs: 2000 })
  })

  it("rejects schema, structure and method errors", () => {
    expect(bad((s) => (s.schemaVersion = 2))).toThrow(AttackSpecError)
    expect(bad((s) => (s.extra = true))).toThrow(AttackSpecError)
    expect(bad((s) => ((s.request as Record<string, unknown>).extra = 1))).toThrow(AttackSpecError)
    expect(bad((s) => (s.mode = "turbo"))).toThrow(AttackSpecError)
    expect(bad((s) => (s.name = ""))).toThrow(AttackSpecError)
    for (const method of ["CONNECT", "TRACE", "TRACK", "get"]) {
      expect(bad((s) => ((s.request as Record<string, unknown>).method = method))).toThrow(AttackSpecError)
    }
  })

  it("rejects a bad URL, credentials in it, a fragment and a marker outside the query", () => {
    const url = (value: string) => bad((s) => ((s.request as Record<string, unknown>).url = value))
    expect(url("ftp://127.0.0.1/x")).toThrow(AttackSpecError)
    expect(url("http://user:pw@127.0.0.1/x")).toThrow(AttackSpecError)
    expect(url("http://127.0.0.1/x#frag")).toThrow(AttackSpecError)
    expect(url("http://127.0.0.1/§user§")).toThrow(AttackSpecError)
    expect(url("http://§user§.example/x")).toThrow(AttackSpecError)
    expect(url("not a url")).toThrow(AttackSpecError)
  })

  it("rejects reserved headers, control characters in headers and a body on GET/HEAD", () => {
    const headers = (value: Record<string, string>) =>
      bad((s) => ((s.request as Record<string, unknown>).headers = value))
    for (const name of ["Host", "Content-Length", "Transfer-Encoding", "Connection", "Expect", "Upgrade", "TE", "te"]) {
      expect(headers({ [name]: "x" })).toThrow(AttackSpecError)
    }
    expect(headers({ "X-Test": "a\nb" })).toThrow(AttackSpecError)
    expect(headers({ "X-Test": "a\rb" })).toThrow(AttackSpecError)
    expect(headers({ "X-Test": "a\0b" })).toThrow(AttackSpecError)
    expect(headers({ "X-Te§user§st": "v" })).toThrow(AttackSpecError)
    expect(bad((s) => ((s.request as Record<string, unknown>).method = "GET"))).toThrow(AttackSpecError)
    expect(bad((s) => ((s.request as Record<string, unknown>).method = "HEAD"))).toThrow(AttackSpecError)
  })

  it("rejects marker/payload mismatches and bad payload entries", () => {
    expect(bad((s) => (s.payloads = { user: ["a"], other: ["b"] }))).toThrow(/unused/)
    expect(bad((s) => (s.payloads = { user: [] , pass: ["x"] } as Record<string, string[]>))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: Array.from({ length: 1001 }, () => "a"), pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: ["x".repeat(4097)], pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: ["{env:}"], pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: ["a\nb"], pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: ["a\rb"], pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.payloads = { user: ["a\0b"], pass: ["x"] }))).toThrow(AttackSpecError)
    expect(bad((s) => ((s.request as Record<string, unknown>).body = "password=§other§"))).toThrow(/no payload set/)
  })

  it("rejects a spec with no marker at all", () => {
    expect(
      bad((s) => {
        ;(s.request as Record<string, unknown>).url = "http://127.0.0.1:8080/login"
        delete (s.request as Record<string, unknown>).body
        s.payloads = {}
      }),
    ).toThrow(/at least one/)
  })

  it("rejects an invalid regex, an empty matcher and an over-cap or malformed spec file", () => {
    expect(bad((s) => (s.match = { bodyRegex: "(" }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.filter = { headerRegex: "[" }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.match = {}))).toThrow(AttackSpecError)
    expect(bad((s) => (s.match = { status: [99] }))).toThrow(AttackSpecError)
    expect(bad((s) => (s.match = { minLength: -1 }))).toThrow(AttackSpecError)

    const missing = path.join(os.tmpdir(), "openscan-no-such-spec.json")
    expect(() => loadAttackSpec(missing)).toThrow(AttackSpecError)

    const invalid = tempFile("bad.json", "{not json")
    expect(() => loadAttackSpec(invalid)).toThrow(/not valid JSON/)
    expect(() => loadAttackSpec(invalid)).toThrow(new RegExp(path.basename(invalid)))

    const unknown = tempFile("unknown.json", JSON.stringify({ ...base(), extra: 1 }))
    expect(() => loadAttackSpec(unknown)).toThrow(AttackSpecError)

    const oversized = tempFile("big.json", "x".repeat(MAX_ATTACK_SPEC_BYTES + 1))
    expect(() => loadAttackSpec(oversized)).toThrow(/larger than/)

    const good = tempFile("good.json", JSON.stringify(base()))
    expect(loadAttackSpec(good).name).toBe("login probe")
  })
})

describe("marker helpers", () => {
  it("extracts markers in order, splits the query and detects malformed markers", () => {
    expect(markersIn("a=§one§&b=§two§&c=§one§")).toEqual(["one", "two", "one"])
    expect(queryOf("http://h/x?q=1")).toBe("q=1")
    expect(queryOf("http://h/x")).toBe("")
    expect(hasMalformedMarker("ok §name§")).toBe(false)
    expect(hasMalformedMarker("bad §name")).toBe(true)
    expect(hasMalformedMarker("bad §1name§")).toBe(true)
  })
})

describe("attack spec authz block", () => {
  function withAuthz(authz: unknown): Record<string, unknown> {
    return { ...base(), authz }
  }

  it("accepts a valid authz block and leaves an authz-free spec unchanged", () => {
    const parsed = parseAttackSpec(
      withAuthz({ headers: { Authorization: "Bearer {env:TOKEN}", Cookie: "" }, lengthTolerancePercent: 5 }),
    )
    expect(parsed.authz).toEqual({ headers: { Authorization: "Bearer {env:TOKEN}", Cookie: "" }, lengthTolerancePercent: 5 })
    expect(parseAttackSpec(base()).authz).toBeUndefined()
    expect(parseAttackSpec(withAuthz({ headers: { "X-Anon": "1" } })).authz).toEqual({ headers: { "X-Anon": "1" } })
  })

  it("rejects malformed authz blocks", () => {
    expect(() => parseAttackSpec(withAuthz({ headers: {} }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { Host: "x" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "a\nb" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "a\rb" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "a\0b" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "§user§" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "{env:}" } }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "1" }, lengthTolerancePercent: -1 }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "1" }, lengthTolerancePercent: 101 }))).toThrow(AttackSpecError)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "1", "x-a": "2" } }))).toThrow(/duplicate/)
    expect(() => parseAttackSpec(withAuthz({ headers: { "X-A": "1" }, extra: true }))).toThrow(AttackSpecError)
    const many = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`X-${i}`, "1"]))
    expect(() => parseAttackSpec(withAuthz({ headers: many }))).toThrow(AttackSpecError)
  })
})
