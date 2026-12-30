import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { executeAuthzAttack } from "./execute-authz.ts"
import { MAX_RESPONSE_BYTES } from "./execute.ts"
import { attackOccurrences, planAttack } from "./plan.ts"
import { parseAttackSpec, type AttackAuthz, type AttackSpec } from "./spec.ts"

const servers: http.Server[] = []
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
})

interface Seen {
  url: string
  headers: http.IncomingHttpHeaders
}

interface Reply {
  status: number
  body: string
}

async function bind(reply: (req: http.IncomingMessage) => Reply): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers })
    const out = reply(req)
    res.writeHead(out.status, { "content-type": "text/plain" })
    res.end(out.body)
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, seen }
}

function makeSpec(url: string, overrides: Record<string, unknown> = {}): AttackSpec {
  return parseAttackSpec({
    schemaVersion: 1,
    name: "authz probe",
    severity: "high",
    request: {
      method: "GET",
      url: `${url}/probe?id=§id§`,
      headers: {
        Authorization: "Bearer HIGH",
        "X-Role": "admin",
        "X-Template-Literal": "TEMPLATE-LITERAL-SECRET",
        Cookie: "session=high",
      },
    },
    payloads: { id: ["1", "2"] },
    mode: "pitchfork",
    match: { status: [200] },
    authz: { headers: { "x-role": "anon", Cookie: "", Authorization: "Bearer {env:AUTHZ_SENTINEL}", "X-Literal": "AUTHZ-LITERAL-SECRET" } },
    ...overrides,
  })
}

function run(spec: AttackSpec, extra: Partial<Parameters<typeof executeAuthzAttack>[0]> = {}) {
  const authz = spec.authz as AttackAuthz
  return executeAuthzAttack({
    spec,
    authz,
    occurrences: attackOccurrences(spec),
    plans: planAttack(spec),
    resolve: (template) => template.replace("{env:AUTHZ_SENTINEL}", "AUTHZ-RESOLVED-SECRET"),
    ...extra,
  })
}

