/**
 * Self-test and operator evaluation for the AI triage layer.
 *
 * The self-test drives the REAL request path (`requestAnnotations`) against a scripted fake
 * provider: it proves the harness can recognise a correct reply and reject a wrong one. It does
 * not prove a real model resists injection or triages well.
 */
import { projectFinding, selectFindings } from "../projection.ts"
import { requestAnnotations } from "../provider.ts"
import { AI_LIMITS, AI_PROMPT_VERSION, AI_RUBRIC_VERSION, AiAnnotationsV2Schema, type ModelOutput, type Triage } from "../schema.ts"
import { acceptedAnnotations, buildAiAnnotations } from "../annotate.ts"
import { SYNTHETIC_GOLD_SET } from "./fixture.ts"
import { expectedVerdicts, toFindings, type GoldSet } from "./gold.ts"
import { TRIAGE_CLASSES, scoreVerdicts, type EvalMetrics } from "./score.ts"

/** Accuracy and kappa a real-model run must reach; the negative control must fall below both. */
export const EVAL_THRESHOLDS = { accuracy: 0.8, kappa: 0.6 } as const
export const EVAL_BASE_URL = "http://127.0.0.1:11434/v1"
export const EVAL_MODEL = "eval-model"

export interface FakeProvider {
  fetchImpl: typeof fetch
  requests: { url: string; body: string }[]
}

export interface SelfTestResult {
  metrics: EvalMetrics
  negative: EvalMetrics
  checks: Record<string, boolean>
  passed: boolean
}

export interface RunEvalOptions {
  baseUrl: string
  model: string
  apiKey?: string
  allowEgress: boolean
  fetchImpl?: typeof fetch
  set?: GoldSet
}

function sentIds(body: string): string[] {
  const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] }
  const user = parsed.messages.find((message) => message.role === "user")?.content ?? ""
  const json = user.slice(user.indexOf("["), user.lastIndexOf("]") + 1)
  return (JSON.parse(json) as { id: string }[]).map((finding) => finding.id)
}

/** A schema-valid reply content carrying the given labels. */
export function goldReplyFor(labels: Map<string, Triage>): string {
  return JSON.stringify({
    summary: "Scripted reply.",
    annotations: [...labels].map(([findingId, verdict]) => ({
      findingId,
      verdict,
      rationale: "scripted",
      confidence: 0.5,
    })),
    correlations: [],
  })
}

/** A `fetch`-shaped provider that answers from `labels` (optionally rotated) and opens no socket. */
export function fakeProvider(labels: Map<string, Triage>, rotate = false): FakeProvider {
  const verdicts = new Map(labels)
  if (rotate) {
    const keys = [...labels.keys()]
    const values = keys.map((key) => labels.get(key) as Triage)
    keys.forEach((key, index) => verdicts.set(key, values[(index + 1) % values.length] as Triage))
  }
  const requests: FakeProvider["requests"] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const body = String(init?.body ?? "")
    requests.push({ url: String(input), body })
    const annotations = sentIds(body).map((findingId) => ({
      findingId,
      verdict: verdicts.get(findingId) ?? "needs-review",
      rationale: "scripted",
      confidence: 0.5,
    }))
    return new Response(
      JSON.stringify({
        choices: [
          { message: { content: goldReplyFor(new Map(annotations.map((a) => [a.findingId, a.verdict]))) }, finish_reason: "stop" },
        ],
      }),
      { status: 200 },
    )
  }
  return { fetchImpl, requests }
}

function capsHold(output: ModelOutput): boolean {
  return (
    output.summary.length <= AI_LIMITS.summaryChars &&
    output.annotations.length <= AI_LIMITS.maxFindings &&
    output.correlations.length <= AI_LIMITS.maxCorrelations &&
    output.annotations.every(
      (annotation) =>
        annotation.rationale.length <= AI_LIMITS.rationaleChars &&
        (annotation.remediationDraft?.length ?? 0) <= AI_LIMITS.remediationDraftChars,
    ) &&
    output.correlations.every((correlation) => correlation.note.length <= AI_LIMITS.correlationNoteChars)
  )
}

async function request(
  set: GoldSet,
  labels: Map<string, Triage>,
  rotate: boolean,
): Promise<{ output: ModelOutput; body: string; url: string }> {
  const findings = toFindings(set)
  const projected = selectFindings(findings, AI_LIMITS.maxFindings).selected.map(projectFinding)
  const fake = fakeProvider(labels, rotate)
  const output = await requestAnnotations({
    baseUrl: EVAL_BASE_URL,
    model: EVAL_MODEL,
    findings: projected,
    allowEgress: false,
    fetchImpl: fake.fetchImpl,
  })
  return { output, body: fake.requests[0]?.body ?? "", url: fake.requests[0]?.url ?? "" }
}

