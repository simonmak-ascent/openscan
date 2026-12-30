/** Shared CLI test fixtures (no `.test.ts` suffix, so vitest does not run it as a suite). */
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { vi } from "vitest"

export interface CapturedRun {
  code: number
  out: string
  err: string
}

/** Run `body` while capturing console.log and console.error lines into `out` and `err`. */
export async function captureConsole(body: () => Promise<number>): Promise<CapturedRun> {
  const out: string[] = []
  const err: string[] = []
  const log = vi.spyOn(console, "log").mockImplementation((...parts: unknown[]) => {
    out.push(parts.map(String).join(" "))
  })
  const error = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    err.push(parts.map(String).join(" "))
  })
  try {
    return { code: await body(), out: out.join("\n"), err: err.join("\n") }
  } finally {
    log.mockRestore()
    error.mockRestore()
  }
}

export interface RecordedExchange {
  url: string
  method: string
  headers: http.IncomingHttpHeaders
  body: string
}

export interface RecordedServer {
  base: string
  port: number
  seen: RecordedExchange[]
  close: () => Promise<void>
}

/** A loopback server that records every request (method, URL, headers, body) and calls `handler`. */
export async function recordedServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
): Promise<RecordedServer> {
  const seen: RecordedExchange[] = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      seen.push({ url: req.url ?? "", method: req.method ?? "", headers: req.headers, body })
      handler(req, res, body)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    seen,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/** Write an authorization record whose host entries are `hosts` (expires 2030). */
export function writeHostScope(root: string, hosts: Record<string, unknown>[]): void {
  fs.writeFileSync(
    path.join(root, "scope.json"),
    JSON.stringify({ schemaVersion: 1, owner: "o", engagement: "e", hosts, expiresAt: "2030-01-01T00:00:00Z" }),
  )
}


/** One high-severity SARIF result from a tool called `demo`. */
export const SARIF_ONE_HIGH = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "demo", rules: [{ id: "r1", shortDescription: { text: "R1" } }] } },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "demo finding" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})

const scratch: string[] = []

/** Remove every directory `workspace()` created; each test file registers this with afterEach. */
export function cleanupWorkspaces(): void {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
}

/** A path target with one command plugin that emits one high SARIF finding and echoes its argv. */
export function workspace(): { root: string; targetDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-commands-"))
  scratch.push(root)
  const targetDir = path.join(root, "target")
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
  const pluginDir = path.join(root, "plugins", "demo")
  fs.mkdirSync(pluginDir, { recursive: true })
  fs.writeFileSync(
    path.join(pluginDir, "plugin.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "demo",
      name: "Demo",
      version: "0.1.0",
      description: "fixture",
      kind: "command",
      capabilities: ["sast"],
      targets: ["path"],
      command: {
        argv: [
          "node",
          "-e",
          `const fs=require('node:fs');fs.writeFileSync(process.argv[1]+'/received.txt',process.argv.slice(2).join('|'));process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`,
          "{target}",
        ],
        parser: "sarif",
      },
    }),
  )
  return { root, targetDir }
}
