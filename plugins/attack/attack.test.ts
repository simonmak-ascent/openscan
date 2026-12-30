import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { RunContext } from "../../src/core/plugin.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import { loadAttackSpec } from "../../src/core/attack/spec.ts"
import plugin, { attackFingerprint, authzFingerprint } from "./index.ts"

const scratch: string[] = []
const servers: http.Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-attack-plugin-"))
  scratch.push(dir)
  return dir
}

interface Seen {
  url: string
  headers: http.IncomingHttpHeaders
}

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers })
    handler(req, res)
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, seen }
}

function makeCtx(options: {
  url: string
  root: string
  spec: string | Record<string, unknown>
  allowCredentialed?: boolean
}): { ctx: RunContext; traceEvents: { event: string; data?: Record<string, unknown> }[]; evidenceDir: string } {
  const root = options.root
  const specFile = typeof options.spec === "string" ? options.spec : "attack-spec.json"
  if (typeof options.spec !== "string") {
    fs.writeFileSync(path.join(root, specFile), JSON.stringify(options.spec))
  }
  const evidenceDir = path.join(root, "runs", "attack")
  const traceEvents: { event: string; data?: Record<string, unknown> }[] = []
  const ctx: RunContext = {
    runId: "test-run",
    target: { id: "t", kind: "url", url: options.url },
    workDir: path.join(root, "work"),
    evidenceDir,
    log: () => {},
    trace: (event, data) => traceEvents.push({ event, ...(data === undefined ? {} : { data }) }),
    args: [specFile],
    resolvedArgs: [specFile],
    root,
    ...(options.allowCredentialed === undefined ? {} : { allowCredentialed: options.allowCredentialed }),
    signal: new AbortController().signal,
    exec: async () => ({ code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }),
  }
  return { ctx, traceEvents, evidenceDir }
}

function attackSpec(url: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    name: "user enum",
    severity: "high",
    request: { method: "GET", url: `${url}/probe?u=§user§&p=§pass§` },
    payloads: { user: ["a", "b"], pass: ["x", "y"] },
    mode: "cluster-bomb",
    match: { status: [200] },
    ...overrides,
  }
}

describe("attack plugin manifest", () => {
  it("parses with the manifest schema and carries links and valueAdd", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8"),
    ) as Record<string, unknown>
    const manifest = PluginManifestSchema.parse(raw)
    expect(manifest.id).toBe("attack")
    expect(manifest.kind).toBe("code")
    expect(manifest.capabilities).toEqual(["dast"])
    expect(manifest.targets).toEqual(["url"])
    expect(manifest.exclusive).toBe(true)
    expect(manifest.links?.homepage).toMatch(/^https:\/\//)
    expect(manifest.links?.license).toBeTruthy()
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })
})

