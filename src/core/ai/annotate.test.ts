import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { createRunPaths, writePrivate, writeRunMeta } from "../evidence.ts"
import type { Finding } from "../findings.ts"
import { acceptedAnnotations, runAiExplain } from "./annotate.ts"
import type { AiAnnotations } from "./schema.ts"

const scratch: string[] = []

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-ai-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const FINDING: Finding = {
  id: "f1",
  plugin: "semgrep",
  rule: "js.xss",
  title: "XSS",
  severity: "high",
  message: "untrusted message",
  location: { file: "a.ts", line: 1 },
  cwe: ["CWE-79"],
  evidence: ["semgrep/stdout.log"],
  corroboration: 1,
}

function reply(findingIds: string[]): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "Reviewed.",
              annotations: findingIds.map((findingId) => ({
                findingId,
                verdict: "needs-review",
                rationale: "No source shown.",
                confidence: 0.5,
              })),
              correlations: [],
            }),
          },
          finish_reason: "stop",
        },
      ],
    }),
    { status: 200 },
  )
}

function seedRun(root: string, findings: Finding[]): string {
  const paths = createRunPaths(root, "20261215T000000Z-abcdef")
  writePrivate(paths.findingsJson, JSON.stringify(findings))
  writeRunMeta(paths, {
    runId: paths.id,
    startedAt: "2026-12-15T00:00:00.000Z",
    openscanVersion: "1.0.0",
    target: { id: "owasp-lab", kind: "path", path: "/repo/targets/owasp-lab" },
    plugins: [],
    tools: [],
    reportFormats: ["json"],
  })
  return paths.id
}

const NOW = () => new Date("2026-12-16T00:00:00.000Z")
const BASE = {
  baseUrl: "http://127.0.0.1:11434/v1",
  model: "test-model",
  allowEgress: false,
  now: NOW,
}

describe("runAiExplain", () => {
  it("writes both sidecars with provenance and stats", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const fetchImpl = vi.fn(async () => reply(["f1"]))
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fs.statSync(result.annotationsPath).mode & 0o777).toBe(0o600)
    expect(fs.statSync(result.summaryPath).mode & 0o777).toBe(0o600)
    const doc = JSON.parse(fs.readFileSync(result.annotationsPath, "utf8")) as AiAnnotations
    expect(doc.advisory).toBe(true)
    expect(doc.schemaVersion).toBe(2)
    if (doc.schemaVersion === 2) {
      expect(doc.promptVersion).toBe("1")
      expect(doc.rubricVersion).toBe("1")
    }
    expect(doc.provider).toEqual({
      kind: "openai-compatible",
      baseUrl: BASE.baseUrl,
      model: BASE.model,
    })
    expect(doc.stats).toMatchObject({ findings: 1, sent: 1, annotated: 1, dropped: 0, omitted: 0 })
    expect(doc.target).toEqual({ id: "owasp-lab", kind: "path" })
    expect(doc.generatedAt).toBe("2026-12-16T00:00:00.000Z")
    expect(fs.readFileSync(result.summaryPath, "utf8")).toMatch(/advisory/i)
  })

  it("skips the provider when there are no findings but still writes the sidecars", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [])
    const fetchImpl = vi.fn(async () => reply([]))
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl })
    expect(fetchImpl).not.toHaveBeenCalled()
    const doc = JSON.parse(fs.readFileSync(result.annotationsPath, "utf8")) as AiAnnotations
    expect(doc.annotations).toEqual([])
    expect(doc.summary).toMatch(/no findings/i)
  })
})

