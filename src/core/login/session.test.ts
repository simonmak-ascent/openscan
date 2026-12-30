import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import type { BuiltRequest } from "../attack/plan.ts"
import { parseLoginSpec } from "./spec.ts"
import {
  LoginSessionError,
  executeWithLogin,
  type LoginGuardContext,
  type LoginSessionInput,
} from "./session.ts"

const TOKEN = "csrf-token-123"
const PASSWORD = "pw-SECRET-sentinel"

const servers: http.Server[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))))
})

interface Fixture {
  base: string
  hits: Record<string, number>
  cookies: string[]
  sessions: number
  invalidFirst: boolean
  alwaysInvalid: boolean
}

async function startFixture(): Promise<Fixture> {
  const state: Fixture = {
    base: "",
    hits: {},
    cookies: [],
    sessions: 0,
    invalidFirst: false,
    alwaysInvalid: false,
  }
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      const key = `${req.method} ${url.pathname}`
      state.hits[key] = (state.hits[key] ?? 0) + 1
      const cookie = req.headers.cookie ?? ""
      state.cookies.push(cookie)
      if (req.method === "GET" && url.pathname === "/login") {
        res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "pre=1; Path=/" })
        res.end(`<input name="csrf" value="${TOKEN}">SECRET-BODY-MARKER`)
        return
      }
      if (req.method === "POST" && url.pathname === "/login") {
        const ok =
          body.includes(`csrf=${TOKEN}`) &&
          body.includes(`password=${PASSWORD}`) &&
          /(?:^|;\s*)pre=1(?:;|$)/.test(cookie)
        if (!ok) {
          res.writeHead(403, { "Content-Type": "text/plain" })
          res.end("DENIED-BODY-MARKER")
          return
        }
        state.sessions += 1
        res.writeHead(200, {
          "Content-Type": "text/plain",
          "Set-Cookie": `session=sess-${state.sessions}; Path=/`,
          "X-Session": `hdr-${state.sessions}`,
        })
        res.end("welcome")
        return
      }
      if (req.method === "GET" && url.pathname === "/app") {
        const sess = /(?:^|;\s*)session=([^;]+)/.exec(cookie)?.[1]
        if (sess === undefined || state.alwaysInvalid || (state.invalidFirst && sess === "sess-1")) {
          res.writeHead(401, { "Content-Type": "text/plain" })
          res.end("not authorized")
          return
        }
        res.writeHead(200, { "Content-Type": "text/plain" })
        res.end(`app ok; c=${url.searchParams.get("c")}; tok=${req.headers["x-token"]}; x=${req.headers["x-s"] ?? ""}`)
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  state.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return state
}

function loginSpec(base: string, extra: Record<string, unknown> = {}) {
  return parseLoginSpec({
    schemaVersion: 1,
    steps: [
      {
        request: { method: "GET", url: `${base}/login` },
        expect: { status: [200], bodyIncludes: "csrf" },
        extract: [{ name: "csrf", from: "body", regex: 'name="csrf" value="([^"]+)"' }],
      },
      {
        request: {
          method: "POST",
          url: `${base}/login`,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "csrf={{csrf}}&password={env:PASSWORD}",
        },
        expect: { status: [200], bodyIncludes: "welcome" },
        extract: [{ name: "sessHdr", from: "header", header: "X-Session", regex: "hdr-(\\d+)" }],
      },
    ],
    ...extra,
  })
}

function targetOf(base: string): BuiltRequest {
  return {
    method: "GET",
    url: `${base}/app?c={{csrf}}`,
    headers: { "X-Token": "{{csrf}}" },
  }
}

function inputFor(
  base: string,
  over: Partial<LoginSessionInput> = {},
): LoginSessionInput {
  return {
    spec: loginSpec(base),
    target: targetOf(base),
    timeoutMs: 3000,
    fetchImpl: (url, init) => fetch(url, init),
    env: { PASSWORD },
    root: "/tmp",
    guard: () => undefined,
    ...over,
  }
}

