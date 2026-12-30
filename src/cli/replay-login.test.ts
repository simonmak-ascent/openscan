import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import type { AttackFetch } from "../core/attack/execute.ts"
import { REPLAYS_DIR, type ReplayRecord } from "../core/replay/store.ts"
import { replayCommand, type ReplayInternal } from "./replay-command.ts"
import {
  captureConsole,
  recordedServer,
  writeHostScope,
  type RecordedServer,
} from "./test-helpers.ts"

const TOKEN = "CSRF-TOKEN-1"
const PASSWORD = "PASSWORD-SENTINEL-1"
const SESSION = "SESSION-SENTINEL-1"

const scratch: string[] = []
const servers: RecordedServer[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  delete process.env.REPLAY_LOGIN_PASSWORD
  delete process.env.REPLAY_X
  delete process.env.REPLAY_TOTP_SECRET
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-login-"))
  scratch.push(dir)
  return dir
}

async function loginFixture(): Promise<RecordedServer> {
  const server = await recordedServer((req, res, body) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const cookie = req.headers.cookie ?? ""
    if (req.method === "GET" && url.pathname === "/login") {
      res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "pre=1; Path=/" })
      res.end(`<input name="csrf" value="${TOKEN}">`)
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
      res.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": `session=${SESSION}; Path=/` })
      res.end("welcome")
      return
    }
    if (req.method === "GET" && url.pathname === "/app") {
      if (!cookie.includes(`session=${SESSION}`)) {
        res.writeHead(401)
        res.end("no session")
        return
      }
      res.writeHead(200, { "Content-Type": "text/plain" })
      res.end("app-ok")
      return
    }
    res.writeHead(404)
    res.end()
  })
  servers.push(server)
  return server
}

async function run(
  argv: string[],
  root: string,
  internal: ReplayInternal = {},
): Promise<{ code: number; out: string; err: string }> {
  return captureConsole(() => replayCommand(parseArgs(argv), root, internal))
}

function writeReq(root: string, port: number): void {
  fs.writeFileSync(
    path.join(root, "req.http"),
    `GET /app?c={{csrf}} HTTP/1.1\nHost: 127.0.0.1:${port}\nX-Token: {{csrf}}\n`,
  )
}

function loginSteps(base: string, secondUrl = `${base}/login`): Record<string, unknown>[] {
  return [
    {
      request: { method: "GET", url: `${base}/login` },
      expect: { status: [200], bodyIncludes: "csrf" },
      extract: [{ name: "csrf", from: "body", regex: 'name="csrf" value="([^"]+)"' }],
    },
    {
      request: {
        method: "POST",
        url: secondUrl,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "csrf={{csrf}}&password={env:REPLAY_LOGIN_PASSWORD}",
      },
      expect: { status: [200], bodyIncludes: "welcome" },
    },
  ]
}

function writeLogin(root: string, steps: Record<string, unknown>[], name = "login.json"): void {
  fs.writeFileSync(path.join(root, name), JSON.stringify({ schemaVersion: 1, steps }, null, 2))
}

