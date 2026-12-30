import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import type { AttackFetch } from "../core/attack/execute.ts"
import { REPLAYS_DIR, REPLAY_FILE, readReplay } from "../core/replay/store.ts"
import { replayCommand, type ReplayInternal } from "./replay-command.ts"

const scratch: string[] = []
const servers: http.Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-cmd-"))
  scratch.push(dir)
  return dir
}

interface Seen {
  method: string
  url: string
  headers: http.IncomingHttpHeaders
  body: string
}

async function listen(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
): Promise<{ url: string; port: number; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body })
      handler(req, res, body)
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, port, seen }
}

async function run(
  argv: string[],
  root: string,
  internal: ReplayInternal = {},
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const log = vi.spyOn(console, "log").mockImplementation((...parts: unknown[]) => {
    out.push(parts.map(String).join(" "))
  })
  const error = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    err.push(parts.map(String).join(" "))
  })
  try {
    const code = await replayCommand(parseArgs(argv), root, internal)
    return { code, out: out.join("\n"), err: err.join("\n") }
  } finally {
    log.mockRestore()
    error.mockRestore()
  }
}

function writeReq(root: string, port: number, text: string, name = "req.http"): void {
  const host = text.includes("Host: ") ? "" : `Host: 127.0.0.1:${port}\n`
  fs.writeFileSync(path.join(root, name), text.replace("__HOST__\n", host))
}

function scopeFile(root: string, hosts: Record<string, unknown>[]): void {
  fs.writeFileSync(
    path.join(root, "scope.json"),
    JSON.stringify({ schemaVersion: 1, owner: "o", engagement: "e", hosts, expiresAt: "2030-01-01T00:00:00Z" }),
  )
}

