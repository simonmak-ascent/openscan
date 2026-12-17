import { describe, expect, it } from "vitest"

import { AI_LIMITS, AiAnnotationsSchema, ModelOutputSchema } from "./schema.ts"

const VALID = {
  schemaVersion: 1,
  advisory: true,
  generatedAt: "2026-12-16T00:00:00.000Z",
  runId: "20261215T000000Z-abcdef",
  target: { id: "owasp-lab", kind: "path" },
  provider: { kind: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", model: "test-model" },
  promptSha256: "a".repeat(64),
  summary: "One high finding needs review.",
  annotations: [
    {
      findingId: "f1",
      verdict: "needs-review",
      rationale: "The message names a sink but no source.",
      remediationDraft: "Validate the input before the sink.",
      confidence: 0.5,
    },
  ],
  correlations: [{ findingIds: ["f1", "f2"], note: "Same file and line." }],
  stats: { findings: 2, sent: 2, annotated: 1, dropped: 0, omitted: 0, inputChars: 120 },
}

describe("AiAnnotationsSchema", () => {
  it("accepts a minimal valid document", () => {
    expect(AiAnnotationsSchema.safeParse(VALID).success).toBe(true)
  })

  it("rejects an unknown key", () => {
    expect(AiAnnotationsSchema.safeParse({ ...VALID, surprise: true }).success).toBe(false)
    expect(
      AiAnnotationsSchema.safeParse({ ...VALID, annotations: [{ ...VALID.annotations[0], extra: 1 }] })
        .success,
    ).toBe(false)
  })

  it("rejects a bad verdict enum", () => {
    expect(
      AiAnnotationsSchema.safeParse({
        ...VALID,
        annotations: [{ ...VALID.annotations[0], verdict: "confirmed" }],
      }).success,
    ).toBe(false)
  })

  it("rejects an over-cap summary", () => {
    expect(
      AiAnnotationsSchema.safeParse({ ...VALID, summary: "x".repeat(AI_LIMITS.summaryChars + 1) })
        .success,
    ).toBe(false)
  })

  it("requires advisory to be the literal true", () => {
    expect(AiAnnotationsSchema.safeParse({ ...VALID, advisory: false }).success).toBe(false)
  })
})

describe("ModelOutputSchema", () => {
  it("accepts annotations with defaulted correlations", () => {
    const parsed = ModelOutputSchema.safeParse({ summary: "ok", annotations: [] })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.correlations).toEqual([])
  })

  it("rejects a confidence outside 0..1 and an over-cap rationale", () => {
    const base = { summary: "ok", annotations: [{ findingId: "f1", verdict: "needs-review", rationale: "r", confidence: 0.5 }] }
    expect(ModelOutputSchema.safeParse({ ...base, annotations: [{ ...base.annotations[0], confidence: 1.5 }] }).success).toBe(false)
    expect(
      ModelOutputSchema.safeParse({
        ...base,
        annotations: [{ ...base.annotations[0], rationale: "x".repeat(AI_LIMITS.rationaleChars + 1) }],
      }).success,
    ).toBe(false)
  })
})

describe("sidecar versions", () => {
  it("accepts v1 and v2, and rejects a v2 missing a version", () => {
    expect(AiAnnotationsSchema.safeParse(VALID).success).toBe(true)
    const v2 = { ...VALID, schemaVersion: 2, promptVersion: "1", rubricVersion: "2" }
    const parsed = AiAnnotationsSchema.safeParse(v2)
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.schemaVersion).toBe(2)
    expect(AiAnnotationsSchema.safeParse({ ...v2, promptVersion: undefined }).success).toBe(false)
    expect(AiAnnotationsSchema.safeParse({ ...v2, rubricVersion: "x" }).success).toBe(false)
    expect(AiAnnotationsSchema.safeParse({ ...VALID, promptVersion: "1" }).success).toBe(false)
  })
})
