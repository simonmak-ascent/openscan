import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { sendOnce } from "../attack/execute.ts"
import {
  MAX_DIFF_BYTES,
  MAX_DIFF_LINES,
  ReplayDiffError,
  diffReplays,
  diffResponses,
  renderReplayDiff,
} from "./diff.ts"
import type { ReplayRecord, ReplayResponseOk } from "./store.ts"

const servers: http.Server[] = []
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
})

function response(overrides: Partial<ReplayResponseOk> = {}): ReplayResponseOk {
  return {
    ok: true,
    status: 200,
    headers: [{ name: "Content-Type", value: "text/plain" }],
    body: "hello",
    bodyLength: 5,
    bodyCapped: false,
    durationMs: 1,
    ...overrides,
  }
}

describe("response diff", () => {
  it("reports identical responses as same with no changes", () => {
    const diff = diffResponses(response(), response())
    expect(diff.same).toBe(true)
    expect(diff.status).toEqual({ a: 200, b: 200, same: true })
    expect(diff.headers).toEqual({ added: [], removed: [], changed: [] })
    expect(diff.body.same).toBe(true)
    expect(diff.body.lines).toEqual([{ kind: "same", text: "hello" }])
  })

  it("reports a status change", () => {
    const diff = diffResponses(response(), response({ status: 403 }))
    expect(diff.same).toBe(false)
    expect(diff.status).toEqual({ a: 200, b: 403, same: false })
    expect(diff.headers).toEqual({ added: [], removed: [], changed: [] })
  })

  it("groups headers case-insensitively, sorted by name, with add/remove/change", () => {
    const a = response({
      headers: [
        { name: "X-B", value: "1" },
        { name: "Set-Cookie", value: "a=1" },
        { name: "Set-Cookie", value: "b=2" },
        { name: "X-Remove", value: "r" },
        { name: "X-Changed", value: "old" },
      ],
    })
    const b = response({
      headers: [
        { name: "x-b", value: "1" },
        { name: "set-cookie", value: "a=1" },
        { name: "set-cookie", value: "c=3" },
        { name: "X-Added", value: "n" },
        { name: "x-changed", value: "new" },
      ],
    })
    const diff = diffResponses(a, b)
    expect(diff.headers.removed).toEqual([{ name: "X-Remove", value: "r" }])
    expect(diff.headers.added).toEqual([{ name: "X-Added", value: "n" }])
    expect(diff.headers.changed).toEqual([
      { name: "Set-Cookie", a: ["a=1", "b=2"], b: ["a=1", "c=3"] },
      { name: "X-Changed", a: ["old"], b: ["new"] },
    ])
    expect(diff.same).toBe(false)
  })

  it("reports a deterministic LCS line diff with same/remove/add", () => {
    const diff = diffResponses(response({ body: "a\nb\nc" }), response({ body: "a\nx\nc" }))
    expect(diff.body.same).toBe(false)
    expect(diff.body.lines).toEqual([
      { kind: "same", text: "a" },
      { kind: "remove", text: "b" },
      { kind: "add", text: "x" },
      { kind: "same", text: "c" },
    ])
    const added = diffResponses(response({ body: "a" }), response({ body: "a\nb" }))
    expect(added.body.lines).toEqual([
      { kind: "same", text: "a" },
      { kind: "add", text: "b" },
    ])
  })

  it("handles CRLF and empty bodies", () => {
    expect(diffResponses(response({ body: "a\r\nb" }), response({ body: "a\r\nb" })).body.same).toBe(true)
    expect(diffResponses(response({ body: "" }), response({ body: "" })).same).toBe(true)
    const changed = diffResponses(response({ body: "" }), response({ body: "x" }))
    expect(changed.body.same).toBe(false)
    expect(changed.body.lines).toEqual([{ kind: "add", text: "x" }])
  })

  it("bounds the line diff to 500 lines and 64 KiB but compares the full body", () => {
    const lines = Array.from({ length: 600 }, (_, i) => `line-${i}`)
    const a = `${lines.join("\n")}\nTAIL-A`
    const b = `${lines.join("\n")}\nTAIL-B`
    const diff = diffResponses(response({ body: a }), response({ body: b }))
    expect(diff.same).toBe(false)
    expect(diff.body.truncatedForDiff).toBe(true)
    expect(diff.body.lines.length).toBeLessThanOrEqual(MAX_DIFF_LINES)
    expect(diff.body.lines.every((line) => line.kind === "same")).toBe(true)
    expect(diff.body.aHash).not.toBe(diff.body.bHash)

    const bigLine = "x".repeat(2000)
    const big = Array.from({ length: 60 }, () => bigLine).join("\n")
    expect(big.length).toBeGreaterThan(MAX_DIFF_BYTES)
    const wide = diffResponses(response({ body: big }), response({ body: `${big}\nmore` }))
    expect(wide.body.truncatedForDiff).toBe(true)
    expect(wide.body.lines.length).toBeLessThan(60)
  })

  it("settles how Node 24 exposes two Set-Cookie lines through sendOnce's headersText", async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader("Set-Cookie", ["a=1; Path=/", "b=2; Path=/"])
      res.setHeader("Content-Type", "text/plain")
      res.writeHead(200)
      res.end("ok")
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address() as AddressInfo
    const sent = await sendOnce(
      { method: "GET", url: `http://127.0.0.1:${port}/`, headers: {} },
      { timeoutMs: 2000 },
    )
    expect(sent.ok).toBe(true)
    if (!sent.ok) return
    const headers = sent.headersText.split("\n").map((line) => {
      const at = line.indexOf(":")
      const name = line.slice(0, at)
      let value = line.slice(at + 1)
      if (value.startsWith(" ")) value = value.slice(1)
      return { name, value }
    })
    const cookies = headers.filter((header) => header.name.toLowerCase() === "set-cookie")
    const joined = cookies.map((header) => header.value).join(" | ")
    // Node 24 may join the two lines into one header value or expose them separately.
    expect(joined).toContain("a=1")
    expect(joined).toContain("b=2")
    expect(headers.some((header) => header.name.toLowerCase() === "content-type")).toBe(true)
  })

  it("rejects a failed response record and renders a stable text diff", () => {
    const ok: ReplayRecord = {
      schemaVersion: 1,
      replayId: "20261230T000000Z-aaaaaa",
      startedAt: "2026-12-30T00:00:00.000Z",
      request: { method: "GET", url: "http://h.test/", headers: {} },
      response: response(),
    }
    const failed: ReplayRecord = {
      ...ok,
      replayId: "20261230T000001Z-bbbbbb",
      response: { ok: false, error: "timed out (TimeoutError)", durationMs: 9 },
    }
    expect(() => diffReplays(ok, failed)).toThrow(ReplayDiffError)
    expect(() => diffReplays(failed, ok)).toThrow(/timed out/)
    const diff = diffReplays(ok, { ...ok, response: response({ status: 403, body: "hello\nmore" }) })
    expect(renderReplayDiff(diff)).toBe(
      [
        "status: 200 -> 403 (changed)",
        "headers: same",
        `body: changed (5 -> 10 bytes, sha256 ${diff.body.aHash.slice(0, 12)} -> ${diff.body.bHash.slice(0, 12)})`,
        "  hello",
        "+ more",
      ].join("\n"),
    )
    expect(JSON.parse(JSON.stringify(diff))).toMatchObject({
      same: false,
      status: { a: 200, b: 403, same: false },
      headers: { added: [], removed: [], changed: [] },
    })
  })

  it("flags a capped body in the diff and notes it in the text output", () => {
    const capped = diffResponses(
      response({ body: "same-prefix", bodyCapped: true }),
      response({ body: "same-prefix", bodyCapped: true }),
    )
    expect(capped.body.capped).toBe(true)
    expect(renderReplayDiff(capped)).toContain("body capped at 1 MiB; tails not compared")
    expect(diffResponses(response(), response()).body.capped).toBe(false)
  })

  it("escapes terminal control characters in rendered header names and body lines", () => {
    const esc = "\u001b]52;c;BASE64\u0007"
    const diff = diffResponses(
      response({ headers: [{ name: "X-A", value: "1" }], body: "safe" }),
      response({
        headers: [{ name: `X-${esc}`, value: esc }, { name: "X-A", value: "1" }],
        body: `line${esc}tail`,
      }),
    )
    const out = renderReplayDiff(diff)
    expect(out).not.toContain("\u001b")
    expect(out).not.toContain("\u0007")
    expect(out).toContain("\\x1b")
    expect(out).toContain("+ X-\\x1b")
  })
})
