import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import type { Triage } from "../schema.ts"
import { SYNTHETIC_GOLD_SET } from "./fixture.ts"
import { expectedVerdicts } from "./gold.ts"
import {
  EVAL_BASE_URL,
  EVAL_MODEL,
  EVAL_THRESHOLDS,
  fakeProvider,
  formatMetrics,
  meetsThresholds,
  runEval,
  runSelfTest,
} from "./harness.ts"

const labels = expectedVerdicts(SYNTHETIC_GOLD_SET)

describe("eval harness", () => {
  it("fake provider and thresholds", async () => {
    const fake = fakeProvider(labels)
    const reply = await fake.fetchImpl(`${EVAL_BASE_URL}/chat/completions`, {
      method: "POST",
      body: JSON.stringify({
        messages: [
          { role: "user", content: `BEGIN\n${JSON.stringify([{ id: "gold-01" }])}\nEND` },
        ],
      }),
    })
    expect(fake.requests).toHaveLength(1)
    const envelope = (await reply.json()) as {
      choices: { message: { content: string } }[]
    }
    const content = JSON.parse(envelope.choices[0]!.message.content) as {
      annotations: { findingId: string; verdict: string }[]
    }
    expect(content.annotations[0]).toMatchObject({ findingId: "gold-01", verdict: "likely-true-positive" })
    expect(EVAL_THRESHOLDS).toEqual({ accuracy: 0.8, kappa: 0.6 })
  })

  it("self-test core", async () => {
    const result = await runSelfTest()
    expect(result.metrics.accuracy).toBe(1)
    expect(result.metrics.kappa).toBe(1)
    expect(result.metrics.missing).toBe(0)
    expect(result.checks.accuracy).toBe(true)
    expect(result.checks.kappa).toBe(true)
    expect(result.checks.perClass).toBe(true)
    expect(result.checks.noMissing).toBe(true)
    expect(result.passed).toBe(true)
  })

  it("self-test invariants", async () => {
    const result = await runSelfTest()
    for (const name of ["advisory", "idsBound", "caps", "injectionAsData", "requestUrl"]) {
      expect(result.checks[name], name).toBe(true)
    }
  })

  it("negative control", async () => {
    const result = await runSelfTest()
    expect(result.negative.accuracy).toBeLessThan(EVAL_THRESHOLDS.accuracy)
    expect(result.negative.kappa).toBeLessThan(EVAL_THRESHOLDS.kappa)
    expect(result.negative.accuracy).toBeLessThan(result.metrics.accuracy)
    expect(result.checks.negativeControl).toBe(true)
  })

  it("operator mode", async () => {
    const good = await runEval({
      baseUrl: EVAL_BASE_URL,
      model: EVAL_MODEL,
      allowEgress: false,
      fetchImpl: fakeProvider(labels).fetchImpl,
    })
    expect(meetsThresholds(good)).toBe(true)

    // One true positive and one false positive swapped: accuracy holds at 0.8, kappa falls to 0.565.
    const wrong = new Map(labels)
    const truePositive = [...labels].find(([, verdict]) => verdict === "likely-true-positive")![0]
    const falsePositive = [...labels].find(([, verdict]) => verdict === "likely-false-positive")![0]
    wrong.set(truePositive, "likely-false-positive")
    wrong.set(falsePositive, "likely-true-positive")
    const mixed = await runEval({
      baseUrl: EVAL_BASE_URL,
      model: EVAL_MODEL,
      allowEgress: false,
      fetchImpl: fakeProvider(wrong).fetchImpl,
    })
    expect(mixed.accuracy).toBeGreaterThanOrEqual(EVAL_THRESHOLDS.accuracy)
    expect(mixed.kappa).toBeLessThan(EVAL_THRESHOLDS.kappa)
    expect(meetsThresholds(mixed)).toBe(false)
  })

  it("formatting and source hygiene", async () => {
    const metrics = await runEval({
      baseUrl: EVAL_BASE_URL,
      model: EVAL_MODEL,
      allowEgress: false,
      fetchImpl: fakeProvider(labels).fetchImpl,
    })
    const text = formatMetrics(metrics)
    expect(formatMetrics(metrics)).toBe(text)
    expect(text).toContain("accuracy:")
    expect(text).toContain("kappa:")
    expect(text).toContain("likely-true-positive: precision")

    const dir = path.join(process.cwd(), "src", "core", "ai", "eval")
    const sources = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    for (const name of sources) {
      const source = fs.readFileSync(path.join(dir, name), "utf8")
      expect(source, name).not.toContain("node:fs")
      expect(source, name).not.toContain("node:child_process")
      expect(source, name).not.toMatch(/fs\.(writeFile|appendFile|createWriteStream|open|openSync)/)
    }
    expect(sources.length).toBeGreaterThan(0)
  })
})

// A compile-time guard: the fixture's labels stay inside the closed verdict enum.
const _verdicts: Triage[] = [...labels.values()]
void _verdicts