describe("runAiExplain guards", () => {
  it("leaves findings.json, trace.jsonl and the target fixture byte-identical", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const runDir = path.join(root, ".openscan", "runs", runId)
    writePrivate(path.join(runDir, "trace.jsonl"), '{"seq":1,"event":"run-end"}\n')
    const target = path.join(root, "target-fixture")
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, "app.ts"), "export const x = 1\n")
    const before = ["findings.json", "trace.jsonl"].map((name) =>
      fs.readFileSync(path.join(runDir, name)),
    )
    const targetBefore = fs.readFileSync(path.join(target, "app.ts"))

    await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => reply(["f1"])) })

    expect(fs.readFileSync(path.join(runDir, "findings.json"))).toEqual(before[0])
    expect(fs.readFileSync(path.join(runDir, "trace.jsonl"))).toEqual(before[1])
    expect(fs.readFileSync(path.join(target, "app.ts"))).toEqual(targetBefore)
  })

    it("counts annotations for ids that were not sent as dropped", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const result = await runAiExplain({
      ...BASE,
      root,
      runId,
      fetchImpl: vi.fn(async () => reply(["f1", "ghost"])),
    })
    expect(result.stats).toMatchObject({ sent: 1, annotated: 1, dropped: 1 })
  })

  it("refuses a second write and leaves the first pair intact", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const first = await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => reply(["f1"])) })
    const summaryBefore = fs.readFileSync(first.summaryPath, "utf8")
    const secondFetch = vi.fn(async () => reply(["f1"]))
    await expect(
      runAiExplain({ ...BASE, root, runId, fetchImpl: secondFetch }),
    ).rejects.toThrow(/refusing to overwrite/)
    expect(secondFetch).not.toHaveBeenCalled()
    expect(fs.readFileSync(first.summaryPath, "utf8")).toBe(summaryBefore)
  })

  it("leaves no sidecar when the provider fails", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const failing = vi.fn(async () => new Response("boom", { status: 500 }))
    await expect(runAiExplain({ ...BASE, root, runId, fetchImpl: failing })).rejects.toMatchObject({
      kind: "http",
    })
    expect(fs.existsSync(path.join(root, ".openscan", "runs", runId, "ai", "annotations.json"))).toBe(false)
  })

  it("never writes the API key into an artefact", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const result = await runAiExplain({
      ...BASE,
      root,
      runId,
      apiKey: "sekret-value",
      fetchImpl: vi.fn(async () => reply(["f1"])),
    })
    for (const file of [result.annotationsPath, result.summaryPath]) {
      expect(fs.readFileSync(file, "utf8")).not.toContain("sekret-value")
    }
  })

  it("refuses when only summary.md already exists, before writing anything", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const aiDir = path.join(root, ".openscan", "runs", runId, "ai")
    fs.mkdirSync(aiDir, { recursive: true })
    fs.writeFileSync(path.join(aiDir, "summary.md"), "old")
    await expect(
      runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => reply(["f1"])) }),
    ).rejects.toThrow(/refusing to overwrite/)
    expect(fs.existsSync(path.join(aiDir, "annotations.json"))).toBe(false)
  })

  it("unlinks the first file when the second write fails (dangling symlink)", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const aiDir = path.join(root, ".openscan", "runs", runId, "ai")
    fs.mkdirSync(aiDir, { recursive: true })
    fs.symlinkSync(path.join(aiDir, "missing-target"), path.join(aiDir, "summary.md"))
    await expect(
      runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => reply(["f1"])) }),
    ).rejects.toThrow()
    expect(fs.existsSync(path.join(aiDir, "annotations.json"))).toBe(false)
  })

  it("deduplicates repeated finding ids and scrubs control characters", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const dirty = new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "s\u001b[31m",
                annotations: [
                  { findingId: "f1", verdict: "needs-review", rationale: "a\u001b[31mb", confidence: 0.5 },
                  { findingId: "f1", verdict: "likely-true-positive", rationale: "dup", confidence: 0.6 },
                ],
                correlations: [],
              }),
            },
            finish_reason: "stop",
          },
        ],
      }),
      { status: 200 },
    )
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => dirty) })
    expect(result.stats).toMatchObject({ annotated: 1, dropped: 1 })
    const doc = JSON.parse(fs.readFileSync(result.annotationsPath, "utf8")) as AiAnnotations
    expect(doc.summary).toBe("s[31m")
    expect(doc.annotations[0]?.rationale).toBe("a[31mb")
  })

  it("falls back to the run id when run.json is absent", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [])
    fs.rmSync(path.join(root, ".openscan", "runs", runId, "run.json"))
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn() })
    const doc = JSON.parse(fs.readFileSync(result.annotationsPath, "utf8")) as AiAnnotations
    expect(doc.target).toEqual({ id: runId, kind: "path" })
  })

  it("refuses a symlinked ai directory and writes nothing outside the run", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const outside = path.join(root, "outside")
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(root, ".openscan", "runs", runId, "ai"))
    await expect(
      runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => reply(["f1"])) }),
    ).rejects.toThrow(/not a directory/)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it("deduplicates ids inside a correlation", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const duplicate = new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "s",
                annotations: [
                  { findingId: "f1", verdict: "needs-review", rationale: "r", confidence: 0.5 },
                ],
                correlations: [{ findingIds: ["f1", "f1"], note: "self" }],
              }),
            },
            finish_reason: "stop",
          },
        ],
      }),
      { status: 200 },
    )
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => duplicate) })
    const doc = JSON.parse(fs.readFileSync(result.annotationsPath, "utf8")) as AiAnnotations
    expect(doc.correlations).toEqual([])
  })

  it("refuses a dangling symlinked ai directory before sending", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    fs.symlinkSync(path.join(root, "missing"), path.join(root, ".openscan", "runs", runId, "ai"))
    const fetchImpl = vi.fn(async () => reply(["f1"]))
    await expect(runAiExplain({ ...BASE, root, runId, fetchImpl })).rejects.toThrow(/not a directory/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("applies the egress rule even when there is nothing to send", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [])
    await expect(
      runAiExplain({
        ...BASE,
        root,
        runId,
        baseUrl: "https://api.example.com/v1",
        fetchImpl: vi.fn(),
      }),
    ).rejects.toMatchObject({ kind: "egress-refused" })
  })

  it("drops an annotation whose rationale is only control characters", async () => {
    const root = tempRoot()
    const runId = seedRun(root, [FINDING])
    const replyWithEmpty = new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "s",
                annotations: [
                  { findingId: "f1", verdict: "needs-review", rationale: "\u001b\u0000", confidence: 0.5 },
                ],
                correlations: [],
              }),
            },
            finish_reason: "stop",
          },
        ],
      }),
      { status: 200 },
    )
    const result = await runAiExplain({ ...BASE, root, runId, fetchImpl: vi.fn(async () => replyWithEmpty) })
    expect(result.stats).toMatchObject({ annotated: 0, dropped: 1 })
  })

  it("imports no process-spawning module and writes only through writePrivate", () => {
    const dir = path.join(process.cwd(), "src", "core", "ai")
    const sources = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), "utf8") }))
    for (const { name, text } of sources) {
      expect(text, name).not.toContain("node:child_process")
      expect(text, name).not.toMatch(/\b(spawn|spawnSync|execSync|execFile)\s*\(/)
      expect(text, name).not.toMatch(/fs\.(writeFile|appendFile|createWriteStream|open|openSync)/)
    }
    const annotate = sources.find((source) => source.name === "annotate.ts")
    expect(annotate?.text).toContain("aiDirectory(")
    expect(annotate?.text).toContain("writePrivate(")
  })
})

describe("acceptedAnnotations", () => {
  it("keeps the first occurrence per sent id and drops control-only rationales", () => {
    const output = {
      summary: "s",
      correlations: [],
      annotations: [
        { findingId: "f1", verdict: "needs-review" as const, rationale: "first", confidence: 0.5 },
        { findingId: "f1", verdict: "likely-true-positive" as const, rationale: "dup", confidence: 0.5 },
        { findingId: "f2", verdict: "needs-review" as const, rationale: "\u001b ", confidence: 0.5 },
        { findingId: "ghost", verdict: "needs-review" as const, rationale: "x", confidence: 0.5 },
      ],
    }
    const accepted = acceptedAnnotations(output, new Set(["f1", "f2"]))
    expect(accepted).toHaveLength(1)
    expect(accepted[0]).toMatchObject({ findingId: "f1", rationale: "first" })
  })
})
