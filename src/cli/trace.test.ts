import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { main } from "../cli.ts"
import { captureConsole } from "./test-helpers.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-trace-cmd-"))
  scratch.push(dir)
  return dir
}

async function capture(argv: string[], root: string): Promise<{ code: number; out: string; err: string }> {
  return captureConsole(() => main(argv, root))
}

describe("trace run id validation", () => {
  it("refuses a traversing id without reading a file outside the run store", async () => {
    const root = tempRoot()
    const outside = path.join(root, "outside")
    fs.mkdirSync(outside)
    fs.writeFileSync(
      path.join(outside, "trace.jsonl"),
      `${JSON.stringify({ seq: 1, at: "2026-12-31T00:00:00.000Z", event: "run-start", plugin: null, data: { leaked: true } })}\n`,
    )
    const got = await capture(["trace", "../../outside"], root)
    expect(got.code).toBe(1)
    expect(got.err).toBe("trace: invalid run id")
    expect(got.out).toBe("")
    expect(got.out).not.toContain("leaked")
  })

  it("still prints the trace of a valid stored run", async () => {
    const root = tempRoot()
    const runDir = path.join(root, ".openscan", "runs", "20261231T000000Z-abcdef")
    fs.mkdirSync(runDir, { recursive: true })
    fs.writeFileSync(
      path.join(runDir, "trace.jsonl"),
      `${JSON.stringify({ seq: 1, at: "2026-12-31T00:00:00.000Z", event: "run-start", plugin: null, data: {} })}\n`,
    )
    const got = await capture(["trace", "20261231T000000Z-abcdef"], root)
    expect(got.code).toBe(0)
    expect(got.out).toContain("run-start")
  })
})