describe("attack plugin run", () => {
  it("runs a cluster-bomb attack, records the evidence file 0600 and reports one hit finding", async () => {
    const server = await startServer((req, res) => {
      const user = new URL(req.url ?? "/", "http://x").searchParams.get("u")
      res.writeHead(user === "a" ? 200 : 403, { "content-type": "text/plain" })
      res.end(`user=${user ?? ""}`)
    })
    const root = tempDir()
    const { ctx, traceEvents, evidenceDir } = makeCtx({ url: server.url, root, spec: attackSpec(server.url) })
    const findings = await plugin.run(ctx)
    expect(server.seen).toHaveLength(4)
    expect(findings).toHaveLength(2)
    const finding = findings[0]!
    expect(finding.rule).toBe("attack-hit")
    expect(finding.title).toBe("attack: user enum")
    expect(finding.severity).toBe("high")
    expect(finding.url).toBe(`${server.url}/probe?u=§user§&p=§pass§`)
    expect(finding.evidence).toBe("attack/attack-results.json")
    expect(finding.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(finding.fingerprint).toBe(attackFingerprint(loadAttackSpec(path.join(root, "attack-spec.json")), 0))
    expect(findings[1]?.fingerprint).not.toBe(finding.fingerprint)
    expect(finding.message).toContain("request 0")
    expect(finding.message).toContain("user=#0")
    expect(finding.message).toContain("pass=#0")
    const file = path.join(evidenceDir, "attack-results.json")
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    const results = JSON.parse(fs.readFileSync(file, "utf8")) as {
      total: number
      hits: number
      errors: number
      requests: { hit: boolean; status: number; matched: string[] }[]
    }
    expect(results.total).toBe(4)
    expect(results.hits).toBe(2)
    expect(results.errors).toBe(0)
    expect(results.requests[0]?.matched).toEqual(["status"])
    expect(traceEvents.map((entry) => entry.event)).toEqual(["attack-plan", "attack-run"])
  })

  it("refuses an origin mismatch before sending any request", async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(200)
      res.end("ok")
    })
    const root = tempDir()
    const spec = attackSpec("http://127.0.0.1:1", {
      request: { method: "GET", url: "http://127.0.0.1:1/probe?u=§user§&p=§pass§" },
    })
    const { ctx } = makeCtx({ url: server.url, root, spec })
    await expect(plugin.run(ctx)).rejects.toThrow(/origin/)
    expect(server.seen).toHaveLength(0)
  })

  it("gates payload secret references on allowCredentialed and keeps the value out of every artefact", async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end("ok")
    })
    const root = tempDir()
    const secret = "attack-secret-value"
    process.env.ATTACK_TEST_REF = secret
    try {
      const spec = {
        schemaVersion: 1,
        name: "token probe",
        request: { method: "GET", url: `${server.url}/probe`, headers: { "x-token": "§token§" } },
        payloads: { token: ["{env:ATTACK_TEST_REF}"] },
        mode: "pitchfork",
        match: { status: [200] },
      }
      const denied = makeCtx({ url: server.url, root, spec })
      await expect(plugin.run(denied.ctx)).rejects.toThrow(/\{env:ATTACK_TEST_REF\}/)
      expect(server.seen).toHaveLength(0)

      const allowed = makeCtx({ url: server.url, root, spec, allowCredentialed: true })
      const findings = await plugin.run(allowed.ctx)
      expect(server.seen[0]?.headers["x-token"]).toBe(secret)
      expect(findings).toHaveLength(1)
      const evidence = fs.readFileSync(path.join(allowed.evidenceDir, "attack-results.json"), "utf8")
      expect(JSON.stringify(findings)).not.toContain(secret)
      expect(evidence).not.toContain(secret)
      expect(JSON.stringify(allowed.traceEvents)).not.toContain(secret)
      expect(evidence).toContain("{env:ATTACK_TEST_REF}")
    } finally {
      delete process.env.ATTACK_TEST_REF
    }
  })

  it("resolves a relative spec path against ctx.root and refuses a missing or invalid spec", async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(200)
      res.end("ok")
    })
    const root = tempDir()
    const { ctx } = makeCtx({ url: server.url, root, spec: attackSpec(server.url) })
    expect(await plugin.run(ctx)).toHaveLength(4)

    const missing = makeCtx({ url: server.url, root: tempDir(), spec: "nope.json" })
    missing.ctx.args = ["nope.json"]
    await expect(plugin.run(missing.ctx)).rejects.toThrow(/not found/)

    const directory = tempDir()
    fs.writeFileSync(path.join(directory, "bad.json"), "{not json")
    const invalid = makeCtx({ url: server.url, root: directory, spec: "bad.json" })
    await expect(plugin.run(invalid.ctx)).rejects.toThrow(/not valid JSON/)

    const noArg = makeCtx({ url: server.url, root, spec: attackSpec(server.url) })
    noArg.ctx.args = []
    await expect(plugin.run(noArg.ctx)).rejects.toThrow(/needs a spec path/)
  })
})

