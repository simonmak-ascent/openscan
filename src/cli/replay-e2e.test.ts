/** End-to-end CLI dispatch tests for the `replay` command (`replay send` and `replay diff`). */
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { main, parseArgs } from "../cli.ts"
import { REPLAYS_DIR, REPLAY_FILE, readReplay } from "../core/replay/store.ts"

const scratch: string[] = []
const servers: http.Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-e2e-"))
  scratch.push(dir)
  return dir
}

async function listen(): Promise<{ port: number; url: string }> {
  const server = http.createServer((req, res) => {
    const status = req.url?.startsWith("/deny") ? 403 : 200
    res.writeHead(status, { "content-type": "text/plain" })
    res.end(status === 200 ? "allowed" : "denied")
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return { port, url: `http://127.0.0.1:${port}` }
}

async function runMain(argv: string[], root: string): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const log = vi.spyOn(console, "log").mockImplementation((...parts: unknown[]) => {
    out.push(parts.map(String).join(" "))
  })
  const error = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    err.push(parts.map(String).join(" "))
  })
  try {
    return { code: await main(argv, root), out: out.join("\n"), err: err.join("\n") }
  } finally {
    log.mockRestore()
    error.mockRestore()
  }
}

describe("replay via main()", () => {
  it("sends two requests, diffs them, and writes replay records without touching the run store", async () => {
    const server = await listen()
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "ok.http"), `GET /ok HTTP/1.1\nHost: 127.0.0.1:${server.port}\n`)
    fs.writeFileSync(path.join(root, "deny.http"), `GET /deny HTTP/1.1\nHost: 127.0.0.1:${server.port}\n`)

    const first = await runMain(["replay", "send", "ok.http", "--json"], root)
    expect(first.code).toBe(0)
    const firstRecord = JSON.parse(first.out) as { replayId: string }
    expect(fs.existsSync(path.join(root, REPLAYS_DIR, firstRecord.replayId, REPLAY_FILE))).toBe(true)
    expect(readReplay(root, firstRecord.replayId).request.url).toBe(`${server.url}/ok`)

    const second = await runMain(["replay", "send", "deny.http", "--json"], root)
    expect(second.code).toBe(0)
    const secondRecord = JSON.parse(second.out) as { replayId: string }

    const text = await runMain(["replay", "diff", firstRecord.replayId, secondRecord.replayId], root)
    expect(text.code).toBe(0)
    expect(text.out).toContain("status: 200 -> 403 (changed)")
    const asJson = await runMain(["replay", "diff", firstRecord.replayId, secondRecord.replayId, "--json"], root)
    expect(asJson.code).toBe(0)
    expect((JSON.parse(asJson.out) as { same: boolean }).same).toBe(false)
    expect(fs.existsSync(path.join(root, ".openscan", "runs"))).toBe(false)
  })

  it("exits 1 with a replay: usage line for a missing or unknown subcommand", async () => {
    const root = tempRoot()
    const bare = await runMain(["replay"], root)
    expect(bare.code).toBe(1)
    expect(bare.err).toContain("replay: usage:")
    const unknown = await runMain(["replay", "frobnicate"], root)
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain("replay: usage:")
    expect(await parseArgs(["replay", "send"]).command[1]).toBe("send")
  })
})
