import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { AddressInfo } from "node:net"
import http from "node:http"
import { request as httpRequest } from "node:http"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { createWebServer } from "./server.ts"
import { CONTENT_TYPES, PUBLIC_FILES } from "./static.ts"

let server: http.Server
let base: string
let root: string

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-web-"))
  const runDir = path.join(root, ".openscan", "runs", "20261215T000000Z-abcdef")
  fs.mkdirSync(path.join(runDir, "lab"), { recursive: true })
  fs.writeFileSync(
    path.join(runDir, "run.json"),
    JSON.stringify({
      runId: "20261215T000000Z-abcdef",
      startedAt: "2026-12-15T00:00:00.000Z",
      finishedAt: "2026-12-15T00:01:00.000Z",
      target: { id: "owasp-lab", kind: "path", path: "/repo/targets/owasp-lab" },
      plugins: [{ id: "lab", version: "0.1.0", manifestSha256: "x", state: "available" }],
    }),
  )
  fs.writeFileSync(
    path.join(runDir, "findings.json"),
    JSON.stringify([
      {
        id: "f1",
        plugin: "lab",
        rule: "A01",
        title: "A01",
        severity: "high",
        message: "confirmed exploit",
        location: { file: "src/server.test.ts", line: 10 },
        owasp: "A01:2025",
        cwe: [],
        evidence: [],
        corroboration: 1,
      },
    ]),
  )
  fs.writeFileSync(path.join(runDir, "lab", "stdout.log"), "raw output")
  fs.writeFileSync(
    path.join(runDir, "trace.jsonl"),
    `${JSON.stringify({ seq: 1, at: "2026-12-15T00:00:00.000Z", event: "run-start", plugin: null, data: {} })}\n`,
  )
  server = createWebServer({ root })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  fs.rmSync(root, { recursive: true, force: true })
})

async function get(requestPath: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(base + requestPath, { headers })
}

