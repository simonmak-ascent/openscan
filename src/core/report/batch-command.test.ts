import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { last, parseArgs } from "../args.ts"
import { main } from "../../cli.ts"
import { reportCommand } from "./batch-command.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-batch-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function workspace(): { root: string; targetsFile: string } {
  const root = tempDir()
  fs.cpSync(path.join(import.meta.dirname, "..", "..", "bench", "fixtures", "sleep"), path.join(root, "plugins", "bench-sleep"), { recursive: true })
  fs.writeFileSync(path.join(root, "openscan.config.json"), JSON.stringify({ scan: { keepRuns: 1 } }))
  const targetsFile = path.join(root, "targets.txt")
  fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\nhttp://127.0.0.1:2/\nhttp://127.0.0.1:3/\nhttp://127.0.0.1:4/\n")
  return { root, targetsFile }
}

async function capture(run: () => Promise<number>): Promise<{ code: number; err: string }> {
  const lines: string[] = []
  const error = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "))
  })
  try {
    return { code: await run(), err: lines.join("\n") }
  } finally {
    error.mockRestore()
  }
}

describe("target concurrency", () => {
  it("rejects a non-positive width", async () => {
    const { root, targetsFile } = workspace()
    const { code, err } = await capture(() =>
      main(["report", "--targets", targetsFile, "--plugin", "bench-sleep", "--target-concurrency", "0"], root),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/positive integer/)
  })

  it("runs four targets concurrently and prunes once after the pool", async () => {
    const { root, targetsFile } = workspace()
    const outDir = path.join(root, "reports")
    const { code } = await capture(() =>
      main(
        ["report", "--targets", targetsFile, "--plugin", "bench-sleep", "--target-concurrency", "4", "--output-dir", outDir],
        root,
      ),
    )
    expect(code).toBe(0)
    const index = JSON.parse(fs.readFileSync(path.join(outDir, "index.json"), "utf8")) as {
      targets: number
      failed: number
      rows: { runId?: string; exitCode: number }[]
    }
    expect(index.targets).toBe(4)
    expect(index.failed).toBe(0)
    const runIds = index.rows.map((row) => row.runId)
    expect(new Set(runIds).size).toBe(4)
    expect(fs.readdirSync(path.join(root, ".openscan", "runs"))).toHaveLength(1)
  })
})

