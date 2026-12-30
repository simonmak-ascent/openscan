import { describe, expect, it } from "vitest"

import {
  MAX_RESPONSE_BYTES,
  REGEX_SLICE_BYTES,
  evaluateHit,
  evaluatePredicates,
  executeAttack,
  type ResponseView,
} from "./execute.ts"
import { attackOccurrences, planAttack } from "./plan.ts"
import { parseAttackSpec, type AttackSpec } from "./spec.ts"

function view(overrides: Partial<ResponseView> = {}): ResponseView {
  return { status: 200, bodyLength: 5, body: "hello", headersText: "content-type: text/plain", ...overrides }
}

function spec(overrides: Record<string, unknown> = {}): AttackSpec {
  return parseAttackSpec({
    schemaVersion: 1,
    name: "probe",
    request: { method: "GET", url: "http://127.0.0.1:8080/?q=§a§" },
    payloads: { a: ["1", "2", "3"] },
    mode: "pitchfork",
    ...overrides,
  })
}

const ok = async (): Promise<Response> => new Response("hello", { status: 200 })

describe("match and filter evaluation", () => {
  it("evaluates each predicate field", () => {
    const outcomes = evaluatePredicates(
      { status: [200, 201], minLength: 3, maxLength: 10, bodyIncludes: ["ell"], bodyRegex: "^hel", headerRegex: "text/plain" },
      view(),
    )
    expect(outcomes).toEqual([
      { label: "status", ok: true },
      { label: "minLength", ok: true },
      { label: "maxLength", ok: true },
      { label: "bodyIncludes", ok: true },
      { label: "bodyRegex", ok: true },
      { label: "headerRegex", ok: true },
    ])
    expect(evaluatePredicates({ status: [404] }, view())[0]).toEqual({ label: "status", ok: false })
    expect(evaluatePredicates({ bodyIncludes: ["hello", "missing"] }, view())[0]?.ok).toBe(false)
  })

  it("applies match-AND, filter-OR and treats an absent match as true", () => {
    const v = view()
    expect(evaluateHit({ match: { status: [200], bodyIncludes: ["hello"] } }, v).hit).toBe(true)
    expect(evaluateHit({ match: { status: [200], bodyIncludes: ["nope"] } }, v).hit).toBe(false)
    expect(evaluateHit({ match: { status: [200] }, filter: { bodyIncludes: ["hello"] } }, v).hit).toBe(false)
    expect(evaluateHit({ filter: { status: [404], bodyIncludes: ["hello"] } }, v).hit).toBe(false)
    expect(evaluateHit({ filter: { status: [404] } }, v).hit).toBe(true)
    expect(evaluateHit({}, v)).toEqual({ hit: true, matched: [], filtered: [] })
    expect(evaluateHit({ match: { status: [200] } }, v).matched).toEqual(["status"])
    expect(evaluateHit({ match: { status: [200] }, filter: { bodyIncludes: ["hello"] } }, v).filtered).toEqual([
      "bodyIncludes",
    ])
  })

  it("matches bodyRegex only against the first 64 KiB of the body", () => {
    const body = `${"x".repeat(REGEX_SLICE_BYTES)}NEEDLE`
    const outcomes = evaluatePredicates({ bodyRegex: "NEEDLE" }, view({ body, bodyLength: body.length }))
    expect(outcomes).toEqual([{ label: "bodyRegex", ok: false }])
    const inSlice = evaluatePredicates({ bodyRegex: "NEEDLE" }, view({ body: `NEEDLE${"x".repeat(10)}` }))
    expect(inSlice[0]?.ok).toBe(true)
  })
})