describe("replay send --login", () => {
  it("runs the declarative login and keeps every value out of the record", async () => {
    const server = await loginFixture()
    const root = tempRoot()
    process.env.REPLAY_LOGIN_PASSWORD = PASSWORD
    writeReq(root, server.port)
    writeLogin(root, loginSteps(server.base))
    const res = await run(
      ["replay", "send", "req.http", "--login", "login.json", "--allow-credentialed", "--json"],
      root,
    )
    expect(res.code).toBe(0)
    expect(server.seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      "GET /login",
      "POST /login",
      `GET /app?c=${TOKEN}`,
    ])
    expect(server.seen[1]?.body).toBe(`csrf=${TOKEN}&password=${PASSWORD}`)
    expect(server.seen[1]?.headers.cookie).toBe("pre=1")
    expect(server.seen[2]?.headers["x-token"]).toBe(TOKEN)
    expect(server.seen[2]?.headers.cookie).toContain(`session=${SESSION}`)
    const record = JSON.parse(res.out) as ReplayRecord & { login: Record<string, unknown> }
    expect(record.login).toEqual({
      steps: 2,
      cookieNames: ["pre", "session"],
      variableNames: ["csrf"],
      reauthenticated: false,
    })
    expect(record.request.url).toBe(`${server.base}/app?c={{csrf}}`)
    expect(record.request.headers["X-Token"]).toBe("{{csrf}}")
    expect(res.out).not.toContain(PASSWORD)
    expect(res.out).not.toContain(SESSION)
    expect(res.out).not.toContain(TOKEN)
    expect(fs.existsSync(path.join(root, ".openscan", "runs"))).toBe(false)
  })

  it("refuses --login without credentialed consent and a bare or missing login file before any fetch", async () => {
    const server = await loginFixture()
    const root = tempRoot()
    writeReq(root, server.port)
    writeLogin(root, [
      { request: { method: "GET", url: `${server.base}/login` }, expect: { status: [200] } },
    ])
    const noConsent = await run(["replay", "send", "req.http", "--login", "login.json"], root)
    expect(noConsent.code).toBe(1)
    expect(noConsent.err).toContain("--allow-credentialed")
    expect(server.seen).toHaveLength(0)

    const bare = await run(["replay", "send", "req.http", "--login", "--allow-credentialed"], root)
    expect(bare.code).toBe(1)
    expect(bare.err).toContain("--login needs a file")

    const missing = await run(
      ["replay", "send", "req.http", "--login", "absent.json", "--allow-credentialed"],
      root,
    )
    expect(missing.code).toBe(1)
    expect(missing.err).toContain("login file not found")
    expect(server.seen).toHaveLength(0)
    expect(fs.existsSync(path.join(root, REPLAYS_DIR))).toBe(false)
  })

  it("refuses a non-loopback login step before its fetch and an out-of-scope rendered URL without quoting it", async () => {
    const server = await loginFixture()
    const root = tempRoot()
    process.env.REPLAY_LOGIN_PASSWORD = PASSWORD
    writeReq(root, server.port)
    writeLogin(root, loginSteps(server.base, "https://example.com/login"))
    const calls: string[] = []
    const fetchImpl: AttackFetch = (url, init) => {
      calls.push(url)
      return fetch(url, init)
    }
    const remote = await run(
      ["replay", "send", "req.http", "--login", "login.json", "--allow-credentialed"],
      root,
      { fetchImpl },
    )
    expect(remote.code).toBe(1)
    expect(remote.err).toContain("login step 2")
    expect(remote.err).toContain("allow-remote")
    expect(calls).toHaveLength(1)

    process.env.REPLAY_X = "../s3cr3t-SENTINEL"
    writeLogin(root, loginSteps(server.base, "https://example.com/app/{env:REPLAY_X}"), "escape.json")
    writeHostScope(root, [{ host: "example.com", pathPrefixes: ["/app"] }])
    calls.length = 0
    const scoped = await run(
      [
        "replay",
        "send",
        "req.http",
        "--login",
        "escape.json",
        "--allow-credentialed",
        "--allow-remote",
        "--authorization",
        "scope.json",
      ],
      root,
      { fetchImpl },
    )
    expect(scoped.code).toBe(1)
    expect(scoped.err).toContain("login step 2")
    expect(scoped.err).toContain("authorization:")
    expect(scoped.err).not.toContain("s3cr3t-SENTINEL")
    expect(calls).toHaveLength(1)
    expect(fs.existsSync(path.join(root, REPLAYS_DIR))).toBe(false)
  })

  it("exits 1 with no record when a login step fails mid-sequence", async () => {
    const server = await loginFixture()
    const root = tempRoot()
    process.env.REPLAY_LOGIN_PASSWORD = "wrong-password"
    writeReq(root, server.port)
    writeLogin(root, loginSteps(server.base))
    const res = await run(
      ["replay", "send", "req.http", "--login", "login.json", "--allow-credentialed"],
      root,
    )
    expect(res.code).toBe(1)
    expect(res.err).toContain("login step 2: expectation failed (status)")
    expect(res.err).not.toContain("DENIED-BODY-MARKER")
    expect(server.seen.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      "GET /login",
      "POST /login",
    ])
    expect(fs.existsSync(path.join(root, REPLAYS_DIR))).toBe(false)
    expect(fs.existsSync(path.join(root, ".openscan"))).toBe(false)
  })

  it("derives a TOTP code from a secret reference and keeps both secret and code out of the record", async () => {
    const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    const codes: string[] = []
    const server = await recordedServer((req, res, body) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      if (req.method === "GET" && url.pathname === "/login") {
        res.writeHead(200, { "Content-Type": "text/plain" })
        res.end("login-form")
        return
      }
      if (req.method === "POST" && url.pathname === "/login") {
        const code = /otp=(\d{6})/.exec(body)?.[1] ?? ""
        codes.push(code)
        res.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": "session=totp-sess; Path=/" })
        res.end("welcome")
        return
      }
      if (req.method === "GET" && url.pathname === "/app") {
        const otp = url.searchParams.get("o") ?? ""
        const ok = /^\d{6}$/.test(otp) && otp === codes[0] && (req.headers.cookie ?? "").includes("session=totp-sess")
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain" })
        res.end(ok ? "app-ok" : "bad")
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(server)
    const root = tempRoot()
    process.env.REPLAY_TOTP_SECRET = SECRET
    fs.writeFileSync(
      path.join(root, "req.http"),
      `GET /app?o={{otp}} HTTP/1.1\nHost: 127.0.0.1:${server.port}\n`,
    )
    writeLogin(root, [
      {
        request: { method: "GET", url: `${server.base}/login` },
        expect: { status: [200], bodyIncludes: "login-form" },
      },
      {
        request: { method: "POST", url: `${server.base}/login`, body: "otp={{otp}}" },
        expect: { status: [200], bodyIncludes: "welcome" },
        totp: { name: "otp", secret: "{env:REPLAY_TOTP_SECRET}" },
      },
    ])
    try {
      const res = await run(
        ["replay", "send", "req.http", "--login", "login.json", "--allow-credentialed", "--json"],
        root,
      )
      expect(res.code).toBe(0)
      expect(codes).toHaveLength(1)
      expect(codes[0]).toMatch(/^\d{6}$/)
      const record = JSON.parse(res.out) as ReplayRecord & { login: Record<string, unknown> }
      expect(record.login).toEqual({
        steps: 2,
        cookieNames: ["session"],
        variableNames: ["otp"],
        reauthenticated: false,
      })
      expect(record.request.url).toBe(`${server.base}/app?o={{otp}}`)
      expect(res.out).not.toContain(SECRET)
      expect(res.out).not.toContain(codes[0]!)
    } finally {
      delete process.env.REPLAY_TOTP_SECRET
    }
  })
})
