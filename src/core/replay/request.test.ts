import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  MAX_REPLAY_FILE_BYTES,
  ReplayRequestError,
  applyReplayEdit,
  collectReplayRefs,
  loadReplayEdit,
  loadReplayRequest,
  parseRawRequest,
  parseReplayEdit,
  replayRefProblem,
  resolveReplayRequest,
} from "./request.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempFile(name: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-request-"))
  scratch.push(dir)
  const file = path.join(dir, name)
  fs.writeFileSync(file, content)
  return file
}

describe("raw request parsing", () => {
  it("parses an origin-form request with Host and drops the transport framing headers", () => {
    const request = parseRawRequest(
      [
        "POST /api/items?x=1 HTTP/1.1",
        "Host: example.test:8080",
        "Content-Type: application/json",
        "Content-Length: 9",
        "Connection: keep-alive",
        "",
        "{\"a\":1}",
      ].join("\r\n"),
    )
    expect(request.method).toBe("POST")
    expect(request.url).toBe("http://example.test:8080/api/items?x=1")
    expect(request.headers).toEqual({ "Content-Type": "application/json" })
    expect(request.body).toBe("{\"a\":1}")
  })

  it("parses an absolute-form https URL, LF line endings and a body after the first blank line", () => {
    const request = parseRawRequest("POST https://example.test/a/b HTTP/1.1\nX-A: 1\n\nline1\nline2\n")
    expect(request.url).toBe("https://example.test/a/b")
    expect(request.headers).toEqual({ "X-A": "1" })
    expect(request.body).toBe("line1\nline2\n")

    const noBody = parseRawRequest("GET /x HTTP/1.1\nHost: h.test\n")
    expect(noBody.url).toBe("http://h.test/x")
    expect(noBody.body).toBeUndefined()
  })

  it("refuses malformed, framing-sensitive and hostile raw requests", () => {
    const bad = [
      "GET / HTTP/1.1\n", // no Host
      "GET * HTTP/1.1\nHost: h\n", // asterisk-form
      "GET example.test:443 HTTP/1.1\nHost: h\n", // authority-form
      "CONNECT h:443 HTTP/1.1\nHost: h\n",
      "TRACE / HTTP/1.1\nHost: h\n",
      "TRACK / HTTP/1.1\nHost: h\n",
      "GET / HTTP/1.1\nHost: h\nBad Name: v\n",
      "GET / HTTP/1.1\nHost: h\nX: v\n  folded\n",
      "GET / HTTP/1.1\nHost: h\nX: a\nx: b\n",
      "POST / HTTP/1.1\nHost: h\nTransfer-Encoding: chunked\n\n0\n",
      "GET / HTTP/1.1\nHost: h\n\nbody",
      "HEAD / HTTP/1.1\nHost: h\n\nbody",
      "not a request line\n",
      "GET / HTTP/1.1\nHost: h\nX: a\0b\n",
      "GET / HTTP/1.1\nHost: h\nX: a\rb\n",
      "GET / HTTP/1.0\nHost: h\n",
    ]
    for (const text of bad) {
      if (text === "GET / HTTP/1.0\nHost: h\n") {
        expect(parseRawRequest(text).method).toBe("GET")
        continue
      }
      expect(() => parseRawRequest(text), text).toThrow(ReplayRequestError)
    }
  })

  it("refuses a request file over 1 MiB and a missing or non-regular file", () => {
    const big = tempFile("big.req", `GET / HTTP/1.1\nHost: h\n\n${"a".repeat(MAX_REPLAY_FILE_BYTES)}`)
    expect(() => loadReplayRequest(big)).toThrow(/larger than/)
    expect(() => loadReplayRequest(path.join(os.tmpdir(), "openscan-no-such-request.req"))).toThrow(
      /not found/,
    )
    const ok = tempFile("ok.req", "GET / HTTP/1.1\nHost: h.test\nX-A: 1\n")
    expect(loadReplayRequest(ok).url).toBe("http://h.test/")
  })

  it("refuses malformed secret references and references in the URL authority", () => {
    expect(() => parseRawRequest("GET /x?q={env:} HTTP/1.1\nHost: h\n")).toThrow(ReplayRequestError)
    expect(() => parseRawRequest("GET / HTTP/1.1\nHost: h\nX-A: {env:bad}\n")).toThrow(ReplayRequestError)
    expect(() => parseRawRequest("POST / HTTP/1.1\nHost: h\n\np={file:}\n")).toThrow(ReplayRequestError)
    expect(() => parseRawRequest("GET http://{env:HOST}/x HTTP/1.1\n")).toThrow(/authority/)
    expect(() => parseRawRequest("GET / HTTP/1.1\nHost: {env:HOST}\n")).toThrow(/authority/)
    expect(() => parseRawRequest("GET http://u:{env:PW}@h.test/x HTTP/1.1\n")).toThrow(/authority/)
    const withRefs = parseRawRequest(
      "POST /app/{env:SEG}?q={env:Q} HTTP/1.1\nHost: h.test\nX-Token: {env:TOKEN}\n\nb={env:BODY}\n",
    )
    expect(withRefs.url).toBe("http://h.test/app/{env:SEG}?q={env:Q}")
    expect(collectReplayRefs(withRefs).map((ref) => ref.raw)).toEqual([
      "{env:SEG}",
      "{env:Q}",
      "{env:TOKEN}",
      "{env:BODY}",
    ])
  })
})

