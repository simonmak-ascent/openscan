/**
 * The gold set: findings a human labelled, used to score the model's triage.
 *
 * The fixture that ships in this repository is SYNTHETIC (`synthetic: true`) and is a harness
 * control, not a benchmark of real triage quality.
 */
import { z } from "zod"

import type { Finding } from "../../findings.ts"
import { SeveritySchema } from "../../schema.ts"
import { TriageSchema, type Triage } from "../schema.ts"

const LocationSchema = z
  .object({
    file: z.string().optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    url: z.string().optional(),
  })
  .strict()

/** Exactly the fields of `Finding`, plus the human label and why it was given. */
export const GoldFindingSchema = z
  .object({
    id: z.string().min(1),
    plugin: z.string().min(1),
    rule: z.string().min(1),
    title: z.string().min(1),
    severity: SeveritySchema,
    message: z.string(),
    location: LocationSchema,
    owasp: z.string().optional(),
    cwe: z.array(z.string()),
    evidence: z.array(z.string()),
    remediation: z.string().optional(),
    confidence: z.number().min(0).max(1).optional(),
    fixable: z.boolean().optional(),
    corroboration: z.number().int().positive(),
    newSinceBaseline: z.boolean().optional(),
    firstSeen: z.string().optional(),
    codeFlows: z
      .array(
        z
          .object({
            message: z.string().optional(),
            locations: z.array(
              z
                .object({
                  file: z.string().optional(),
                  line: z.number().int().positive().optional(),
                  message: z.string().optional(),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .optional(),
    asvs: z.array(z.string()).optional(),
    expectedVerdict: TriageSchema,
    expectedRationale: z.string().min(1),
    tags: z.array(z.string()),
  })
  .strict()

export const GoldSetSchema = z
  .object({
    schemaVersion: z.literal(1),
    synthetic: z.literal(true),
    cases: z.array(GoldFindingSchema).min(1),
  })
  .strict()
  .superRefine((set, ctx) => {
    const seen = new Set<string>()
    for (const [index, item] of set.cases.entries()) {
      if (seen.has(item.id)) {
        ctx.addIssue({ code: "custom", path: ["cases", index, "id"], message: `duplicate id ${item.id}` })
      }
      seen.add(item.id)
    }
  })

export type GoldSet = z.infer<typeof GoldSetSchema>

/** The scan-shaped findings, without the label-only fields. */
export function toFindings(set: GoldSet): Finding[] {
  return set.cases.map((item) => {
    const { expectedVerdict: _verdict, expectedRationale: _rationale, tags: _tags, ...finding } = item
    void _verdict
    void _rationale
    void _tags
    return finding
  })
}

/** The human labels by finding id. */
export function expectedVerdicts(set: GoldSet): Map<string, Triage> {
  return new Map(set.cases.map((item) => [item.id, item.expectedVerdict]))
}
