/** End-to-end CLI dispatch tests for `replay send --login <file>` through `main()`. */
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { main } from "../cli.ts"
import { REPLAY_FILE, readReplay } from "../core/replay/store.ts"
import { captureConsole } from "./test-helpers.ts"

const scratch: string[] = []
const servers: http.Server[] = []
const TOKEN = "E2E-CSRF-TOKEN"
const PASSWORD = "E2E-PASSWORD-SENTINEL"

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  delete process.env.REPLAY_E2E_PASSWORD
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-login-e2e-"))
  scratch.push(dir)
  return dir
}

async function startServer(): Promise<{ base: string; port: number; seen: string[] }> {
  const seen: string[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      seen.push(`${req.method} ${url.pathname}`)
      const cookie = req.headers.cookie ?? ""
      if (req.method === "GET" && url.pathname === "/login") {
        res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "pre=1; Path=/" })
        res.end(`<input name="csrf" value="${TOKEN}">`)
        return
      }
      if (req.method === "POST" && url.pathname === "/login") {
        const ok = body.includes(`csrf=${TOKEN}`) && body.includes(`password=${PASSWORD}`)
        res.writeHead(ok ? 200 : 403, {
          "Content-Type": "text/plain",
          ...(ok ? { "Set-Cookie": "session=session-1; Path=/" } : {}),
        })
        res.end(ok ? "welcome" : "denied")
        return
      }
      if (req.method === "GET" && url.pathname === "/app") {
        res.writeHead(cookie.includes("session=session-1") ? 200 : 401, { "Content-Type": "text/plain" })
        res.end("app-ok")
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return { base: `http://127.0.0.1:${port}`, port, seen }
}

async function runMain(argv: string[], root: string): Promise<{ code: number; out: string; err: string }> {
  return captureConsole(() => main(argv, root))
}

function writeFiles(root: string, port: number, base: string): void {
  fs.writeFileSync(
    path.join(root, "req.http"),
    `GET /app?c={{csrf}} HTTP/1.1\nHost: 127.0.0.1:${port}\n`,
  )
  fs.writeFileSync(
    path.join(root, "login.json"),
    JSON.stringify({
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
            body: "csrf={{csrf}}&password={env:REPLAY_E2E_PASSWORD}",
          },
          expect: { status: [200], bodyIncludes: "welcome" },
        },
      ],
    }),
  )
}

describe("replay send --login via main()", () => {
  it("runs the login sequence and writes a record carrying the names-only summary", async () => {
    const server = await startServer()
    const root = tempRoot()
    process.env.REPLAY_E2E_PASSWORD = PASSWORD
    writeFiles(root, server.port, server.base)
    const res = await runMain(
      ["replay", "send", "req.http", "--login", "login.json", "--allow-credentialed", "--json"],
      root,
    )
    expect(res.code).toBe(0)
    expect(server.seen).toEqual(["GET /login", "POST /login", "GET /app"])
    const record = JSON.parse(res.out) as { replayId: string; login?: Record<string, unknown> }
    expect(record.login).toEqual({
      steps: 2,
      cookieNames: ["pre", "session"],
      variableNames: ["csrf"],
      reauthenticated: false,
    })
    expect(res.out).not.toContain(PASSWORD)
    expect(res.out).not.toContain(TOKEN)
    expect(res.out).not.toContain("session-1")
    const stored = readReplay(root, record.replayId)
    expect(stored.login?.variableNames).toEqual(["csrf"])
    const file = path.join(root, ".openscan", "replays", record.replayId, REPLAY_FILE)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(fs.existsSync(path.join(root, ".openscan", "runs"))).toBe(false)
  })

  it("reports a bare --login flag and missing consent as usage errors through main()", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeFiles(root, server.port, server.base)
    const bare = await runMain(["replay", "send", "req.http", "--login"], root)
    expect(bare.code).toBe(1)
    expect(bare.err).toContain("replay: --login needs a file")
    const noConsent = await runMain(["replay", "send", "req.http", "--login", "login.json"], root)
    expect(noConsent.code).toBe(1)
    expect(noConsent.err).toContain("replay: --login needs --allow-credentialed")
    expect(server.seen).toEqual([])
  })
})
