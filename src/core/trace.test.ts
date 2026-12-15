import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { TRACE_MAX_STRING, TraceWriter, checkpoint, readTrace } from "./trace.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-trace-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("TraceWriter", () => {
  it("appends one JSON object per line with increasing seq, and reads back", () => {
    const file = path.join(tempDir(), "trace.jsonl")
    const writer = new TraceWriter(file)
    writer.write("run-start", null, { target: "owasp-lab" })
    writer.write("plugin-start", "lab", { kind: "code" })
    writer.write("run-end", null, { findings: 0 })
    writer.close()

    const lines = fs.readFileSync(file, "utf8").trim().split("\n")
    expect(lines).toHaveLength(3)
    expect(lines.every((line) => typeof (JSON.parse(line) as { seq: number }).seq === "number")).toBe(true)

    const events = readTrace(file)
    expect(events.map((event) => event.event)).toEqual(["run-start", "plugin-start", "run-end"])
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3])
    expect(events[1]?.plugin).toBe("lab")
  })

  it("writes mode 0600", () => {
    const file = path.join(tempDir(), "trace.jsonl")
    new TraceWriter(file).close()
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })

  it("caps long strings and never stores raw output wholesale", () => {
    const file = path.join(tempDir(), "trace.jsonl")
    const writer = new TraceWriter(file)
    writer.write("exec", "lab", { stderrTail: "x".repeat(TRACE_MAX_STRING * 2) })
    writer.close()
    const [event] = readTrace(file)
    const value = String(event?.data.stderrTail)
    expect(value.length).toBeLessThanOrEqual(TRACE_MAX_STRING + 1)
    expect(value.endsWith("…")).toBe(true)
  })

  it("names a plugin checkpoint plugin:<name>", () => {
    const file = path.join(tempDir(), "trace.jsonl")
    const writer = new TraceWriter(file)
    checkpoint(writer, "lab", "half-way", { done: 3 })
    writer.close()
    const [event] = readTrace(file)
    expect(event?.event).toBe("plugin-checkpoint")
    expect(event?.data).toEqual({ name: "plugin:half-way", done: 3 })
  })

  it("does not let plugin data overwrite the checkpoint name", () => {
    const file = path.join(tempDir(), "trace.jsonl")
    const writer = new TraceWriter(file)
    checkpoint(writer, "lab", "ev", { name: "evil", ok: true })
    writer.close()
    const [event] = readTrace(file)
    expect(event?.data.name).toBe("plugin:ev")
    expect(event?.data.ok).toBe(true)
  })
})
