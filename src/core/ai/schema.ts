/**
 * The AI review contract: what the model may return, and what the sidecar may hold.
 *
 * Every object is strict, every string is capped and every enum is closed. The model's reply is
 * untrusted input: it is validated here before anything is persisted or printed.
 */
import { z } from "zod"

/** Caps stated once; the plan fixes them and the tests assert the edges. */
export const AI_LIMITS = {
  defaultMaxFindings: 40,
  maxFindings: 200,
  messageChars: 500,
  titleChars: 200,
  remediationChars: 300,
  rationaleChars: 1000,
  remediationDraftChars: 2000,
  summaryChars: 4000,
  correlationNoteChars: 500,
  maxCorrelations: 50,
  maxCorrelationIds: 20,
  maxResponseBytes: 1024 * 1024,
  timeoutMs: 120_000,
} as const

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const SHA256_HEX = /^[a-f0-9]{64}$/

export const TriageSchema = z.enum([
  "likely-true-positive",
  "likely-false-positive",
  "needs-review",
])
export type Triage = z.infer<typeof TriageSchema>

/** One advisory annotation, keyed by the finding's stable fingerprint id. */
export const ModelFindingAnnotationSchema = z
  .object({
    findingId: z.string().min(1).max(128),
    verdict: TriageSchema,
    rationale: z.string().min(1).max(AI_LIMITS.rationaleChars),
    remediationDraft: z.string().max(AI_LIMITS.remediationDraftChars).optional(),
    /** The model's own certainty, 0..1. Advisory; it never becomes Finding.confidence. */
    confidence: z.number().min(0).max(1),
  })
  .strict()
export type ModelFindingAnnotation = z.infer<typeof ModelFindingAnnotationSchema>

export const ModelCorrelationSchema = z
  .object({
    findingIds: z
      .array(z.string().min(1).max(128))
      .min(2)
      .max(AI_LIMITS.maxCorrelationIds),
    note: z.string().min(1).max(AI_LIMITS.correlationNoteChars),
  })
  .strict()
export type ModelCorrelation = z.infer<typeof ModelCorrelationSchema>

/** Exactly what the model is asked to return. Correlations default so a terse reply still parses. */
export const ModelOutputSchema = z
  .object({
    summary: z.string().min(1).max(AI_LIMITS.summaryChars),
    annotations: z.array(ModelFindingAnnotationSchema).max(AI_LIMITS.maxFindings),
    correlations: z.array(ModelCorrelationSchema).max(AI_LIMITS.maxCorrelations).default([]),
  })
  .strict()
export type ModelOutput = z.infer<typeof ModelOutputSchema>

/** Provenance versions. Bump on any instruction-layer or triage-criteria change (`/^\d+$/`). */
export const AI_PROMPT_VERSION = "1" as const
export const AI_RUBRIC_VERSION = "1" as const
export const AiVersionSchema = z.string().regex(/^\d+$/)

/** The persisted sidecar `ai/annotations.json`. Advisory is a literal: it can never claim more. */
export const AiAnnotationsV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    advisory: z.literal(true),
    generatedAt: z.string().regex(ISO_UTC),
    runId: z.string().min(1),
    /** What was reviewed: the run's target id and kind, or the run id when run.json is absent. */
    target: z
      .object({ id: z.string().min(1).max(128), kind: z.string().min(1).max(32) })
      .strict(),
    provider: z
      .object({
        kind: z.literal("openai-compatible"),
        baseUrl: z.string().min(1),
        model: z.string().min(1),
      })
      .strict(),
    promptSha256: z.string().regex(SHA256_HEX),
    summary: z.string().max(AI_LIMITS.summaryChars),
    annotations: z.array(ModelFindingAnnotationSchema).max(AI_LIMITS.maxFindings),
    correlations: z.array(ModelCorrelationSchema).max(AI_LIMITS.maxCorrelations),
    stats: z
      .object({
        findings: z.number().int().nonnegative(),
        sent: z.number().int().nonnegative(),
        annotated: z.number().int().nonnegative(),
        dropped: z.number().int().nonnegative(),
        omitted: z.number().int().nonnegative(),
        inputChars: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict()

/** v2 is v1 plus the provenance versions; v1 files stay valid forever (never rewritten). */
export const AiAnnotationsV2Schema = AiAnnotationsV1Schema.extend({
  schemaVersion: z.literal(2),
  promptVersion: AiVersionSchema,
  rubricVersion: AiVersionSchema,
})

export const AiAnnotationsSchema = z.discriminatedUnion("schemaVersion", [
  AiAnnotationsV1Schema,
  AiAnnotationsV2Schema,
])
export type AiAnnotationsV1 = z.infer<typeof AiAnnotationsV1Schema>
export type AiAnnotationsV2 = z.infer<typeof AiAnnotationsV2Schema>
export type AiAnnotations = z.infer<typeof AiAnnotationsSchema>