describe("bounded attack execution", () => {
  it("spaces request starts by 1000 / ratePerSecond with a fake clock", async () => {
    const parsed = spec({ rate: { concurrency: 1, ratePerSecond: 10, timeoutMs: 1000 } })
    let clock = 0
    const starts: number[] = []
    const results = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: (value) => value,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      fetchImpl: async () => {
        starts.push(clock)
        return ok()
      },
    })
    expect(results.total).toBe(3)
    expect(starts).toEqual([0, 100, 200])
  })

  it("never exceeds the configured concurrency", async () => {
    const parsed = spec({ rate: { concurrency: 2, timeoutMs: 1000 } })
    let active = 0
    let maxActive = 0
    await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: (value) => value,
      fetchImpl: async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active -= 1
        return ok()
      },
    })
    expect(maxActive).toBe(2)
  })

  it("records timeouts and refuses to fetch after an abort", async () => {
    const parsed = spec()
    const timeout = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed).slice(0, 1),
      resolve: (value) => value,
      fetchImpl: async () => {
        throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
      },
    })
    expect(timeout.requests[0]?.error).toBe("timed out (TimeoutError)")
    expect(timeout.errors).toBe(1)

    const controller = new AbortController()
    controller.abort()
    let calls = 0
    const aborted = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: (value) => value,
      signal: controller.signal,
      fetchImpl: async () => {
        calls += 1
        return ok()
      },
    })
    expect(calls).toBe(0)
    expect(aborted.requests.every((record) => record.error?.includes("aborted"))).toBe(true)
  })

  it("ends a paced wait promptly when the signal aborts", async () => {
    const parsed = spec({
      payloads: { a: ["1", "2", "3"] },
      mode: "pitchfork",
      rate: { concurrency: 1, ratePerSecond: 0.1, timeoutMs: 1000 },
    })
    const controller = new AbortController()
    let calls = 0
    const started = Date.now()
    const timer = setTimeout(() => controller.abort(), 20)
    const results = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: (value) => value,
      signal: controller.signal,
      fetchImpl: async () => {
        calls += 1
        return ok()
      },
    })
    clearTimeout(timer)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(calls).toBe(1)
    expect(results.requests.filter((record) => record.error?.includes("aborted"))).toHaveLength(2)
  })

  it("does not follow redirects and caps the response body at 1 MiB", async () => {
    const parsed = spec()
    const plans = planAttack(parsed).slice(0, 1)
    let seenRedirect: string | undefined
    const redirected = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans,
      resolve: (value) => value,
      fetchImpl: async (_url, init) => {
        seenRedirect = init.redirect
        return new Response(null, { status: 302, headers: { location: "http://evil.example/" } })
      },
    })
    expect(seenRedirect).toBe("manual")
    expect(redirected.requests[0]?.status).toBe(302)

    const huge = "a".repeat(MAX_RESPONSE_BYTES + 100)
    const capped = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans,
      resolve: (value) => value,
      fetchImpl: async () => new Response(huge, { status: 200 }),
    })
    expect(capped.requests[0]?.bodyLength).toBe(MAX_RESPONSE_BYTES)
  })

  it("keeps resolved payload values and bodies out of the results record", async () => {
    const secret = "SENTINEL-VALUE"
    const parsed = spec({
      request: { method: "POST", url: "http://127.0.0.1:8080/?q=§a§", body: "p=§a§" },
      payloads: { a: ["{env:PROBE}"] },
    })
    const results = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: () => secret,
      fetchImpl: async () =>
        new Response(`echo ${secret}`, { status: 200, headers: { "x-echo": secret } }),
    })
    const text = JSON.stringify(results)
    expect(text).not.toContain(secret)
    expect(results.requests[0]?.templates).toEqual({ a: "{env:PROBE}" })
    expect(results.requests[0]?.picks).toEqual([{ name: "a", payloadIndex: 0 }])
  })

  it("records a failing request without leaking a value in the error string", async () => {
    const secret = "SENTINEL-VALUE"
    const parsed = spec({ payloads: { a: ["{env:PROBE}"] } })
    const results = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed).slice(0, 1),
      resolve: () => secret,
      fetchImpl: async () => {
        throw new TypeError(`fetch failed for ${secret}`)
      },
    })
    expect(results.requests[0]?.error).toBe("request failed (TypeError)")
    expect(JSON.stringify(results)).not.toContain(secret)
  })

  it("records a fixed fragment error that never echoes a payload-derived fragment", async () => {
    const parsed = spec({ payloads: { a: ["{env:FRAG}"] } })
    const results = await executeAttack({
      spec: parsed,
      occurrences: attackOccurrences(parsed),
      plans: planAttack(parsed),
      resolve: () => "x#TAIL-FRAGMENT-SECRET",
      fetchImpl: async () => {
        throw new Error("unfetched")
      },
    })
    expect(results.requests[0]?.error).toBe("attack URL must not carry a fragment")
    expect(JSON.stringify(results)).not.toContain("TAIL-FRAGMENT-SECRET")
  })
})
