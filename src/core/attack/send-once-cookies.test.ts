import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { sendOnce } from "./execute.ts"

const servers: http.Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))))
})

async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return `http://127.0.0.1:${port}/`
}

describe("sendOnce Set-Cookie exposure", () => {
  it("returns each Set-Cookie line as its own setCookies entry in order", async () => {
    const url = await serve((_req, res) => {
      res.setHeader("Set-Cookie", ["a=1; Path=/", "b=2; Path=/; HttpOnly"])
      res.setHeader("Content-Type", "text/plain")
      res.writeHead(200)
      res.end("ok")
    })
    const sent = await sendOnce({ method: "GET", url, headers: {} }, { timeoutMs: 2000 })
    expect(sent.ok).toBe(true)
    if (!sent.ok) return
    expect(sent.setCookies).toEqual(["a=1; Path=/", "b=2; Path=/; HttpOnly"])
    expect(sent.headersText).toContain("a=1")
    expect(sent.headersText).toContain("b=2")
  })

  it("returns one entry for a single cookie and an empty array when there is none", async () => {
    const one = await serve((_req, res) => {
      res.setHeader("Set-Cookie", "session=abc; Path=/")
      res.writeHead(200)
      res.end("ok")
    })
    const single = await sendOnce({ method: "GET", url: one, headers: {} }, { timeoutMs: 2000 })
    expect(single.ok).toBe(true)
    if (single.ok) expect(single.setCookies).toEqual(["session=abc; Path=/"])

    const none = await serve((_req, res) => {
      res.writeHead(200)
      res.end("ok")
    })
    const empty = await sendOnce({ method: "GET", url: none, headers: {} }, { timeoutMs: 2000 })
    expect(empty.ok).toBe(true)
    if (empty.ok) expect(empty.setCookies).toEqual([])
  })

  it("keeps the failed variant free of a cookie array", async () => {
    const sent = await sendOnce(
      { method: "GET", url: "http://127.0.0.1:1/", headers: {} },
      { timeoutMs: 500 },
    )
    expect(sent.ok).toBe(false)
    expect("setCookies" in sent).toBe(false)
  })
})
