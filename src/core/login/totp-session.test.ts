import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { parseLoginSpec } from "./spec.ts"
import { LoginSessionError, executeWithLogin } from "./session.ts"

const servers: http.Server[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))))
})

const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

describe("TOTP login steps", () => {
  it("derives the code from a reference secret, uses it in the step and target, and re-derives it on re-login", async () => {
    let advanced = false
    const codes: string[] = []
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      if (req.method === "POST" && url.pathname === "/login") {
        const chunks: Buffer[] = []
        req.on("data", (chunk: Buffer) => chunks.push(chunk))
        req.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8")
          const code = /otp=(\d{8})/.exec(body)?.[1] ?? ""
          codes.push(code)
          const expected = codes.length === 1 ? "94287082" : "07081804"
          if (code !== expected) {
            res.writeHead(403)
            res.end("bad otp")
            return
          }
          res.writeHead(200, { "Set-Cookie": `session=s${codes.length}; Path=/` })
          res.end("welcome")
        })
        return
      }
      if (req.method === "GET" && url.pathname === "/app") {
        const cookie = req.headers.cookie ?? ""
        if (!advanced) {
          advanced = true
          res.writeHead(401)
          res.end("expired")
          return
        }
        if (!cookie.includes("session=s2") || url.searchParams.get("o") !== "07081804") {
          res.writeHead(400)
          res.end("bad target")
          return
        }
        res.writeHead(200)
        res.end("app-ok")
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const spec = parseLoginSpec({
      schemaVersion: 1,
      revalidateOn: [401],
      steps: [
        {
          request: { method: "POST", url: `${base}/login`, body: "otp={{otp}}" },
          expect: { status: [200], bodyIncludes: "welcome" },
          totp: { name: "otp", secret: "{env:TOTP}", digits: 8 },
        },
      ],
    })
    const result = await executeWithLogin({
      spec,
      target: { method: "GET", url: `${base}/app?o={{otp}}`, headers: {} },
      timeoutMs: 3000,
      fetchImpl: (url, init) => fetch(url, init),
      now: () => (advanced ? 1_111_111_109_000 : 59_000),
      env: { TOTP: SECRET },
      root: "/tmp",
      guard: () => undefined,
    })
    expect(result.response.ok && result.response.body).toBe("app-ok")
    expect(codes).toEqual(["94287082", "07081804"])
    expect(result.summary).toEqual({
      steps: 1,
      cookieNames: ["session"],
      variableNames: ["otp"],
      reauthenticated: true,
    })
    const summaryText = JSON.stringify(result.summary)
    expect(summaryText).not.toContain(SECRET)
    expect(summaryText).not.toContain("94287082")
    expect(summaryText).not.toContain("07081804")
  })

  it("names a bad TOTP secret without echoing it", async () => {
    const spec = parseLoginSpec({
      schemaVersion: 1,
      steps: [
        {
          request: { method: "GET", url: "http://127.0.0.1:1/login" },
          expect: { status: [200] },
          totp: { name: "otp", secret: "{env:BAD_TOTP}" },
        },
      ],
    })
    let caught: Error | undefined
    try {
      await executeWithLogin({
        spec,
        target: { method: "GET", url: "http://127.0.0.1:1/app", headers: {} },
        timeoutMs: 500,
        fetchImpl: (url, init) => fetch(url, init),
        env: { BAD_TOTP: "NOTBASE32-SENTINEL" },
        root: "/tmp",
        guard: () => undefined,
      })
    } catch (error) {
      caught = error as Error
    }
    expect(caught).toBeInstanceOf(LoginSessionError)
    expect(caught?.message).toContain("totp secret is not valid base32")
    expect(caught?.message).not.toContain("NOTBASE32-SENTINEL")
  })
})