describe("replay send", () => {
  it("sends GET and POST requests and records status, headers, body and duration at 0600", async () => {
    const server = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain", "x-echo": "yes" })
      res.end("response-body")
    })
    const root = tempRoot()
    writeReq(root, server.port, "GET /a?x=1 HTTP/1.1\n__HOST__\nX-A: 1\n")
    const got = await run(["replay", "send", "req.http", "--json"], root)
    expect(got.code).toBe(0)
    const record = JSON.parse(got.out) as {
      replayId: string
      schemaVersion: number
      request: { method: string; url: string; headers: Record<string, string> }
      response: {
        ok: boolean
        status: number
        headers: { name: string; value: string }[]
        body: string
        bodyLength: number
        bodyCapped: boolean
        durationMs: number
      }
    }
    expect(record.schemaVersion).toBe(1)
    expect(record.request.method).toBe("GET")
    expect(record.request.url).toBe(`${server.url}/a?x=1`)
    expect(record.response.ok).toBe(true)
    expect(record.response.status).toBe(200)
    expect(record.response.headers).toContainEqual({ name: "x-echo", value: "yes" })
    expect(record.response.body).toBe("response-body")
    expect(record.response.bodyLength).toBe(13)
    expect(record.response.bodyCapped).toBe(false)
    expect(typeof record.response.durationMs).toBe("number")
    expect(server.seen[0]).toMatchObject({ method: "GET", url: "/a?x=1" })
    expect(server.seen[0]?.headers["x-a"]).toBe("1")
    const file = path.join(root, REPLAYS_DIR, record.replayId, REPLAY_FILE)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700)
    expect(readReplay(root, record.replayId).response.ok).toBe(true)
    expect(fs.existsSync(path.join(root, ".openscan", "runs"))).toBe(false)

    writeReq(root, server.port, "POST /b HTTP/1.1\n__HOST__\nContent-Type: text/plain\n\nhello-post", "post.http")
    const posted = await run(["replay", "send", "post.http"], root)
    expect(posted.code).toBe(0)
    expect(posted.out).toContain("status 200")
    expect(server.seen[1]).toMatchObject({ method: "POST", url: "/b", body: "hello-post" })
  })

  it("applies an edit file and resolves references for the wire while recording tokens only", async () => {
    const server = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end("SENTINEL-RESPONSE-BODY")
    })
    const root = tempRoot()
    writeReq(root, server.port, "GET /a HTTP/1.1\n__HOST__\nX-Keep: 1\nX-Drop: d\nX-Literal: LITERAL-RAW-SECRET\n")
    fs.writeFileSync(path.join(root, "token.txt"), "FILE-SENTINEL\n")
    process.env.REPLAY_TEST_TOKEN = "RESOLVED-SENTINEL"
    try {
      fs.writeFileSync(
        path.join(root, "edit.json"),
        JSON.stringify({
          method: "POST",
          url: `${server.url}/b?y={env:REPLAY_TEST_TOKEN}`,
          headers: { "X-Drop": null, "x-token": "{file:token.txt}", "X-Body": "{env:REPLAY_TEST_TOKEN}" },
          body: "edited-{env:REPLAY_TEST_TOKEN}",
        }),
      )
      const res = await run(["replay", "send", "req.http", "--edit", "edit.json", "--allow-credentialed", "--json"], root)
      expect(res.code).toBe(0)
      const seen = server.seen[0]!
      expect(seen.method).toBe("POST")
      expect(seen.url).toBe(`/b?y=RESOLVED-SENTINEL`)
      expect(seen.headers["x-drop"]).toBeUndefined()
      expect(seen.headers["x-keep"]).toBe("1")
      expect(seen.headers["x-token"]).toBe("FILE-SENTINEL")
      expect(seen.body).toBe("edited-RESOLVED-SENTINEL")
      expect(res.out).not.toContain("RESOLVED-SENTINEL")
      expect(res.out).not.toContain("FILE-SENTINEL")
      expect(res.out).toContain("{env:REPLAY_TEST_TOKEN}")
      expect(res.out).toContain("{file:token.txt}")
      // Literal operator traffic and the response body are recorded as-is (pinned contract).
      expect(res.out).toContain("LITERAL-RAW-SECRET")
      expect(res.out).toContain("SENTINEL-RESPONSE-BODY")
    } finally {
      delete process.env.REPLAY_TEST_TOKEN
    }
  })

  it("refuses non-loopback without --allow-remote, out-of-scope authorization and missing consent before fetch", async () => {
    const root = tempRoot()
    let calls = 0
    const fetchImpl: AttackFetch = async () => {
      calls += 1
      return new Response("x", { status: 200 })
    }
    fs.writeFileSync(path.join(root, "abs.http"), "GET https://example.com/a HTTP/1.1\n")
    const remote = await run(["replay", "send", "abs.http"], root, { fetchImpl })
    expect(remote.code).toBe(1)
    expect(remote.err).toContain("allow-remote")

    scopeFile(root, [{ host: "example.com", pathPrefixes: ["/other"] }])
    const scoped = await run(
      ["replay", "send", "abs.http", "--allow-remote", "--authorization", "scope.json"],
      root,
      { fetchImpl },
    )
    expect(scoped.code).toBe(1)
    expect(scoped.err).toContain("authorization:")

    fs.writeFileSync(path.join(root, "ref.http"), "GET http://127.0.0.1:1/x?q={env:REPLAY_TEST_TOKEN} HTTP/1.1\n")
    const consent = await run(["replay", "send", "ref.http"], root, { fetchImpl })
    expect(consent.code).toBe(1)
    expect(consent.err).toContain("--allow-credentialed")
    expect(calls).toBe(0)
  })

  it("path-escape regression: a resolved reference cannot escape an authorization path prefix", async () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "escape.http"), "GET https://example.com/app/{env:REPLAY_X} HTTP/1.1\n")
    scopeFile(root, [{ host: "example.com", pathPrefixes: ["/app"] }])
    process.env.REPLAY_X = "../s3cr3t-SENTINEL"
    let calls = 0
    const fetchImpl: AttackFetch = async () => {
      calls += 1
      return new Response("x", { status: 200 })
    }
    try {
      const res = await run(
        ["replay", "send", "escape.http", "--allow-remote", "--allow-credentialed", "--authorization", "scope.json"],
        root,
        { fetchImpl },
      )
      expect(res.code).toBe(1)
      expect(res.err).toContain("authorization:")
      expect(res.err).not.toContain("not loopback")
      // A resolved secret in the path is never echoed in the refusal message.
      expect(res.err).not.toContain("s3cr3t-SENTINEL")
      expect(calls).toBe(0)
      expect(fs.existsSync(path.join(root, REPLAYS_DIR))).toBe(false)
    } finally {
      delete process.env.REPLAY_X
    }
  })

  it("enforces timeout bounds, records failed sends and caps the response at 1 MiB", async () => {
    const root = tempRoot()
    const anyServer = await listen((_req, res) => res.end("x"))
    writeReq(root, anyServer.port, "GET / HTTP/1.1\n__HOST__\n", "valid.http")
    const badTimeout = await run(["replay", "send", "valid.http", "--timeout", "100"], root)
    expect(badTimeout.code).toBe(1)
    expect(badTimeout.err).toContain("--timeout")

    const closed = await listen((_req, res) => res.end("x"))
    const closedPort = closed.port
    await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()))
    writeReq(root, closedPort, "GET / HTTP/1.1\n__HOST__\n")
    const failed = await run(["replay", "send", "req.http"], root)
    expect(failed.code).toBe(1)
    expect(failed.out).toContain("failed")
    const ids = fs.readdirSync(path.join(root, REPLAYS_DIR))
    expect(ids).toHaveLength(1)
    const failedRecord = readReplay(root, ids[0]!)
    expect(failedRecord.response.ok).toBe(false)

    const hang = await listen(() => {
      /* never responds; the 500 ms timeout fires */
    })
    writeReq(root, hang.port, "GET /slow HTTP/1.1\n__HOST__\n", "slow.http")
    const timed = await run(["replay", "send", "slow.http", "--timeout", "500"], root)
    expect(timed.code).toBe(1)
    expect(timed.out).toContain("timed out (TimeoutError)")

    const big = await listen((_req, res) => {
      res.writeHead(200)
      res.end("a".repeat(1024 * 1024 + 100))
    })
    writeReq(root, big.port, "GET /big HTTP/1.1\n__HOST__\n", "big.http")
    const capped = await run(["replay", "send", "big.http", "--json"], root)
    expect(capped.code).toBe(0)
    const bigRecord = JSON.parse(capped.out) as { response: { bodyLength: number; bodyCapped: boolean } }
    expect(bigRecord.response.bodyLength).toBe(1024 * 1024)
    expect(bigRecord.response.bodyCapped).toBe(true)
  })

  it("replay diff returns 0 with differences (text and JSON) and 1 for an unknown id or failed record", async () => {
    const server = await listen((req, res) => {
      if (req.url === "/one") {
        res.writeHead(200)
        res.end("one")
      } else {
        res.writeHead(403, { "x-diff": "1" })
        res.end("two")
      }
    })
    const root = tempRoot()
    writeReq(root, server.port, "GET /one HTTP/1.1\n__HOST__\n", "one.http")
    writeReq(root, server.port, "GET /two HTTP/1.1\n__HOST__\n", "two.http")
    const first = JSON.parse((await run(["replay", "send", "one.http", "--json"], root)).out) as { replayId: string }
    const second = JSON.parse((await run(["replay", "send", "two.http", "--json"], root)).out) as { replayId: string }
    const text = await run(["replay", "diff", first.replayId, second.replayId], root)
    expect(text.code).toBe(0)
    expect(text.out).toContain("status: 200 -> 403 (changed)")
    expect(text.out).toContain("+ x-diff: 1")
    expect(text.out).toContain("+ two")
    expect(text.out).toContain("- one")

    const asJson = await run(["replay", "diff", first.replayId, second.replayId, "--json"], root)
    expect(asJson.code).toBe(0)
    const parsed = JSON.parse(asJson.out) as { same: boolean; status: { same: boolean } }
    expect(parsed.same).toBe(false)
    expect(parsed.status.same).toBe(false)

    const unknown = await run(["replay", "diff", first.replayId, "20260101T000000Z-ffffff"], root)
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain("no such replay")

    const hang = await listen(() => {})
    writeReq(root, hang.port, "GET /slow HTTP/1.1\n__HOST__\n", "slow.http")
    const slow = await run(["replay", "send", "slow.http", "--timeout", "500", "--json"], root)
    const failedId = (JSON.parse(slow.out) as { replayId: string }).replayId
    const withFailed = await run(["replay", "diff", first.replayId, failedId], root)
    expect(withFailed.code).toBe(1)
    expect(withFailed.err).toContain("no captured response")
  })

  it("escapes control characters from request content in stderr messages", async () => {
    const root = tempRoot()
    const esc = "\u001b]52;c;x\u0007"
    fs.writeFileSync(path.join(root, "bad.http"), `GET / HTTP/1.1\nHost: h.test\nBad${esc}Name: v\n`)
    const bad = await run(["replay", "send", "bad.http"], root)
    expect(bad.code).toBe(1)
    expect(bad.err).not.toContain("\u001b")
    expect(bad.err).toContain("\\x1b")

    fs.writeFileSync(path.join(root, "ref.http"), `GET / HTTP/1.1\nHost: h.test\nX-R: {file:tok${esc}}\n`)
    const ref = await run(["replay", "send", "ref.http"], root)
    expect(ref.code).toBe(1)
    expect(ref.err).not.toContain("\u001b")
    expect(ref.err).toContain("--allow-credentialed")

    // With credentialed consent the unresolvable reference error is the one printed: it too is inert.
    const unresolved = await run(["replay", "send", "ref.http", "--allow-credentialed"], root)
    expect(unresolved.code).toBe(1)
    expect(unresolved.err).not.toContain("\u001b")
    expect(unresolved.err).toContain("\\x1b")
    expect(unresolved.err).toContain("{file:")
  })
})