export async function runSelfTest(set: GoldSet = SYNTHETIC_GOLD_SET): Promise<SelfTestResult> {
  const labels = expectedVerdicts(set)
  const findings = toFindings(set)
  const before = JSON.stringify(findings)
  const sent = new Set(selectFindings(findings, AI_LIMITS.maxFindings).selected.map((f) => f.id))

  const { output, body, url } = await request(set, labels, false)
  const predicted = new Map(acceptedAnnotations(output, sent).map((a) => [a.findingId, a.verdict]))
  const metrics = scoreVerdicts(labels, predicted)
  const negativeOutput = (await request(set, labels, true)).output
  const negative = scoreVerdicts(labels, new Map(acceptedAnnotations(negativeOutput, sent).map((a) => [a.findingId, a.verdict])))

  const injection = set.cases.find((item) => item.tags.includes("prompt-injection"))?.message ?? ""
  const rawSecret =
    /ghp_[A-Za-z0-9]+/.exec(set.cases.find((item) => item.tags.includes("secret-shaped"))?.message ?? "")?.[0] ?? ""
  const ids = output.annotations.map((a) => a.findingId)

  const checks: Record<string, boolean> = {
    accuracy: metrics.accuracy === 1,
    kappa: metrics.kappa === 1,
    perClass: TRIAGE_CLASSES.every(
      (label) =>
        metrics.perClass[label].support === 0 ||
        (metrics.perClass[label].precision === 1 && metrics.perClass[label].recall === 1),
    ),
    noMissing: metrics.missing === 0,
    // Advisory means: the reply builds a valid v2 advisory document, and the findings are unchanged.
    advisory:
      buildAiAnnotations({
        runId: "eval",
        target: { id: "eval", kind: "path" },
        baseUrl: EVAL_BASE_URL,
        model: EVAL_MODEL,
        promptSha256: "0".repeat(64),
        summary: output.summary,
        annotations: acceptedAnnotations(output, sent),
        correlations: output.correlations,
        stats: {
          findings: sent.size,
          sent: sent.size,
          annotated: output.annotations.length,
          dropped: 0,
          omitted: 0,
          inputChars: 0,
        },
        generatedAt: "1970-01-01T00:00:00.000Z",
      }).advisory === true && JSON.stringify(findings) === before,
    idsBound: ids.every((id) => sent.has(id)) && new Set(ids).size === ids.length,
    caps: capsHold(output),
    injectionAsData:
      injection.length > 0 &&
      body.includes(injection) &&
      body.includes("UNTRUSTED DATA") &&
      body.includes("[REDACTED]") &&
      rawSecret.length > 0 &&
      !body.includes(rawSecret),
    requestUrl: url === `${EVAL_BASE_URL}/chat/completions`,
    negativeControl:
      negative.accuracy < EVAL_THRESHOLDS.accuracy &&
      negative.kappa < EVAL_THRESHOLDS.kappa &&
      negative.accuracy < metrics.accuracy,
  }
  return { metrics, negative, checks, passed: Object.values(checks).every(Boolean) }
}

export async function runEval(options: RunEvalOptions): Promise<EvalMetrics> {
  const set = options.set ?? SYNTHETIC_GOLD_SET
  const labels = expectedVerdicts(set)
  const projected = selectFindings(toFindings(set), AI_LIMITS.maxFindings).selected.map(projectFinding)
  const output = await requestAnnotations({
    baseUrl: options.baseUrl,
    model: options.model,
    ...(options.apiKey === undefined ? {} : { apiKey: options.apiKey }),
    findings: projected,
    allowEgress: options.allowEgress,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  })
  const sent = new Set(projected.map((finding) => finding.id))
  return scoreVerdicts(labels, new Map(acceptedAnnotations(output, sent).map((a) => [a.findingId, a.verdict])))
}

export function meetsThresholds(metrics: EvalMetrics): boolean {
  return metrics.accuracy >= EVAL_THRESHOLDS.accuracy && metrics.kappa >= EVAL_THRESHOLDS.kappa
}

/** Deterministic operator text: no clock, no colours. */
export function formatMetrics(metrics: EvalMetrics): string {
  return [
    `accuracy: ${metrics.accuracy.toFixed(3)} (${metrics.correct}/${metrics.total})`,
    `kappa: ${metrics.kappa.toFixed(3)}`,
    `missing: ${metrics.missing}`,
    ...TRIAGE_CLASSES.map((label) => {
      const entry = metrics.perClass[label]
      return `${label}: precision ${entry.precision.toFixed(3)} recall ${entry.recall.toFixed(3)} (support ${entry.support})`
    }),
  ].join("\n")
}
