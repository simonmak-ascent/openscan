/**
 * Autorize-style authorization replay: for each planned request, send the privileged baseline,
 * evaluate it with the spec's match/filter predicates, and on a hit send the same request again
 * with the `authz.headers` overrides, recording whether the unprivileged response was honoured.
 *
 * The record carries header names with set/remove actions (never a value), raw payload templates,
 * statuses, lengths, body SHA-256 and durations; never bodies, response headers or resolved values.
 */
import {
  defaultSleep,
  evaluateHit,
  makePacer,
  runPlans,
  sendBuilt,
  templatesOf,
  type AttackFetch,
  type AttackRuntime,
  type ResponseView,
} from "./execute.ts"
import {
  AuthzError,
  authzHeaderActions,
  bodyHash,
  compareAuthz,
  mergeAuthzHeaders,
  type AuthzBaselineRecord,
  type AuthzPairRecord,
  type AuthzResults,
  type AuthzSideRecord,
} from "./authz.ts"
import { buildRequest, type BuiltRequest, type MarkerOccurrence, type PlannedAttack } from "./plan.ts"
import type { AttackAuthz, AttackSpec } from "./spec.ts"
import { SecretRefError } from "../secret-ref.ts"

export interface ExecuteAuthzAttackOptions {
  spec: AttackSpec
  authz: AttackAuthz
  occurrences: readonly MarkerOccurrence[]
  plans: readonly PlannedAttack[]
  /** Resolve one raw payload or authz header template (secret references) before its request. */
  resolve: (template: string) => string
  signal?: AbortSignal
  fetchImpl?: AttackFetch
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

function errorLabel(error: unknown): string {
  if (error instanceof AuthzError || error instanceof SecretRefError) return error.message
  const name = error instanceof Error && error.name.length > 0 ? error.name : "Error"
  return `authz header failed (${name})`
}

/** Run every plan as a baseline (and, on a hit, an unprivileged replay); return the safe record. */
export async function executeAuthzAttack(options: ExecuteAuthzAttackOptions): Promise<AuthzResults> {
  const { spec, authz, occurrences, plans } = options
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? defaultSleep
  const fetchImpl: AttackFetch = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const runtime: AttackRuntime = {
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    fetchImpl,
    now,
  }
  const pacer = makePacer(spec.rate.ratePerSecond, now, sleep, options.signal)
  const tolerance = authz.lengthTolerancePercent ?? 0
  const headerActions = authzHeaderActions(authz.headers)

  const refusal = (plan: PlannedAttack, error: string): AuthzPairRecord => ({
    index: plan.index,
    picks: plan.named,
    templates: templatesOf(spec, plan.named),
    headerActions,
    baseline: { durationMs: 0, hit: false, matched: [], error },
    unprivileged: null,
    bypass: false,
  })

  const runOne = async (plan: PlannedAttack): Promise<AuthzPairRecord> => {
    const base = {
      index: plan.index,
      picks: plan.named,
      templates: templatesOf(spec, plan.named),
      headerActions,
    }
    let values: (string | null)[]
    try {
      values = plan.occurrenceTemplates.map((template) => (template === null ? null : options.resolve(template)))
    } catch (error) {
      const message = errorLabel(error)
      return { ...base, baseline: { durationMs: 0, hit: false, matched: [], error: message }, unprivileged: null, bypass: false }
    }
    let built: BuiltRequest
    try {
      built = buildRequest(spec, occurrences, values)
    } catch (error) {
      const message = error instanceof Error ? error.message : "request build failed"
      return { ...base, baseline: { durationMs: 0, hit: false, matched: [], error: message }, unprivileged: null, bypass: false }
    }
    const first = await sendBuilt(built, spec.rate.timeoutMs, runtime)
    if (!first.ok) {
      return {
        ...base,
        baseline: { durationMs: first.durationMs, hit: false, matched: [], error: first.error },
        unprivileged: null,
        bypass: false,
      }
    }
    const view: ResponseView = {
      status: first.status,
      bodyLength: first.bodyLength,
      body: first.body,
      headersText: first.headersText,
    }
    const evaluation = evaluateHit(spec, view)
    const baseline: AuthzBaselineRecord = {
      status: first.status,
      bodyLength: first.bodyLength,
      bodyHash: bodyHash(first.body),
      durationMs: first.durationMs,
      hit: evaluation.hit,
      matched: evaluation.matched,
      ...(evaluation.filtered.length > 0 ? { filtered: evaluation.filtered } : {}),
    }
    if (!evaluation.hit) return { ...base, baseline, unprivileged: null, bypass: false }

    let headers: Record<string, string>
    try {
      headers = mergeAuthzHeaders(built.headers, authz.headers, options.resolve)
    } catch (error) {
      const unprivileged: AuthzSideRecord = { durationMs: 0, error: errorLabel(error) }
      return { ...base, baseline, unprivileged, bypass: false }
    }
    await pacer.take()
    const second = await sendBuilt({ ...built, headers }, spec.rate.timeoutMs, runtime)
    if (!second.ok) {
      return { ...base, baseline, unprivileged: { durationMs: second.durationMs, error: second.error }, bypass: false }
    }
    const comparison = compareAuthz(
      { status: first.status, bodyLength: first.bodyLength, bodyHash: baseline.bodyHash! },
      { status: second.status, bodyLength: second.bodyLength, bodyHash: bodyHash(second.body) },
      tolerance,
    )
    const unprivileged: AuthzSideRecord = {
      status: second.status,
      bodyLength: second.bodyLength,
      bodyHash: bodyHash(second.body),
      durationMs: second.durationMs,
    }
    return {
      ...base,
      baseline,
      unprivileged,
      bypass: comparison.bypass,
      ...(comparison.basis === undefined ? {} : { basis: comparison.basis }),
    }
  }

  const requests = await runPlans(plans, spec.rate.concurrency, pacer, () => options.signal?.aborted === true, runOne, refusal)
  const bypasses = requests.filter((record) => record.bypass).length
  const errors = requests.filter(
    (record) => record.baseline.error !== undefined || (record.unprivileged?.error ?? undefined) !== undefined,
  ).length
  return {
    schemaVersion: 1,
    spec: spec.name,
    mode: spec.mode,
    total: requests.length,
    bypasses,
    errors,
    requests,
  }
}
