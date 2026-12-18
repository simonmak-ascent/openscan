import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { main } from "./cli.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-cli-perf-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function workspace(): { root: string; targetDir: string } {
  const root = tempDir()
  const targetDir = path.join(root, "targets", "demo")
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
        argv: ["node", "-e", "process.stdout.write(JSON.stringify({version:'2.1.0',runs:[]}))", "{target}"],
        parser: "sarif",
      },
    }),
  )
  return { root, targetDir }
}

async function withError(run: () => Promise<number>): Promise<{ code: number; err: string }> {
  const lines: string[] = []
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "))
  })
  try {
    return { code: await run(), err: lines.join("\n") }
  } finally {
    spy.mockRestore()
  }
}

describe("--max-duration", () => {
  it("accepts a non-negative integer and rejects anything else", async () => {
    const { root, targetDir } = workspace()
    const bad = await withError(() =>
      main(["scan", "--target", targetDir, "--plugin", "demo", "--max-duration", "abc"], root),
    )
    expect(bad.code).toBe(1)
    expect(bad.err).toMatch(/non-negative integer/)
    const negative = await withError(() =>
      main(["scan", "--target", targetDir, "--plugin", "demo", "--max-duration", "-1"], root),
    )
    expect(negative.code).toBe(1)
    await expect(
      main(["scan", "--target", targetDir, "--plugin", "demo", "--max-duration", "0"], root),
    ).resolves.toBe(0)
  })

  it("is documented in the help", async () => {
    const lines: string[] = []
    const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "))
    })
    try {
      await main(["help"], tempDir())
    } finally {
      spy.mockRestore()
    }
    expect(lines.join("\n")).toContain("--max-duration")
  })
})
