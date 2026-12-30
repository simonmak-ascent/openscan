/** End-to-end CLI cases for the `attack` plugin (`--attack-spec`, config/policy spec, retest, report). */
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { parseArgs } from "../core/args.ts"
import { main } from "../cli.ts"
import { retest } from "./retest-command.ts"
import { scan } from "./scan-command.ts"

const scratch: string[] = []
const servers: http.Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-attack-cli-"))
  scratch.push(dir)
  return dir
}

async function startServer(): Promise<{ url: string; seen: { url: string; headers: http.IncomingHttpHeaders }[]; hits: () => number }> {
  const seen: { url: string; headers: http.IncomingHttpHeaders }[] = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers })
    const q = new URL(req.url ?? "/", "http://x").searchParams.get("q")
    res.writeHead(q === "hit" ? 200 : 403, { "content-type": "text/plain" })
    res.end(q === "hit" ? "yes" : "no")
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, seen, hits: () => seen.length }
}

function writeSpec(root: string, url: string, overrides: Record<string, unknown> = {}): void {
  const spec = {
    schemaVersion: 1,
    name: "query probe",
    severity: "high",
    request: { method: "GET", url: `${url}/probe?q=§q§` },
    payloads: { q: ["miss", "hit"] },
    mode: "pitchfork",
    match: { status: [200] },
    ...overrides,
  }
  fs.writeFileSync(path.join(root, "attack-spec.json"), JSON.stringify(spec))
}

async function run(fn: () => Promise<number>): Promise<{ code: number; err: string }> {
  const lines: string[] = []
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "))
  })
  try {
    return { code: await fn(), err: lines.join("\n") }
  } finally {
    spy.mockRestore()
  }
}

function runsOf(root: string): string[] {
  const dir = path.join(root, ".openscan", "runs")
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
}

