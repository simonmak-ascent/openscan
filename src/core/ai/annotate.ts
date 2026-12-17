/**
 * `ai explain`: advisory triage over one finished run.
 *
 * Reads only the run's findings.json, projects a redacted whitelist, makes at most one provider
 * request, validates the reply and writes two sidecars under `<runDir>/ai/`. It never writes to
 * findings.json, run.json, trace.jsonl or the target tree, and never changes an exit code.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { aiDirectory, runDirectory, writePrivate } from "../evidence.ts"
import { AiBaseUrlSchema } from "../schema.ts"
import type { Finding } from "../findings.ts"
import { projectFinding, selectFindings, stripControl } from "./projection.ts"
import { assertEgressAllowed, requestAnnotations, systemPrompt } from "./provider.ts"
import {
  AI_LIMITS,
  AI_PROMPT_VERSION,
  AI_RUBRIC_VERSION,
  AiAnnotationsSchema,
  type AiAnnotations,
  type ModelCorrelation,
  type ModelFindingAnnotation,
  type ModelOutput,
} from "./schema.ts"
import { renderAiSummary } from "./summary.ts"

export interface AiExplainOptions {
  root: string
  runId: string
  baseUrl: string
  model: string
  /** Read from the environment by the caller; never persisted. */
  apiKey?: string
  allowEgress: boolean
  maxFindings?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
  now?: () => Date
}

export interface AiExplainResult {
  runId: string
  annotationsPath: string
  summaryPath: string
  stats: AiAnnotations["stats"]
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex")
}

/**
 * The model annotations that survive: a known sent id, its first occurrence, and a rationale
 * that is non-empty once control characters are stripped. Shared with the eval harness so
 * `ai eval` scores exactly what `ai explain` would persist.
 */
export function acceptedAnnotations(
  output: ModelOutput,
  sentIds: Set<string>,
): ModelFindingAnnotation[] {
  const seen = new Set<string>()
  const accepted: ModelFindingAnnotation[] = []
  for (const annotation of output.annotations) {
    if (!sentIds.has(annotation.findingId) || seen.has(annotation.findingId)) continue
    // Sanitise before the persisted-contract check: a control-only string must be dropped, not
    // become an empty required field that throws after the request.
    const rationale = stripControl(annotation.rationale).trim()
    if (rationale === "") continue
    seen.add(annotation.findingId)
    accepted.push({
      ...annotation,
      rationale,
      ...(annotation.remediationDraft === undefined
        ? {}
        : { remediationDraft: stripControl(annotation.remediationDraft).trim() }),
    })
  }
  return accepted
}

export interface AiDocumentInput {
  runId: string
  target: { id: string; kind: string }
  baseUrl: string
  model: string
  promptSha256: string
  summary: string
  annotations: ModelFindingAnnotation[]
  correlations: ModelCorrelation[]
  stats: AiAnnotations["stats"]
  generatedAt: string
}

/** The one place the persisted sidecar is assembled; the eval self-test parses this too. */
export function buildAiAnnotations(input: AiDocumentInput): AiAnnotations {
  return AiAnnotationsSchema.parse({
    schemaVersion: 2,
    promptVersion: AI_PROMPT_VERSION,
    rubricVersion: AI_RUBRIC_VERSION,
    advisory: true,
    generatedAt: input.generatedAt,
    runId: input.runId,
    target: input.target,
    provider: { kind: "openai-compatible", baseUrl: input.baseUrl, model: input.model },
    promptSha256: input.promptSha256,
    summary: stripControl(input.summary).trim() || "The model returned an empty summary.",
    annotations: input.annotations,
    correlations: input.correlations,
    stats: input.stats,
  } satisfies AiAnnotations)
}

export async function runAiExplain(options: AiExplainOptions): Promise<AiExplainResult> {
  const runDir = runDirectory(options.root, options.runId)
  const dir = aiDirectory(runDir)
  // lstat, not existsSync: a dangling symlink is invisible to existsSync but must be refused.
  const aiStat = fs.lstatSync(dir, { throwIfNoEntry: false })
  if (aiStat !== undefined && !aiStat.isDirectory()) {
    // A symlinked `ai/` would redirect the writes outside the run store.
    throw new Error(`refusing ${dir}: not a directory`)
  }
  const annotationsPath = path.join(dir, "annotations.json")
  const summaryPath = path.join(dir, "summary.md")
  // Before any network call: an existing pair is never replaced, so do not pay for a request.
  for (const file of [annotationsPath, summaryPath]) {
    if (fs.existsSync(file)) {
      throw new Error(`refusing to overwrite ${file}: remove the run's ai/ directory to re-run`)
    }
  }
  const baseUrl = AiBaseUrlSchema.parse(options.baseUrl)
  // Consent applies even when there is nothing to send: the rule must not depend on the run.
  assertEgressAllowed(baseUrl, options.allowEgress)
  const rawFindings: unknown = JSON.parse(
    fs.readFileSync(path.join(runDir, "findings.json"), "utf8"),
  )
  if (!Array.isArray(rawFindings)) throw new Error(`${options.runId}: findings.json is not an array`)
  const findings = rawFindings as Finding[]

  const metaFile = path.join(runDir, "run.json")
  const meta = (fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, "utf8")) : {}) as {
    target?: { id?: unknown; kind?: unknown }
  }
  const target =
    typeof meta.target?.id === "string" && typeof meta.target.kind === "string"
      ? { id: meta.target.id.slice(0, 128), kind: meta.target.kind.slice(0, 32) }
      : { id: options.runId, kind: "path" }

  const max = Math.min(options.maxFindings ?? AI_LIMITS.defaultMaxFindings, AI_LIMITS.maxFindings)
  const { selected, omitted } = selectFindings(findings, max)
  const projected = selected.map(projectFinding)
  const promptSha256 = sha256(`${systemPrompt()}\n${JSON.stringify(projected)}`)

  const output: ModelOutput =
    projected.length === 0
      ? { summary: "No findings to review.", annotations: [], correlations: [] }
      : await requestAnnotations({
          baseUrl,
          model: options.model,
          ...(options.apiKey === undefined ? {} : { apiKey: options.apiKey }),
          findings: projected,
          allowEgress: options.allowEgress,
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
          ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        })

  // The model may only speak about findings it was given, once each; anything else is dropped.
  const sentIds = new Set(projected.map((finding) => finding.id))
  const annotations = acceptedAnnotations(output, sentIds)
  const correlations = output.correlations
    .map((correlation) => ({
      findingIds: [...new Set(correlation.findingIds.filter((id) => sentIds.has(id)))],
      note: stripControl(correlation.note).trim(),
    }))
    .filter((correlation) => correlation.findingIds.length >= 2 && correlation.note !== "")

  const stats: AiAnnotations["stats"] = {
    findings: findings.length,
    sent: projected.length,
    annotated: annotations.length,
    dropped: output.annotations.length - annotations.length,
    omitted,
    inputChars: JSON.stringify(projected).length,
  }

  const doc = buildAiAnnotations({
    runId: options.runId,
    target,
    baseUrl: options.baseUrl,
    model: options.model,
    promptSha256,
    summary: output.summary,
    annotations,
    correlations,
    stats,
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
  })

  writePrivate(annotationsPath, `${JSON.stringify(doc, null, 2)}\n`)
  try {
    writePrivate(summaryPath, renderAiSummary(doc))
  } catch (error) {
    // All-or-nothing: a half pair would be refused forever by O_EXCL on the next attempt.
    fs.rmSync(annotationsPath, { force: true })
    throw error
  }
  return { runId: options.runId, annotationsPath, summaryPath, stats }
}