describe("executeWithLogin", () => {
  it("runs the CSRF login, carries cookies into later steps and the target, and summarises names only", async () => {
    const fx = await startFixture()
    const calls: LoginGuardContext[] = []
    const result = await executeWithLogin(
      inputFor(fx.base, {
        guard: (_url, context) => {
          calls.push(context)
          return undefined
        },
      }),
    )
    expect(result.response.ok).toBe(true)
    if (result.response.ok) {
      expect(result.response.status).toBe(200)
      expect(result.response.body).toContain(`c=${TOKEN}`)
      expect(result.response.body).toContain(`tok=${TOKEN}`)
    }
    // Step 2 received the cookie step 1 set, and the target carried jar cookies.
    expect(fx.cookies[1]).toBe("pre=1")
    expect(fx.cookies[2]).toContain("session=sess-1")
    expect(calls.map((call) => call.source)).toEqual(["step", "step", "target"])
    expect(calls[2]?.substituted).toBe(true)
    expect(result.summary).toEqual({
      steps: 2,
      cookieNames: ["pre", "session"],
      variableNames: ["csrf", "sessHdr"],
      reauthenticated: false,
    })
    expect(JSON.stringify(result.summary)).not.toContain(TOKEN)
    expect(JSON.stringify(result.summary)).not.toContain("sess-1")
    expect(result.wire.url).toBe(`${fx.base}/app?c=${TOKEN}`)
  })

  it("keeps a literal Cookie header pair over a jar cookie of the same name", async () => {
    const fx = await startFixture()
    const target: BuiltRequest = {
      method: "GET",
      url: `${fx.base}/app`,
      headers: { Cookie: "session=literal-wins" },
    }
    const result = await executeWithLogin(inputFor(fx.base, { target }))
    expect(result.response.ok && result.response.status).toBe(200)
    const targetCookie = fx.cookies[fx.cookies.length - 1] ?? ""
    expect(targetCookie).toContain("session=literal-wins")
    expect(targetCookie).not.toContain("sess-1")
  })

  it("aborts before the target on a failed expectation without quoting the body", async () => {
    const fx = await startFixture()
    const input = inputFor(fx.base, {
      spec: loginSpec(fx.base),
      env: { PASSWORD: "wrong-password" },
    })
    let caught: Error | undefined
    try {
      await executeWithLogin(input)
    } catch (error) {
      caught = error as Error
    }
    expect(caught).toBeInstanceOf(LoginSessionError)
    expect(caught?.message).toBe("login step 2: expectation failed (status)")
    expect(caught?.message).not.toContain("DENIED-BODY-MARKER")
    expect(fx.hits["GET /app"]).toBeUndefined()
  })

  it("aborts on an extraction miss naming the variable only", async () => {
    const fx = await startFixture()
    const spec = parseLoginSpec({
      schemaVersion: 1,
      steps: [
        {
          request: { method: "GET", url: `${fx.base}/login` },
          expect: { status: [200] },
          extract: [{ name: "csrf", from: "body", regex: 'name="absent" value="([^"]+)"' }],
        },
      ],
    })
    let caught: Error | undefined
    try {
      await executeWithLogin(inputFor(fx.base, { spec }))
    } catch (error) {
      caught = error as Error
    }
    expect(caught?.message).toBe("login step 1: extract csrf did not match")
    expect(caught?.message).not.toContain("SECRET-BODY-MARKER")
    expect(fx.hits["GET /app"]).toBeUndefined()
  })

  it("calls the guard for every rendered URL before its fetch and stops on a refusal", async () => {
    const fx = await startFixture()
    const seen: string[] = []
    await expect(
      executeWithLogin(
        inputFor(fx.base, {
          guard: (url) => {
            seen.push(url)
            return seen.length === 2 ? "login step 2: refused by guard" : undefined
          },
        }),
      ),
    ).rejects.toThrow("login step 2: refused by guard")
    expect(seen).toEqual([`${fx.base}/login`, `${fx.base}/login`])
    expect(fx.hits["GET /login"]).toBe(1)
    expect(fx.hits["POST /login"]).toBeUndefined()
    expect(fx.hits["GET /app"]).toBeUndefined()
  })

  it("re-authenticates once when the target status is in revalidateOn", async () => {
    const fx = await startFixture()
    fx.invalidFirst = true
    const result = await executeWithLogin(
      inputFor(fx.base, { spec: loginSpec(fx.base, { revalidateOn: [401] }) }),
    )
    expect(result.response.ok && result.response.status).toBe(200)
    expect(result.summary.reauthenticated).toBe(true)
    expect(result.summary.cookieNames).toEqual(["pre", "session"])
    expect(fx.hits["GET /login"]).toBe(2)
    expect(fx.hits["POST /login"]).toBe(2)
    expect(fx.hits["GET /app"]).toBe(2)
  })

  it("does not loop when the retried target is still invalid", async () => {
    const fx = await startFixture()
    fx.alwaysInvalid = true
    const result = await executeWithLogin(
      inputFor(fx.base, { spec: loginSpec(fx.base, { revalidateOn: [401] }) }),
    )
    expect(result.response.ok && result.response.status).toBe(401)
    expect(result.summary.reauthenticated).toBe(true)
    expect(fx.hits["GET /app"]).toBe(2)
  })

  it("refuses an unknown target placeholder before any target fetch", async () => {
    const fx = await startFixture()
    const target: BuiltRequest = {
      method: "GET",
      url: `${fx.base}/app?c={{nope}}`,
      headers: {},
    }
    await expect(executeWithLogin(inputFor(fx.base, { target }))).rejects.toThrow(
      /target URL: unknown placeholder \{\{nope\}\}/,
    )
    expect(fx.hits["GET /app"]).toBeUndefined()
  })

  it("leaves a secret value carrying {{csrf}} literal in the target request", async () => {
    const fx = await startFixture()
    const target: BuiltRequest = {
      method: "GET",
      url: `${fx.base}/app`,
      headers: { "X-S": "{env:PASTE}" },
    }
    const result = await executeWithLogin(
      inputFor(fx.base, { target, env: { PASSWORD, PASTE: "{{csrf}}" } }),
    )
    expect(result.response.ok).toBe(true)
    if (result.response.ok) {
      expect(result.response.body).toContain("x={{csrf}}")
      expect(result.response.body).not.toContain(`x=${TOKEN}`)
    }
  })
})