describe("attack via the CLI", () => {
  it("runs the attack, reports the hit and writes the evidence file and trace checkpoints", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeSpec(root, server.url)
    const out = path.join(root, "out.json")
    const res = await run(() =>
      scan(
        parseArgs([
          "--target", `${server.url}/probe`, "--plugin", "attack", "--attack-spec", "attack-spec.json",
          "--allow-active", "--format", "json", "--output", out,
        ]),
        root,
      ),
    )
    expect(res.code).toBe(0)
    const report = JSON.parse(fs.readFileSync(out, "utf8")) as {
      findings: { rule: string; severity: string; location: { url?: string } }[]
      runId: string
    }
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]?.rule).toBe("attack-hit")
    expect(report.findings[0]?.severity).toBe("high")
    expect(report.findings[0]?.location.url).toBe(`${server.url}/probe?q=§q§`)
    const runDir = path.join(root, ".openscan", "runs", report.runId)
    const evidence = path.join(runDir, "attack", "attack-results.json")
    expect(fs.statSync(evidence).mode & 0o777).toBe(0o600)
    const trace = fs.readFileSync(path.join(runDir, "trace.jsonl"), "utf8")
    expect(trace).toContain("plugin:attack-plan")
    expect(trace).toContain("plugin:attack-run")
    const runJson = fs.readFileSync(path.join(runDir, "run.json"), "utf8")
    expect(runJson).toContain("attack-spec.json")
  })

  it("refuses without --allow-active, remote without --allow-remote, a path target and no attack plugin", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeSpec(root, server.url)
    const common = ["--target", `${server.url}/probe`, "--plugin", "attack", "--attack-spec", "attack-spec.json"]
    const inactive = await run(() => scan(parseArgs(common), root))
    expect(inactive.code).toBe(1)
    expect(inactive.err).toContain("--allow-active")

    await expect(
      scan(parseArgs(["--target", "https://example.com/", "--plugin", "attack", "--attack-spec", "attack-spec.json", "--allow-active"]), root),
    ).rejects.toThrow(/--allow-remote/)

    fs.mkdirSync(path.join(root, "target"))
    fs.writeFileSync(path.join(root, "target", "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
    fs.mkdirSync(path.join(root, "plugins", "path-demo"), { recursive: true })
    fs.writeFileSync(
      path.join(root, "plugins", "path-demo", "plugin.json"),
      JSON.stringify({
        schemaVersion: 1, id: "path-demo", name: "Path demo", version: "0.1.0", description: "fixture",
        kind: "command", capabilities: ["sast"], targets: ["path"],
        command: { argv: ["node", "-e", "process.stdout.write(JSON.stringify({version:'2.1.0',runs:[]}))"], parser: "sarif" },
      }),
    )
    fs.writeFileSync(path.join(root, "openscan.config.json"), JSON.stringify({ plugins: { enable: ["path-demo", "attack"] } }))
    const pathTarget = await run(() => scan(parseArgs(["--target", path.join(root, "target"), "--attack-spec", "attack-spec.json", "--allow-active"]), root))
    expect(pathTarget.code).toBe(1)
    expect(pathTarget.err).toContain("needs a URL target")

    fs.mkdirSync(path.join(root, "plugins", "web-demo"), { recursive: true })
    fs.writeFileSync(
      path.join(root, "plugins", "web-demo", "plugin.json"),
      JSON.stringify({
        schemaVersion: 1, id: "web-demo", name: "Web demo", version: "0.1.0", description: "fixture",
        kind: "command", capabilities: ["sast"], targets: ["url"],
        command: { argv: ["node", "-e", "process.stdout.write(JSON.stringify({version:'2.1.0',runs:[]}))", "{target}"], parser: "sarif" },
      }),
    )
    fs.writeFileSync(path.join(root, "openscan.config.json"), JSON.stringify({ plugins: { enable: ["web-demo"] } }))
    const noPlugin = await run(() => scan(parseArgs(["--target", `${server.url}/probe`, "--attack-spec", "attack-spec.json", "--allow-active"]), root))
    expect(noPlugin.code).toBe(1)
    expect(noPlugin.err).toContain("attack plugin enabled")
  })

  it("accepts a config-supplied and a policy-supplied relative spec", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeSpec(root, server.url)
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { enable: ["attack"], args: { attack: ["attack-spec.json"] } } }),
    )
    const out = path.join(root, "config.json")
    const fromConfig = await run(() => scan(parseArgs(["--target", `${server.url}/probe`, "--allow-active", "--format", "json", "--output", out]), root))
    expect(fromConfig.code).toBe(0)
    expect(JSON.parse(fs.readFileSync(out, "utf8")).findings).toHaveLength(1)

    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        policies: {
          "dast-attack": { enable: ["attack"], args: { attack: ["attack-spec.json"] }, safety: { allowActive: true } },
        },
      }),
    )
    const out2 = path.join(root, "policy.json")
    const fromPolicy = await run(() => scan(parseArgs(["--target", `${server.url}/probe`, "--policy", "dast-attack", "--format", "json", "--output", out2]), root))
    expect(fromPolicy.code).toBe(0)
    expect(JSON.parse(fs.readFileSync(out2, "utf8")).findings).toHaveLength(1)
  })

  it("gates payload secret references on --allow-credentialed through the CLI", async () => {
    const server = await startServer()
    const root = tempRoot()
    const secret = "cli-attack-secret"
    process.env.OPENSCAN_ATTACK_E2E = secret
    try {
      writeSpec(root, server.url, {
        request: { method: "GET", url: `${server.url}/probe`, headers: { "x-token": "§q§" } },
        payloads: { q: ["{env:OPENSCAN_ATTACK_E2E}"] },
        mode: "pitchfork",
        match: { status: [200] },
      })
      const base = ["--target", `${server.url}/probe`, "--plugin", "attack", "--attack-spec", "attack-spec.json", "--allow-active", "--format", "json"]
      const denied = await run(() => scan(parseArgs([...base, "--output", path.join(root, "denied.json")]), root))
      expect(denied.code).toBe(1)
      expect(denied.err).toContain("--allow-credentialed")
      expect(runsOf(root)).toEqual([])

      const out = path.join(root, "allowed.json")
      const allowed = await run(() =>
        scan(parseArgs([...base, "--allow-credentialed", "--output", out]), root),
      )
      expect(allowed.code).toBe(0)
      expect(server.seen.some((entry) => entry.headers["x-token"] === secret)).toBe(true)
      const runDir = path.join(root, ".openscan", "runs", runsOf(root)[0]!)
      expect(fs.readFileSync(path.join(runDir, "run.json"), "utf8")).not.toContain(secret)
      expect(fs.readFileSync(path.join(runDir, "trace.jsonl"), "utf8")).not.toContain(secret)
      expect(fs.readFileSync(path.join(runDir, "attack", "attack-results.json"), "utf8")).not.toContain(secret)
    } finally {
      delete process.env.OPENSCAN_ATTACK_E2E
    }
  })

  it("retest forwards --attack-spec and replays the attack", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeSpec(root, server.url)
    const first = await run(() =>
      scan(
        parseArgs([
          "--target", `${server.url}/probe`, "--plugin", "attack", "--attack-spec", "attack-spec.json",
          "--allow-active", "--format", "json", "--output", path.join(root, "first.json"),
        ]),
        root,
      ),
    )
    expect(first.code).toBe(0)
    const [runId] = runsOf(root)
    const again = await run(() =>
      retest(
        parseArgs(["retest", runId!, "--attack-spec", "attack-spec.json", "--allow-active", "--format", "json", "--output", path.join(root, "again.json")]),
        root,
      ),
    )
    expect(again.code).toBe(0)
    expect(runsOf(root)).toHaveLength(2)
    expect(fs.existsSync(path.join(root, "again.json"))).toBe(true)
  })

  it("refuses an attack template outside the authorization record before any request", async () => {
    const root = tempRoot()
    fs.writeFileSync(
      path.join(root, "attack-spec.json"),
      JSON.stringify({
        schemaVersion: 1, name: "scoped", request: { method: "GET", url: "https://example.com/admin/probe?q=§q§" },
        payloads: { q: ["hit"] }, mode: "pitchfork", match: { status: [200] },
      }),
    )
    fs.writeFileSync(
      path.join(root, "scope.json"),
      JSON.stringify({ schemaVersion: 1, owner: "o", engagement: "e", hosts: [{ host: "example.com", pathPrefixes: ["/app"] }], expiresAt: "2030-01-01T00:00:00Z" }),
    )
    const res = await run(() =>
      scan(
        parseArgs([
          "--target", "https://example.com/app/x", "--plugin", "attack", "--attack-spec", "attack-spec.json",
          "--allow-active", "--allow-remote", "--authorization", "scope.json",
        ]),
        root,
      ),
    )
    expect(res.code).toBe(1)
    expect(res.err).toContain("attack template out of scope")
    expect(runsOf(root)).toEqual([])
  })

  it("report forwards --attack-spec and fails a row whose target origin differs", async () => {
    const server = await startServer()
    const root = tempRoot()
    writeSpec(root, server.url)
    const targets = path.join(root, "targets.txt")
    fs.writeFileSync(targets, `${server.url}/probe\nhttp://127.0.0.1:1/\n`)
    const outDir = path.join(root, "reports")
    const res = await run(() =>
      main(
        [
          "report", "--targets", targets, "--plugin", "attack", "--attack-spec", "attack-spec.json",
          "--allow-active", "--keep-going", "--output-dir", outDir,
        ],
        root,
      ),
    )
    expect(res.code).toBe(1)
    const index = JSON.parse(fs.readFileSync(path.join(outDir, "index.json"), "utf8")) as {
      failed: number
      rows: { exitCode: number }[]
    }
    expect(index.rows.map((row) => row.exitCode).sort()).toEqual([0, 1])
    expect(index.failed).toBe(1)
  })
})