describe("reportCommand unit", () => {
  it("keeps rows in input order and defers pruning past width 1", async () => {
    const root = tempDir()
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\nhttp://127.0.0.1:2/\n")
    const runsDir = path.join(root, ".openscan", "runs", "20260101T000000Z-aaaaaa")
    fs.mkdirSync(runsDir, { recursive: true })
    fs.writeFileSync(path.join(runsDir, "run.json"), JSON.stringify({ startedAt: "2026-01-01T00:00:00.000Z" }))
    const cacheDir = path.join(root, ".openscan", "cache")
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, "old.json"), JSON.stringify({ key: "old", stdout: "x", bytes: 1, at: 1 }))
    const seen: (string | undefined)[] = []
    const calls: (string | undefined)[] = []
    const budgets: (string | undefined)[] = []
    const code = await reportCommand(
      parseArgs([
        "--targets", targetsFile, "--target-concurrency", "2", "--max-duration", "250",
        "--output-dir", path.join(root, "out"),
      ]),
      root,
      {
        scan: async (args, _root, internal) => {
          calls.push(internal?.deferPrune === true ? "deferred" : "immediate")
          budgets.push(last(args, "max-duration"))
          seen.push(`t${seen.length}`)
          return 0
        },
      },
    )
    expect(code).toBe(0)
    expect(seen).toEqual(["t0", "t1"])
    expect(calls).toEqual(["deferred", "deferred"])
    expect(budgets).toEqual(["250", "250"])
    // The per-target scans deferred pruning; the drain still drops cache entries older than the runs.
    expect(fs.existsSync(path.join(cacheDir, "old.json"))).toBe(false)
  })
})
  it("refuses a symlinked reports directory inside a real .openscan", async () => {
    const outside = tempDir()
    const root = tempDir()
    fs.mkdirSync(path.join(root, ".openscan"))
    fs.symlinkSync(outside, path.join(root, ".openscan", "reports"))
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
    const code = await reportCommand(parseArgs(["--targets", targetsFile]), root, { scan: async () => 0 })
    expect(code).toBe(1)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it("refuses a default output directory under a symlinked .openscan", async () => {
    const outside = tempDir()
    const root = tempDir()
    fs.symlinkSync(outside, path.join(root, ".openscan"))
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
    const code = await reportCommand(parseArgs(["--targets", targetsFile]), root, { scan: async () => 0 })
    expect(code).toBe(1)
    expect(fs.readdirSync(outside)).toEqual([])
  })

it("does not follow a symlink planted at a report file name", async () => {
  const outside = tempDir()
  const root = tempDir()
  const outDir = path.join(root, ".openscan", "reports", "fixed")
  fs.mkdirSync(outDir, { recursive: true })
  const victim = path.join(outside, "victim.json")
  fs.writeFileSync(victim, "untouched")
  fs.symlinkSync(victim, path.join(outDir, "index.json"))
  const targetsFile = path.join(root, "targets.txt")
  fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
  await expect(
    reportCommand(parseArgs(["--targets", targetsFile, "--output-dir", outDir]), root, { scan: async () => 0 }),
  ).rejects.toThrow()
  expect(fs.readFileSync(victim, "utf8")).toBe("untouched")
})

it("refuses a symlinked ancestor of an explicit output directory inside the root", async () => {
  const outside = tempDir()
  const root = tempDir()
  fs.symlinkSync(outside, path.join(root, "reports"))
  const targetsFile = path.join(root, "targets.txt")
  fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
  const code = await reportCommand(
    parseArgs(["--targets", targetsFile, "--output-dir", path.join(root, "reports", "x")]),
    root,
    { scan: async () => 0 },
  )
  expect(code).toBe(1)
  expect(fs.readdirSync(outside)).toEqual([])
})

it("allows an operator-chosen output directory behind a symlink outside the root", async () => {
  const real = tempDir()
  const parent = tempDir()
  fs.symlinkSync(real, path.join(parent, "reports"))
  const root = tempDir()
  const targetsFile = path.join(root, "targets.txt")
  fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
  const code = await reportCommand(
    parseArgs(["--targets", targetsFile, "--output-dir", path.join(parent, "reports", "x")]),
    root,
    { scan: async () => 0 },
  )
  expect(code).toBe(0)
  expect(fs.existsSync(path.join(real, "x", "index.json"))).toBe(true)
})

describe("attack spec pass-through", () => {
  it("forwards --attack-spec to each per-target scan", async () => {
    const root = tempDir()
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\nhttp://127.0.0.1:2/\n")
    const seen: (string | undefined)[] = []
    const code = await reportCommand(
      parseArgs([
        "--targets", targetsFile, "--plugin", "attack", "--attack-spec", "spec.json", "--allow-active",
        "--output-dir", path.join(root, "out"),
      ]),
      root,
      {
        scan: async (args) => {
          seen.push(last(args, "attack-spec"))
          return 0
        },
      },
    )
    expect(code).toBe(0)
    expect(seen).toEqual(["spec.json", "spec.json"])
  })
})

describe("SARIF for report --targets", () => {
  it("carries only the suppressed count and no suppression results", async () => {
    const root = tempDir()
    const targetsFile = path.join(root, "targets.txt")
    fs.writeFileSync(targetsFile, "http://127.0.0.1:1/\n")
    const outDir = path.join(root, "out")
    const report = {
      runId: "20261231T000000Z-aaaaaa",
      target: { id: "t", kind: "url", url: "http://127.0.0.1:1/" },
      summary: { total: 1, bySeverity: { high: 1 }, suppressed: 1, outsideDiff: 0 },
      tools: [],
      findings: [
        {
          id: "a".repeat(64),
          plugin: "demo",
          rule: "r1",
          title: "one",
          message: "one",
          severity: "high",
          location: { file: "a.ts", line: 1 },
          cwe: [],
          evidence: [],
          corroboration: 1,
        },
      ],
    }
    const { code } = await capture(() =>
      reportCommand(
        parseArgs(["--targets", targetsFile, "--format", "sarif", "--output-dir", outDir]),
        root,
        {
          scan: async (scanArgs) => {
            fs.writeFileSync(last(scanArgs, "output")!, JSON.stringify(report))
            const traceDir = path.join(root, ".openscan", "runs", report.runId)
            fs.mkdirSync(traceDir, { recursive: true })
            fs.writeFileSync(path.join(traceDir, "trace.jsonl"), "")
            return 0
          },
        },
      ),
    )
    expect(code).toBe(0)
    const sarifFile = fs.readdirSync(outDir).find((name) => name.endsWith(".sarif.json"))
    expect(sarifFile).toBeDefined()
    const sarif = JSON.parse(fs.readFileSync(path.join(outDir, sarifFile!), "utf8")) as {
      runs: { properties: { suppressed: number }; results: { ruleId: string; suppressions?: unknown[] }[] }[]
    }
    expect(sarif.runs[0]?.properties.suppressed).toBe(1)
    expect(sarif.runs[0]?.results.map((entry) => entry.ruleId)).toEqual(["demo.r1"])
    expect(sarif.runs[0]?.results.every((entry) => entry.suppressions === undefined)).toBe(true)
  })
})
