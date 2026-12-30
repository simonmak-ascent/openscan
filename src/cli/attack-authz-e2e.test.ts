/** End-to-end CLI cases for the attack plugin's optional `authz` block (authorization replay). */
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import { scan } from "./scan-command.ts"

const scratch: string[] = []
const servers: http.Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-attack-authz-cli-"))
  scratch.push(dir)
  return dir
}

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ url: string; seen: { url: string; headers: http.IncomingHttpHeaders }[] }> {
  const seen: { url: string; headers: http.IncomingHttpHeaders }[] = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers })
    handler(req, res)
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, seen }
}

function writeAuthzSpec(root: string, url: string): void {
  const spec = {
    schemaVersion: 1,
    name: "authz probe",
    severity: "high",
    request: {
      method: "GET",
      url: `${url}/probe?q=§q§`,
      headers: {
        "X-Role": "admin",
        "X-Template-Literal": "TEMPLATE-LITERAL-SECRET",
        Cookie: "session=high",
      },
    },
    payloads: { q: ["1"] },
    mode: "pitchfork",
    match: { status: [200] },
    authz: { headers: { "x-role": "anon", Cookie: "", Authorization: "Bearer {env:AUTHZ_E2E_TOKEN}", "X-Literal": "AUTHZ-LITERAL-SECRET" } },
  }
  fs.writeFileSync(path.join(root, "attack-authz-spec.json"), JSON.stringify(spec))
}

async function scanCli(root: string, argv: string[]): Promise<{ code: number; err: string }> {
  const lines: string[] = []
  const spy = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => lines.push(parts.join(" ")))
  const code = await scan(parseArgs(argv), root)
  spy.mockRestore()
  return { code, err: lines.join("\n") }
}

function runsOf(root: string): string[] {
  const dir = path.join(root, ".openscan", "runs")
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
}

function argvFor(target: string, extra: string[] = []): string[] {
  return [
    "--target", target, "--plugin", "attack", "--attack-spec", "attack-authz-spec.json",
    "--allow-active", "--allow-credentialed", ...extra,
  ]
}

describe("attack authz via the CLI", () => {
  it("reports a bypass finding with the 0600 evidence file and attack-authz trace, keeping secrets out", async () => {
    const server = await startServer((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end(req.headers["x-role"] === "admin" ? "SENTINEL-BODY-TEXT" : "SENTINEL-BODY-TEXT")
    })
    const root = tempRoot()
    writeAuthzSpec(root, server.url)
    process.env.AUTHZ_E2E_TOKEN = "E2E-RESOLVED-SECRET"
    try {
      const out = path.join(root, "out.json")
      const res = await scanCli(root, [...argvFor(`${server.url}/probe`), "--format", "json", "--output", out])
      expect(res.code).toBe(0)
      const report = JSON.parse(fs.readFileSync(out, "utf8")) as {
        findings: { rule: string; severity: string; location: { url?: string } }[]
        runId: string
      }
      expect(report.findings).toHaveLength(1)
      expect(report.findings[0]?.rule).toBe("authz-bypass")
      expect(report.findings[0]?.severity).toBe("high")
      expect(report.findings[0]?.location.url).toBe(`${server.url}/probe?q=§q§`)
      expect(server.seen).toHaveLength(2)
      expect(server.seen[1]?.headers["x-role"]).toBe("anon")
      expect(server.seen[1]?.headers["authorization"]).toBe("Bearer E2E-RESOLVED-SECRET")
      expect(server.seen[1]?.headers["cookie"]).toBeUndefined()
      const runDir = path.join(root, ".openscan", "runs", report.runId)
      const evidence = path.join(runDir, "attack", "authz-results.json")
      expect(fs.statSync(evidence).mode & 0o777).toBe(0o600)
      const trace = fs.readFileSync(path.join(runDir, "trace.jsonl"), "utf8")
      expect(trace).toContain("plugin:attack-authz")
      const artefacts = [
        fs.readFileSync(out, "utf8"),
        fs.readFileSync(path.join(runDir, "findings.json"), "utf8"),
        fs.readFileSync(path.join(runDir, "run.json"), "utf8"),
        trace,
        fs.readFileSync(evidence, "utf8"),
      ].join("\n")
      for (const sentinel of [
        "E2E-RESOLVED-SECRET",
        "AUTHZ-LITERAL-SECRET",
        "Bearer {env:AUTHZ_E2E_TOKEN}",
        "TEMPLATE-LITERAL-SECRET",
        "SENTINEL-BODY-TEXT",
        "session=high",
      ]) {
        expect(artefacts).not.toContain(sentinel)
      }
    } finally {
      delete process.env.AUTHZ_E2E_TOKEN
    }
  })

  it("refuses without --allow-credentialed and leaves no run directory", async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(200)
      res.end("ok")
    })
    const root = tempRoot()
    writeAuthzSpec(root, server.url)
    process.env.AUTHZ_E2E_TOKEN = "E2E-RESOLVED-SECRET"
    try {
      const res = await scanCli(root, [
        "--target", `${server.url}/probe`, "--plugin", "attack", "--attack-spec", "attack-authz-spec.json",
        "--allow-active", "--format", "json", "--output", path.join(root, "out.json"),
      ])
      expect(res.code).toBe(1)
      expect(res.err).toContain("--allow-credentialed")
      expect(runsOf(root)).toEqual([])
      expect(server.seen).toHaveLength(0)
    } finally {
      delete process.env.AUTHZ_E2E_TOKEN
    }
  })

  it("reports no finding when the unprivileged replay is denied", async () => {
    const server = await startServer((req, res) => {
      if (req.headers["x-role"] === "admin") {
        res.writeHead(200)
        res.end("privileged")
      } else {
        res.writeHead(403)
        res.end("denied")
      }
    })
    const root = tempRoot()
    writeAuthzSpec(root, server.url)
    process.env.AUTHZ_E2E_TOKEN = "E2E-RESOLVED-SECRET"
    try {
      const out = path.join(root, "out.json")
      const res = await scanCli(root, [...argvFor(`${server.url}/probe`), "--format", "json", "--output", out])
      expect(res.code).toBe(0)
      expect((JSON.parse(fs.readFileSync(out, "utf8")) as { findings: unknown[] }).findings).toHaveLength(0)
      const evidence = path.join(root, ".openscan", "runs", runsOf(root)[0]!, "attack", "authz-results.json")
      const results = JSON.parse(fs.readFileSync(evidence, "utf8")) as { bypasses: number; total: number }
      expect(results.total).toBe(1)
      expect(results.bypasses).toBe(0)
    } finally {
      delete process.env.AUTHZ_E2E_TOKEN
    }
  })
})
