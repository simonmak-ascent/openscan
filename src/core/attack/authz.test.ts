import { describe, expect, it } from "vitest"

import {
  AuthzError,
  authzHeaderActions,
  bodyHash,
  compareAuthz,
  mergeAuthzHeaders,
  type AuthzPairRecord,
} from "./authz.ts"

describe("authz header helpers", () => {
  it("overrides case-insensitively, adds, removes and resolves references", () => {
    const baseline = { authorization: "Bearer high", Accept: "application/json" }
    const merged = mergeAuthzHeaders(
      baseline,
      { Authorization: "Bearer {env:TOKEN}", Cookie: "", "X-Anon": "1" },
      (template) => template.replace("{env:TOKEN}", "low"),
    )
    expect(merged).toEqual({
      Accept: "application/json",
      Authorization: "Bearer low",
      "X-Anon": "1",
    })
    expect(Object.keys(merged).filter((name) => name.toLowerCase() === "authorization")).toHaveLength(1)

    const removed = mergeAuthzHeaders(baseline, { authorization: "" }, () => "unused")
    expect(Object.keys(removed)).toEqual(["Accept"])
  })

  it("refuses a resolved control character naming the header only, never the value", () => {
    const secret = "SENTINEL\rVALUE"
    expect(() =>
      mergeAuthzHeaders({}, { "X-Token": "v" }, () => secret),
    ).toThrow(AuthzError)
    try {
      mergeAuthzHeaders({}, { "X-Token": "v" }, () => secret)
      expect.unreachable("expected AuthzError")
    } catch (error) {
      expect(error).toBeInstanceOf(AuthzError)
      expect((error as Error).message).toContain("X-Token")
      expect((error as Error).message).not.toContain("SENTINEL")
    }
    expect(() => mergeAuthzHeaders({}, { "X-Token": "v" }, () => "a\nb")).toThrow(/X-Token/)
    expect(() => mergeAuthzHeaders({}, { "X-Token": "v" }, () => "a\0b")).toThrow(/X-Token/)
  })

  it("lists sorted authz header names with set/remove actions and never a value", () => {
    const actions = authzHeaderActions({
      "X-Anon": "Bearer LITERAL-SECRET",
      Cookie: "",
      authorization: "Bearer {env:TOKEN}",
    })
    expect(actions).toEqual([
      { name: "authorization", action: "set" },
      { name: "Cookie", action: "remove" },
      { name: "X-Anon", action: "set" },
    ])
    expect(JSON.stringify(actions)).not.toContain("LITERAL-SECRET")
    expect(JSON.stringify(actions)).not.toContain("{env:TOKEN}")
  })
})

describe("authz comparison", () => {
  it("hashes a body to a stable lowercase 64-hex SHA-256", () => {
    const hash = bodyHash("hello")
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(bodyHash("hello")).toBe(hash)
    expect(bodyHash("hello!")).not.toBe(hash)
  })

  it("follows the bypass truth table", () => {
    const base = { status: 200, bodyLength: 100, bodyHash: bodyHash("x".repeat(100)) }
    expect(compareAuthz(base, { ...base }, 0)).toEqual({ bypass: true, basis: "hash" })
    expect(compareAuthz(base, { ...base, status: 403, bodyHash: bodyHash("no") }, 0)).toEqual({ bypass: false })
    expect(compareAuthz(base, { ...base, bodyHash: bodyHash("y".repeat(100)) }, 0)).toEqual({ bypass: false })
    expect(compareAuthz(base, { ...base, bodyLength: 105, bodyHash: bodyHash("y".repeat(105)) }, 10)).toEqual({
      bypass: true,
      basis: "length",
    })
    expect(compareAuthz(base, { ...base, bodyLength: 130, bodyHash: bodyHash("y".repeat(130)) }, 10)).toEqual({
      bypass: false,
    })
    const empty = { status: 204, bodyLength: 0, bodyHash: bodyHash("") }
    expect(compareAuthz(empty, { ...empty }, 0)).toEqual({ bypass: true, basis: "hash" })
  })
})

describe("authz record safety", () => {
  it("carries header names/actions only and never a header value, body or response header", () => {
    const record: AuthzPairRecord = {
      index: 0,
      picks: [{ name: "id", payloadIndex: 0 }],
      templates: { id: "{env:PROBE}" },
      headerActions: authzHeaderActions({ "X-Anon": "Bearer LITERAL-SECRET", Cookie: "" }),
      baseline: { status: 200, bodyLength: 5, bodyHash: bodyHash("hello"), durationMs: 1, hit: true, matched: ["status"] },
      unprivileged: { status: 200, bodyLength: 5, bodyHash: bodyHash("hello"), durationMs: 1 },
      bypass: true,
      basis: "hash",
    }
    const text = JSON.stringify(record)
    expect(text).not.toContain("LITERAL-SECRET")
    expect(text).not.toContain("hello")
    expect(record.headerActions).toEqual([
      { name: "Cookie", action: "remove" },
      { name: "X-Anon", action: "set" },
    ])
  })
})