describe("replay edit file", () => {
  const base = {
    method: "GET",
    url: "http://h.test/a?x=1",
    headers: { "X-One": "1", "X-Remove": "bye" },
  }

  it("replaces, adds and removes fields and headers case-insensitively", () => {
    const edit = parseReplayEdit({
      method: "POST",
      url: "http://h.test/b?y=2",
      headers: { "x-one": "two", "X-Remove": null, "X-New": "3" },
      body: "hello",
    })
    const next = applyReplayEdit(base, edit)
    expect(next.method).toBe("POST")
    expect(next.url).toBe("http://h.test/b?y=2")
    expect(next.headers).toEqual({ "x-one": "two", "X-New": "3" })
    expect(next.body).toBe("hello")

    const cleared = applyReplayEdit({ ...base, body: "old" }, parseReplayEdit({ body: null }))
    expect(cleared.body).toBeUndefined()
  })

  it("refuses malformed edits and reserved transport header names", () => {
    const bad = [
      { surprise: true },
      { method: "get" },
      { method: "CONNECT" },
      { headers: { Host: "h" } },
      { headers: { "Content-Length": "1" } },
      { headers: { "X-A": "a\nb" } },
      { headers: { "X-A": "{env:}" } },
      { body: "a\0b" },
      { url: "ftp://h.test/x" },
    ]
    for (const raw of bad) {
      expect(() => parseReplayEdit(raw), JSON.stringify(raw)).toThrow(ReplayRequestError)
    }
    expect(() => applyReplayEdit(base, parseReplayEdit({ url: "http://u:p@h.test/x" }))).toThrow(/credentials/)
    expect(() => applyReplayEdit(base, parseReplayEdit({ url: "http://h.test/x#f" }))).toThrow(/fragment/)
    expect(() => applyReplayEdit(base, parseReplayEdit({ url: "http://{env:H}/x" }))).toThrow(/authority/)
    expect(() => applyReplayEdit(base, parseReplayEdit({ method: "GET", body: "b" }))).toThrow(/body/)
  })

  it("loads an edit file and refuses invalid JSON", () => {
    const good = tempFile("edit.json", JSON.stringify({ headers: { "X-A": "1" } }))
    expect(loadReplayEdit(good)).toEqual({ headers: { "X-A": "1" } })
    const bad = tempFile("bad.json", "{not json")
    expect(() => loadReplayEdit(bad)).toThrow(/not valid JSON/)
    expect(() => loadReplayEdit(path.join(os.tmpdir(), "openscan-no-such-edit.json"))).toThrow(/not found/)
  })
})

describe("replay reference resolution", () => {
  const env = { TOKEN: "resolved-token", OTHER: "kept-literal" }
  const root = "/tmp"

  it("resolves URL, header and body references once and never re-expands a resolved value", () => {
    const request = {
      method: "POST",
      url: "http://h.test/app/x?q={env:TOKEN}",
      headers: { "X-Token": "Bearer {env:TOKEN}" },
      body: "a={env:LOOKALIKE}\nb={env:TOKEN}",
    }
    const wire = resolveReplayRequest(request, { env: { ...env, LOOKALIKE: "{env:TOKEN}" }, root })
    expect(wire.url).toBe("http://h.test/app/x?q=resolved-token")
    expect(wire.headers).toEqual({ "X-Token": "Bearer resolved-token" })
    expect(wire.body).toBe("a={env:TOKEN}\nb=resolved-token")
  })

  it("refuses control characters in resolved URL or header values naming the field only", () => {
    const request = { method: "GET", url: "http://h.test/?q={env:BAD}", headers: { "X-T": "{env:BAD}" } }
    for (const bad of ["a\nb", "a\rb", "a\0b"]) {
      try {
        resolveReplayRequest({ method: "GET", url: "http://h.test/?q=1", headers: { "X-T": "{env:BAD}" } }, { env: { BAD: bad }, root })
        expect.unreachable("expected ReplayRequestError")
      } catch (error) {
        expect(error).toBeInstanceOf(ReplayRequestError)
        expect((error as Error).message).toContain("X-T")
        expect((error as Error).message).not.toContain(bad.replace(/\n/g, "n"))
      }
    }
    expect(() => resolveReplayRequest(request, { env: { BAD: "x\ny" }, root })).toThrow(/URL/)
    expect(() => resolveReplayRequest(request, { env: { BAD: "x\ny" }, root })).not.toThrow(/x/)
    // Body newlines are allowed.
    const body = resolveReplayRequest(
      { method: "POST", url: "http://h.test/", headers: {}, body: "{env:MULTI}" },
      { env: { MULTI: "a\nb" }, root },
    )
    expect(body.body).toBe("a\nb")
  })

  it("validates the resolved URL scheme and reports unresolved references per field", () => {
    expect(() =>
      resolveReplayRequest({ method: "GET", url: "{env:TARGET}", headers: {} }, { env: { TARGET: "ftp://x/" }, root }),
    ).toThrow(/http\(s\)/)
    expect(() =>
      resolveReplayRequest({ method: "GET", url: "http://h.test/{env:X}", headers: {} }, { env: { X: "../admin" }, root }),
    ).not.toThrow()
    const request = { method: "GET", url: "http://h.test/?q={env:MISSING}", headers: { "X-A": "{env:MISSING}" } }
    expect(replayRefProblem(request, { env: {}, root })).toContain("{env:MISSING}")
    expect(replayRefProblem(request, { env: { MISSING: "v" }, root })).toBeUndefined()
    expect(() => resolveReplayRequest(request, { env: {}, root })).toThrow(/\{env:MISSING\}/)
  })

  it("passes a ref-free field over 8192 characters through unchanged (the secret cap is per reference field)", () => {
    const big = "x".repeat(10_000)
    const wire = resolveReplayRequest(
      { method: "POST", url: "http://h.test/", headers: { "X-Big": big }, body: big },
      { env: {}, root },
    )
    expect(wire.body).toBe(big)
    expect(wire.headers["X-Big"]).toBe(big)
  })
})