describe("attack plugin authz mode", () => {
  function authzSpec(url: string): Record<string, unknown> {
    return {
      schemaVersion: 1,
      name: "authz probe",
      severity: "high",
      request: {
        method: "GET",
        url: `${url}/probe?q=§q§`,
        headers: { "X-Role": "admin", "X-Template-Literal": "TEMPLATE-LITERAL-SECRET", Cookie: "session=high" },
      },
      payloads: { q: ["1"] },
      mode: "pitchfork",
      match: { status: [200] },
      authz: { headers: { "x-role": "anon", Cookie: "", Authorization: "Bearer {env:AUTHZ_TEST_TOKEN}", "X-Literal": "AUTHZ-LITERAL-SECRET" } },
    }
  }

  it("reports a bypass finding, the names-only evidence file and the attack-authz trace", async () => {
    const server = await startServer((req, res) => {
      res.writeHead(req.headers["x-role"] === "admin" ? 200 : 200, { "content-type": "text/plain" })
      res.end("same-body-SENTINEL")
    })
    const root = tempDir()
    process.env.AUTHZ_TEST_TOKEN = "RESOLVED-AUTHZ-SECRET"
    try {
      const { ctx, traceEvents, evidenceDir } = makeCtx({
        url: server.url,
        root,
        spec: authzSpec(server.url),
        allowCredentialed: true,
      })
      const findings = await plugin.run(ctx)
      expect(server.seen).toHaveLength(2)
      expect(server.seen[1]?.headers["x-role"]).toBe("anon")
      expect(server.seen[1]?.headers["authorization"]).toBe("Bearer RESOLVED-AUTHZ-SECRET")
      expect(server.seen[1]?.headers["cookie"]).toBeUndefined()
      expect(findings).toHaveLength(1)
      const finding = findings[0]!
      expect(finding.rule).toBe("authz-bypass")
      expect(finding.title).toBe("authz bypass: authz probe")
      expect(finding.severity).toBe("high")
      expect(finding.url).toBe(`${server.url}/probe?q=§q§`)
      expect(finding.evidence).toBe("attack/authz-results.json")
      expect(finding.fingerprint).toMatch(/^[0-9a-f]{64}$/)
      expect(finding.fingerprint).toBe(authzFingerprint(loadAttackSpec(path.join(root, "attack-spec.json")), 0))
      expect(findings.some((entry) => entry.rule === "attack-hit")).toBe(false)
      const file = path.join(evidenceDir, "authz-results.json")
      expect(fs.statSync(file).mode & 0o777).toBe(0o600)
      const text = fs.readFileSync(file, "utf8")
      const results = JSON.parse(text) as {
        total: number
        bypasses: number
        requests: { headerActions: { name: string; action: string }[] }[]
      }
      expect(results.total).toBe(1)
      expect(results.bypasses).toBe(1)
      expect(results.requests[0]?.headerActions).toEqual([
        { name: "Authorization", action: "set" },
        { name: "Cookie", action: "remove" },
        { name: "X-Literal", action: "set" },
        { name: "x-role", action: "set" },
      ])
      for (const sentinel of [
        "RESOLVED-AUTHZ-SECRET",
        "AUTHZ-LITERAL-SECRET",
        "Bearer {env:AUTHZ_TEST_TOKEN}",
        "TEMPLATE-LITERAL-SECRET",
        "session=high",
        "same-body-SENTINEL",
      ]) {
        expect(text).not.toContain(sentinel)
        expect(JSON.stringify(findings)).not.toContain(sentinel)
        expect(JSON.stringify(traceEvents)).not.toContain(sentinel)
      }
      expect(traceEvents.map((entry) => entry.event)).toEqual(["attack-plan", "attack-authz"])
    } finally {
      delete process.env.AUTHZ_TEST_TOKEN
    }
  })

  it("reports nothing when the unprivileged replay is denied and refuses without credentialed consent", async () => {
    const server = await startServer((req, res) => {
      if (req.headers["x-role"] === "admin") {
        res.writeHead(200, { "content-type": "text/plain" })
        res.end("privileged")
      } else {
        res.writeHead(403, { "content-type": "text/plain" })
        res.end("denied")
      }
    })
    const root = tempDir()
    process.env.AUTHZ_TEST_TOKEN = "RESOLVED-AUTHZ-SECRET"
    try {
      const allowed = makeCtx({ url: server.url, root, spec: authzSpec(server.url), allowCredentialed: true })
      expect(await plugin.run(allowed.ctx)).toEqual([])
      const denial = makeCtx({ url: server.url, root: tempDir(), spec: authzSpec(server.url) })
      await expect(plugin.run(denial.ctx)).rejects.toThrow(/\{env:AUTHZ_TEST_TOKEN\}/)
      expect(JSON.stringify(denial.traceEvents)).not.toContain("RESOLVED-AUTHZ-SECRET")
    } finally {
      delete process.env.AUTHZ_TEST_TOKEN
    }
  })
})