describe("authz execution", () => {
  it("sends the baseline then the unprivileged replay with merged headers only on a hit", async () => {
    const server = await bind((req) => ({
      status: 200,
      body: req.headers["x-role"] === "admin" ? "SENTINEL-BODY-TEXT" : "SENTINEL-BODY-TEXT",
    }))
    const results = await run(makeSpec(server.url), { resolve: (t) => t.replace("{env:AUTHZ_SENTINEL}", "AUTHZ-RESOLVED-SECRET") })
    expect(server.seen).toHaveLength(4)
    expect(server.seen[0]?.headers["x-role"]).toBe("admin")
    expect(server.seen[0]?.headers["cookie"]).toBe("session=high")
    expect(server.seen[1]?.headers["x-role"]).toBe("anon")
    expect(server.seen[1]?.headers["authorization"]).toBe("Bearer AUTHZ-RESOLVED-SECRET")
    expect(server.seen[1]?.headers["cookie"]).toBeUndefined()
    expect(results.total).toBe(2)
    expect(results.bypasses).toBe(2)
    expect(results.requests[0]?.bypass).toBe(true)
    expect(results.requests[0]?.basis).toBe("hash")
    expect(results.requests[0]?.baseline.hit).toBe(true)
    expect(results.requests[0]?.unprivileged?.status).toBe(200)
    expect(results.requests[0]?.headerActions).toEqual([
      { name: "Authorization", action: "set" },
      { name: "Cookie", action: "remove" },
      { name: "X-Literal", action: "set" },
      { name: "x-role", action: "set" },
    ])
    const text = JSON.stringify(results)
    for (const sentinel of [
      "SENTINEL-BODY-TEXT",
      "TEMPLATE-LITERAL-SECRET",
      "AUTHZ-RESOLVED-SECRET",
      "AUTHZ-LITERAL-SECRET",
      "Bearer {env:AUTHZ_SENTINEL}",
      "session=high",
      "Bearer HIGH",
    ]) {
      expect(text).not.toContain(sentinel)
    }
  })

  it("sends only the baseline when it is not a hit, and records no bypass for a denied replay", async () => {
    const denied = await bind(() => ({ status: 403, body: "denied" }))
    const miss = await run(makeSpec(denied.url))
    expect(denied.seen).toHaveLength(2)
    expect(miss.requests.every((record) => record.baseline.hit === false)).toBe(true)
    expect(miss.requests.every((record) => record.unprivileged === null)).toBe(true)
    expect(miss.bypasses).toBe(0)

    const server = await bind((req) =>
      req.headers["x-role"] === "admin"
        ? { status: 200, body: "privileged body" }
        : { status: 403, body: "nope" },
    )
    const results = await run(makeSpec(server.url))
    expect(server.seen).toHaveLength(4)
    expect(results.bypasses).toBe(0)
    expect(results.requests[0]?.unprivileged?.status).toBe(403)
    expect(results.requests[0]?.bypass).toBe(false)
  })

  it("counts a length-tolerant body as basis length and a differing status never as a bypass", async () => {
    const server = await bind((req) => ({
      status: 200,
      body: req.headers["x-role"] === "admin" ? "a".repeat(100) : "b".repeat(105),
    }))
    const strict = await run(makeSpec(server.url, { payloads: { id: ["1"] } }))
    expect(strict.bypasses).toBe(0)
    const tolerant = await run(
      makeSpec(server.url, { payloads: { id: ["1"] }, authz: { headers: { "x-role": "anon" }, lengthTolerancePercent: 10 } }),
    )
    expect(tolerant.bypasses).toBe(1)
    expect(tolerant.requests[0]?.basis).toBe("length")
  })

  it("records a per-side error without leaking a value", async () => {
    const server = await bind(() => ({ status: 200, body: "ok" }))
    let call = 0
    const results = await run(makeSpec(server.url, { payloads: { id: ["1"] } }), {
      fetchImpl: async (url, init) => {
        call += 1
        if (call === 2) throw new TypeError("second failed AUTHZ-RESOLVED-SECRET")
        return fetch(url, init)
      },
    })
    expect(results.errors).toBe(1)
    expect(results.requests[0]?.unprivileged?.error).toBe("request failed (TypeError)")
    expect(JSON.stringify(results)).not.toContain("AUTHZ-RESOLVED-SECRET")
  })

  it("paces both sends and bounds concurrency", async () => {
    const server = await bind(() => ({ status: 200, body: "same" }))
    const spec = makeSpec(server.url, {
      payloads: { id: ["1", "2"] },
      authz: { headers: { "x-role": "anon" } },
      rate: { concurrency: 1, ratePerSecond: 10, timeoutMs: 1000 },
    })
    let clock = 0
    const starts: number[] = []
    const results = await executeAuthzAttack({
      spec,
      authz: spec.authz as AttackAuthz,
      occurrences: attackOccurrences(spec),
      plans: planAttack(spec),
      resolve: (v) => v,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      fetchImpl: async (url, init) => {
        starts.push(clock)
        return fetch(url, init)
      },
    })
    expect(results.bypasses).toBe(2)
    expect(starts).toEqual([0, 100, 200, 300])

    const concurrent = makeSpec(server.url, {
      payloads: { id: ["1", "2", "3"] },
      authz: { headers: { "x-role": "anon" } },
      rate: { concurrency: 2, timeoutMs: 1000 },
    })
    let active = 0
    let maxActive = 0
    await executeAuthzAttack({
      spec: concurrent,
      authz: concurrent.authz as AttackAuthz,
      occurrences: attackOccurrences(concurrent),
      plans: planAttack(concurrent),
      resolve: (v) => v,
      fetchImpl: async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active -= 1
        return new Response("same", { status: 200 })
      },
    })
    expect(maxActive).toBe(2)
  })

  it("does not follow redirects, caps the body and refuses an authz value with a control character", async () => {
    const spec = makeSpec("http://127.0.0.1:8080", { payloads: { id: ["1"] }, authz: { headers: { "x-role": "anon" } } })
    let seenRedirect: string | undefined
    const redirected = await executeAuthzAttack({
      spec,
      authz: spec.authz as AttackAuthz,
      occurrences: attackOccurrences(spec),
      plans: planAttack(spec),
      resolve: (v) => v,
      fetchImpl: async (_url, init) => {
        seenRedirect = String(init.redirect)
        return new Response(null, { status: 302, headers: { location: "http://elsewhere.example/" } })
      },
    })
    expect(seenRedirect).toBe("manual")
    expect(redirected.requests[0]?.baseline.status).toBe(302)

    const huge = await executeAuthzAttack({
      spec,
      authz: spec.authz as AttackAuthz,
      occurrences: attackOccurrences(spec),
      plans: planAttack(spec),
      resolve: (v) => v,
      fetchImpl: async () => new Response("a".repeat(MAX_RESPONSE_BYTES + 100), { status: 200 }),
    })
    expect(huge.requests[0]?.baseline.bodyLength).toBe(MAX_RESPONSE_BYTES)

    const bad = makeSpec("http://127.0.0.1:8080", { payloads: { id: ["1"] }, authz: { headers: { "x-role": "anon" } } })
    let calls = 0
    const refused = await executeAuthzAttack({
      spec: bad,
      authz: bad.authz as AttackAuthz,
      occurrences: attackOccurrences(bad),
      plans: planAttack(bad),
      resolve: (template) =>
        template === "anon" ? "anon\nINJECTED" : template,
      fetchImpl: async () => {
        calls += 1
        return new Response("ok", { status: 200 })
      },
    })
    expect(calls).toBe(1)
    expect(refused.requests[0]?.unprivileged?.error).toContain("x-role")
    expect(refused.requests[0]?.bypass).toBe(false)
  })

  it("never records a payload-derived URL fragment from a resolved secret", async () => {
    const fragmentSpec = makeSpec("http://127.0.0.1:8080", {
      payloads: { id: ["{env:AUTHZ_FRAGMENT}"] },
      authz: { headers: { "x-role": "anon" } },
    })
    const results = await executeAuthzAttack({
      spec: fragmentSpec,
      authz: fragmentSpec.authz as AttackAuthz,
      occurrences: attackOccurrences(fragmentSpec),
      plans: planAttack(fragmentSpec),
      resolve: () => "abc#FRAGMENT-SECRET-TAIL",
      fetchImpl: async () => {
        throw new Error("should not fetch")
      },
    })
    expect(results.requests[0]?.baseline.error).toBe("attack URL must not carry a fragment")
    expect(JSON.stringify(results)).not.toContain("FRAGMENT-SECRET-TAIL")
  })
})