describe("the local web server", () => {
  it("serves the UI without the API header", async () => {
    const response = await get("/")
    expect(response.status).toBe(200)
    expect(await response.text()).toContain("<title>OpenScan</title>")
    expect((await get("/api/runs")).status).toBe(403)
  })

  it("sets the CSP and nosniff headers on every response", async () => {
    for (const requestPath of ["/", "/api/runs", "/favicon.svg"]) {
      const response = await get(requestPath)
      expect(response.headers.get("content-security-policy")).toContain("object-src 'none'")
      expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    }
  })

  it("serves a favicon and links it from the UI so the browser does not 404 on /favicon.ico", async () => {
    const icon = await get("/favicon.svg")
    expect(icon.status).toBe(200)
    expect(icon.headers.get("content-type")).toBe("image/svg+xml")
    expect(await icon.text()).toContain("<svg")
    const html = await (await get("/")).text()
    expect(html).toContain('rel="icon"')
    expect(html).toContain("/favicon.svg")
  })

  it("returns a run's trace events under the guard", async () => {
    const runId = "20261215T000000Z-abcdef"
    expect((await get(`/api/runs/${runId}/trace`)).status).toBe(403)
    const response = await get(`/api/runs/${runId}/trace`, { "x-openscan-request": "1" })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { events: { event: string }[] }
    expect(body.events[0]?.event).toBe("run-start")
  })

  it("requires x-openscan-request: 1 on every API route", async () => {
    const denied = await get("/api/runs")
    expect(denied.status).toBe(403)
    expect(((await denied.json()) as { error: string }).error).toContain("x-openscan-request")
    const allowed = await get("/api/runs", { "x-openscan-request": "1" })
    expect(allowed.status).toBe(200)
    const body = (await allowed.json()) as { runs: { runId: string; findings: number }[] }
    expect(body.runs[0]?.runId).toBe("20261215T000000Z-abcdef")
    expect(body.runs[0]?.findings).toBe(1)
  })

  it("refuses a cross-origin caller even with the header", async () => {
    const response = await get("/api/runs", {
      "x-openscan-request": "1",
      origin: "https://evil.example",
    })
    expect(response.status).toBe(403)
    expect(((await response.json()) as { error: string }).error).toContain("cross-origin")
  })

  it("returns a run's findings and evidence listing", async () => {
    const runId = "20261215T000000Z-abcdef"
    const findings = await get(`/api/runs/${runId}/findings`, { "x-openscan-request": "1" })
    expect(((await findings.json()) as { findings: unknown[] }).findings).toHaveLength(1)
    const evidence = await get(`/api/runs/${runId}/evidence`, { "x-openscan-request": "1" })
    expect(((await evidence.json()) as { evidence: { plugin: string }[] }).evidence[0]?.plugin).toBe(
      "lab",
    )
    expect((await get("/api/runs/nope", { "x-openscan-request": "1" })).status).toBe(404)
  })

  it("serves an overview and a sortable findings list", async () => {
    const runId = "20261215T000000Z-abcdef"
    const overview = await get(`/api/runs/${runId}/overview`, { "x-openscan-request": "1" })
    expect(overview.status).toBe(200)
    const overviewBody = (await overview.json()) as { headline: string; changes: unknown }
    expect(overviewBody.headline).toContain("1 finding")
    expect(overviewBody.changes).toEqual({ baseline: false, new: 0, known: 0 })
    expect(
      (await get(`/api/runs/${runId}/findings?sort=severity`, { "x-openscan-request": "1" })).status,
    ).toBe(200)
    const listed = (await (
      await get(`/api/runs/${runId}/findings`, { "x-openscan-request": "1" })
    ).json()) as { findings: { firstSeen?: string }[] }
    // The web report dates findings from the run store exactly like the CLI report.
    expect(listed.findings[0]?.firstSeen).toBe("2026-12-15T00:00:00.000Z")
    expect(
      (await get(`/api/runs/${runId}/findings?sort=bogus`, { "x-openscan-request": "1" })).status,
    ).toBe(400)
  })

  it("serves the PDF report under the guard with its content type and filename", async () => {
    const runId = "20261215T000000Z-abcdef"
    expect((await get(`/api/runs/${runId}/report.pdf`)).status).toBe(403)
    const response = await get(`/api/runs/${runId}/report.pdf`, { "x-openscan-request": "1" })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("application/pdf")
    expect(response.headers.get("content-disposition")).toContain(`openscan-${runId}.pdf`)
    const bytes = Buffer.from(await response.arrayBuffer()).toString("latin1")
    expect(bytes.startsWith("%PDF-1.4")).toBe(true)
    expect(bytes).toContain("OpenScan 1 plugin")
  })

  it("lists plugins and rejects a write", async () => {
    const plugins = await get("/api/plugins", { "x-openscan-request": "1" })
    expect(plugins.status).toBe(200)
    const write = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "x-openscan-request": "1" },
    })
    expect(write.status).toBe(405)
  })

  it("serves the AI review under the guard and keeps it out of the evidence listing", async () => {
    const runId = "20261215T000000Z-abcdef"
    const runDir = path.join(root, ".openscan", "runs", runId)
    const aiDir = path.join(runDir, "ai")
    fs.mkdirSync(aiDir, { recursive: true })
    fs.writeFileSync(path.join(aiDir, "annotations.json"), JSON.stringify({ advisory: true }))
    try {
      expect((await get(`/api/runs/${runId}/ai`)).status).toBe(403)
      const response = await get(`/api/runs/${runId}/ai`, { "x-openscan-request": "1" })
      expect(response.status).toBe(200)
      expect(((await response.json()) as { advisory: boolean }).advisory).toBe(true)
      const evidence = await get(`/api/runs/${runId}/evidence`, { "x-openscan-request": "1" })
      const groups = ((await evidence.json()) as { evidence: { plugin: string }[] }).evidence
      expect(groups.map((group) => group.plugin)).not.toContain("ai")
    } finally {
      fs.rmSync(aiDir, { recursive: true, force: true })
    }
    expect((await get(`/api/runs/${runId}/ai`, { "x-openscan-request": "1" })).status).toBe(404)
  })

  it("serves v1 and v2 AI sidecars in the canonical format", async () => {
    const runId = "20261215T000000Z-abcdef"
    const aiDir = path.join(root, ".openscan", "runs", runId, "ai")
    fs.mkdirSync(aiDir, { recursive: true })
    const v1 = { schemaVersion: 1, advisory: true }
    const v2 = { schemaVersion: 2, advisory: true, promptVersion: "1", rubricVersion: "1" }
    try {
      for (const doc of [v1, v2]) {
        const text = `${JSON.stringify(doc, null, 2)}\n`
        fs.writeFileSync(path.join(aiDir, "annotations.json"), text)
        const response = await get(`/api/runs/${runId}/ai`, { "x-openscan-request": "1" })
        expect(response.status).toBe(200)
        expect(await response.text()).toBe(text)
      }
    } finally {
      fs.rmSync(aiDir, { recursive: true, force: true })
    }
  })

  it("the AI panel renders with textContent only", () => {
    const app = fs.readFileSync(path.join(import.meta.dirname, "public", "app.js"), "utf8")
    expect(app).toContain("loadAi")
    expect(app).toMatch(/await loadAi\(runId\)/)
    expect(app).toContain("/ai`")
    expect(app).not.toContain("innerHTML")
    expect(app).toContain("overview.suppressed")
    expect(app).toContain("overview.outsideDiff")
    const html = fs.readFileSync(path.join(import.meta.dirname, "public", "index.html"), "utf8")
    expect(html).toContain('id="ai"')
  })

  it("keeps serving stored runs when openscan.config.json is malformed", async () => {
    const config = path.join(root, "openscan.config.json")
    fs.writeFileSync(config, "{ not json")
    try {
      const response = await get("/api/runs/20261215T000000Z-abcdef/findings", { "x-openscan-request": "1" })
      expect(response.status).toBe(200)
      expect(((await response.json()) as { findings: unknown[] }).findings).toHaveLength(1)
    } finally {
      fs.rmSync(config, { force: true })
    }
  })

  it("sorts the web PDF findings so tool-status rows do not lead", async () => {
    const runId = "20261215T000002Z-bbbbbb"
    const runDir = path.join(root, ".openscan", "runs", runId)
    fs.mkdirSync(runDir, { recursive: true })
    const common = { location: {}, cwe: [], evidence: [], corroboration: 1 }
    fs.writeFileSync(
      path.join(runDir, "findings.json"),
      JSON.stringify([
        {
          id: "a1",
          plugin: "gobuster",
          rule: "plugin-timeout",
          title: "plugin-timeout",
          severity: "high",
          message: "TOOLSTATUSFIRST",
          ...common,
        },
        {
          id: "a2",
          plugin: "zap-baseline",
          rule: "10038",
          title: "CSP",
          severity: "medium",
          message: "REALFINDINGSECOND",
          ...common,
        },
      ]),
    )
    try {
      const response = await get(`/api/runs/${runId}/report.pdf`, { "x-openscan-request": "1" })
      expect(response.status).toBe(200)
      const text = Buffer.from(await response.arrayBuffer()).toString("latin1")
      const realAt = text.indexOf("REALFINDINGSECOND")
      const toolAt = text.indexOf("TOOLSTATUSFIRST")
      expect(realAt).toBeGreaterThan(-1)
      expect(toolAt).toBeGreaterThan(-1)
      expect(realAt).toBeLessThan(toolAt)
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true })
    }
  })

  it("applies the diff scope recorded in a run", async () => {
    const runId = "20261215T000001Z-aaaaaa"
    const runDir = path.join(root, ".openscan", "runs", runId)
    fs.mkdirSync(runDir, { recursive: true })
    fs.writeFileSync(
      path.join(runDir, "run.json"),
      JSON.stringify({
        runId,
        target: { id: "demo", kind: "path", path: "/repo/target" },
        changedOnly: { range: "HEAD", files: [{ file: "src/a.ts", lines: [[2, 2]] }] },
      }),
    )
    fs.writeFileSync(
      path.join(runDir, "findings.json"),
      JSON.stringify([
        {
          id: "x1",
          plugin: "demo",
          rule: "r1",
          title: "t",
          severity: "high",
          message: "m",
          location: { file: "src/a.ts", line: 1 },
          cwe: [],
          evidence: [],
          corroboration: 1,
        },
      ]),
    )
    try {
      const response = await get(`/api/runs/${runId}/findings`, { "x-openscan-request": "1" })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ findings: [], outsideDiff: 1 })
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true })
    }
  })

  it("answers 400 to a malformed request target", async () => {
    const raw = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = httpRequest(
        { host: "127.0.0.1", port: Number(new URL(base).port), path: "//[", method: "GET" },
        (res) => {
          let body = ""
          res.on("data", (chunk: Buffer) => {
            body += String(chunk)
          })
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }))
        },
      )
      req.on("error", reject)
      req.end()
    })
    expect(raw.status).toBe(400)
    expect(JSON.parse(raw.body)).toEqual({ error: "bad request target" })
  })

  it("answers a generic 500 to an internal error without leaking the error text", async () => {
    const brokenRoot = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-web-broken-"))
    fs.writeFileSync(path.join(brokenRoot, "openscan.config.json"), "{ not json SECRET-CONFIG-MARKER")
    const broken = createWebServer({ root: brokenRoot })
    await new Promise<void>((resolve) => broken.listen(0, "127.0.0.1", resolve))
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const response = await fetch(
        `http://127.0.0.1:${(broken.address() as AddressInfo).port}/api/plugins`,
        { headers: { "x-openscan-request": "1" } },
      )
      expect(response.status).toBe(500)
      const body = await response.text()
      expect(JSON.parse(body)).toEqual({ error: "internal error" })
      expect(body).not.toContain("SECRET-CONFIG-MARKER")
    } finally {
      errorSpy.mockRestore()
      await new Promise<void>((resolve) => broken.close(() => resolve()))
      fs.rmSync(brokenRoot, { recursive: true, force: true })
    }
  })

  it("serves HEAD for static files only and keeps 405 for other non-GET methods", async () => {
    const head = await fetch(`${base}/`, { method: "HEAD" })
    expect(head.status).toBe(200)
    expect(head.headers.get("content-type")).toBe("text/html; charset=utf-8")
    expect(await head.text()).toBe("")
    const missing = await fetch(`${base}/nope`, { method: "HEAD" })
    expect(missing.status).toBe(405)
    const api = await fetch(`${base}/api/runs`, { method: "HEAD", headers: { "x-openscan-request": "1" } })
    expect(api.status).toBe(405)
    const write = await fetch(`${base}/`, { method: "POST" })
    expect(write.status).toBe(405)
  })

  it("serves only the fixed public-file map with explicit content types", () => {
    expect(PUBLIC_FILES["/"]).toBe("index.html")
    expect(PUBLIC_FILES["/app.js"]).toBe("app.js")
    expect(Object.keys(PUBLIC_FILES).every((key) => key.startsWith("/"))).toBe(true)
    expect(CONTENT_TYPES[".html"]).toContain("text/html")
    expect(CONTENT_TYPES[".js"]).toContain("text/javascript")
  })
})
