import { describe, expect, it } from "vitest"

import {
  AttackPlanError,
  MAX_ATTACK_REQUESTS,
  assertSameOriginAndPath,
  attackOccurrences,
  buildRequest,
  countAttackRequests,
  planAttack,
} from "./plan.ts"
import { parseAttackSpec, type AttackSpec } from "./spec.ts"

function spec(overrides: Record<string, unknown> = {}): AttackSpec {
  return parseAttackSpec({
    schemaVersion: 1,
    name: "probe",
    request: {
      method: "POST",
      url: "http://127.0.0.1:8080/login?q=§a§",
      headers: { "X-P": "§b§" },
      body: "p=§a§",
    },
    payloads: { a: ["1", "2"], b: ["x", "y", "z"] },
    mode: "cluster-bomb",
    ...overrides,
  })
}

describe("attack occurrence extraction", () => {
  it("extracts markers in document order: query, header values, then body", () => {
    expect(attackOccurrences(spec())).toEqual([
      { name: "a", where: "query" },
      { name: "b", where: "header", header: "X-P" },
      { name: "a", where: "body" },
    ])
  })
})

describe("attack modes", () => {
  it("sniper varies one occurrence at a time with the other occurrences blank", () => {
    const plans = planAttack(spec({ mode: "sniper" }))
    expect(plans).toHaveLength(7)
    expect(plans.map((plan) => plan.occurrencePicks)).toEqual([
      [0, null, null],
      [1, null, null],
      [null, 0, null],
      [null, 1, null],
      [null, 2, null],
      [null, null, 0],
      [null, null, 1],
    ])
    expect(plans[3]?.occurrenceTemplates).toEqual([null, "y", null])
    expect(plans[3]?.named).toEqual([{ name: "b", payloadIndex: 1 }])
    expect(plans.map((plan) => plan.index)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it("battering-ram writes one payload into every occurrence and requires one marker name", () => {
    expect(() => planAttack(spec({ mode: "battering-ram" }))).toThrow(AttackPlanError)
    const one = spec({
      mode: "battering-ram",
      request: { method: "GET", url: "http://127.0.0.1:8080/?a=§a§&b=§a§" },
      payloads: { a: ["1", "2"] },
    })
    const plans = planAttack(one)
    expect(plans.map((plan) => plan.occurrencePicks)).toEqual([
      [0, 0],
      [1, 1],
    ])
    expect(plans.map((plan) => plan.occurrenceTemplates)).toEqual([
      ["1", "1"],
      ["2", "2"],
    ])
  })

  it("pitchfork walks distinct marker names in lockstep to the shortest set", () => {
    const plans = planAttack(spec({ mode: "pitchfork" }))
    expect(plans).toHaveLength(2)
    expect(plans.map((plan) => plan.occurrencePicks)).toEqual([
      [0, 0, 0],
      [1, 1, 1],
    ])
    expect(plans[1]?.named).toEqual([
      { name: "a", payloadIndex: 1 },
      { name: "b", payloadIndex: 1 },
    ])
  })

  it("cluster-bomb is the Cartesian product over distinct marker names", () => {
    const plans = planAttack(spec())
    expect(plans).toHaveLength(6)
    expect(plans.map((plan) => plan.occurrencePicks)).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [0, 2, 0],
      [1, 0, 1],
      [1, 1, 1],
      [1, 2, 1],
    ])
  })

  it("counts without building and refuses more than the cap before execution", () => {
    expect(countAttackRequests(spec())).toBe(6)
    expect(countAttackRequests(spec({ mode: "sniper" }))).toBe(7)
    expect(countAttackRequests(spec({ mode: "pitchfork" }))).toBe(2)
    const huge = spec({
      request: { method: "GET", url: "http://127.0.0.1:8080/?a=§a§&b=§b§" },
      payloads: {
        a: Array.from({ length: 101 }, (_, i) => `a${i}`),
        b: Array.from({ length: 101 }, (_, i) => `b${i}`),
      },
    })
    expect(countAttackRequests(huge)).toBeGreaterThan(MAX_ATTACK_REQUESTS)
    expect(() => planAttack(huge)).toThrow(/exceeds 10000 requests/)
  })
})

describe("attack request building", () => {
  it("substitutes in one pass: a payload that looks like a marker or a reference is not rescanned", () => {
    const parsed = spec({
      mode: "pitchfork",
      request: { method: "GET", url: "http://127.0.0.1:8080/?a=§a§&b=§b§" },
      payloads: { a: ["§b§", "{env:X}"], b: ["z", "y"] },
    })
    const occurrences = attackOccurrences(parsed)
    const first = buildRequest(parsed, occurrences, ["§b§", "z"])
    expect(first.url).toBe("http://127.0.0.1:8080/?a=§b§&b=z")
    const second = buildRequest(parsed, occurrences, ["{env:X}", "y"])
    expect(second.url).toBe("http://127.0.0.1:8080/?a={env:X}&b=y")
  })

  it("keeps the origin and path when a payload tries to look like an authority or a path", () => {
    const parsed = spec({
      mode: "sniper",
      request: { method: "GET", url: "http://127.0.0.1:8080/login?q=§a§" },
      payloads: { a: ["@evil.example/", "//evil.example"] },
    })
    for (const value of ["@evil.example/", "//evil.example"]) {
      const built = buildRequest(parsed, attackOccurrences(parsed), [value])
      const url = new URL(built.url)
      expect(url.origin).toBe("http://127.0.0.1:8080")
      expect(url.pathname).toBe("/login")
    }
  })

  it("refuses a built URL off the template origin or path, with credentials or a fragment", () => {
    const template = "http://127.0.0.1:8080/login?q=§a§"
    expect(assertSameOriginAndPath("http://127.0.0.1:8080/login?q=1", template).origin).toBe(
      "http://127.0.0.1:8080",
    )
    expect(() => assertSameOriginAndPath("http://evil.example/login?q=1", template)).toThrow(AttackPlanError)
    expect(() => assertSameOriginAndPath("http://127.0.0.1:8080/admin?q=1", template)).toThrow(AttackPlanError)
    expect(() => assertSameOriginAndPath("http://u:p@127.0.0.1:8080/login?q=1", template)).toThrow(AttackPlanError)
    expect(() => assertSameOriginAndPath("http://127.0.0.1:8080/login?q=1#x", template)).toThrow(AttackPlanError)
  })

  it("refuses a resolved value carrying a control character in the URL or a header", () => {
    const parsed = spec({
      request: { method: "POST", url: "http://127.0.0.1:8080/?q=§a§", headers: { "X-P": "v=§a§" } },
      payloads: { a: ["ok"] },
      mode: "sniper",
    })
    const occurrences = attackOccurrences(parsed)
    expect(() => buildRequest(parsed, occurrences, ["a\nb", "ok"])).toThrow(/control character/)
    const headerOnly = spec({
      request: { method: "GET", url: "http://127.0.0.1:8080/?q=1", headers: { "X-P": "v=§a§" } },
      payloads: { a: ["ok"] },
      mode: "sniper",
    })
    expect(() => buildRequest(headerOnly, attackOccurrences(headerOnly), ["a\rb"])).toThrow(
      /control character/,
    )
  })

  it("fills headers and the body from their own occurrences", () => {
    const parsed = spec()
    const occurrences = attackOccurrences(parsed)
    const built = buildRequest(parsed, occurrences, ["1", "y", "2"])
    expect(built.method).toBe("POST")
    expect(built.url).toBe("http://127.0.0.1:8080/login?q=1")
    expect(built.headers).toEqual({ "X-P": "y" })
    expect(built.body).toBe("p=2")
  })
})
