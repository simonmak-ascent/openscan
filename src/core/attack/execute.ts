/**
 * Bounded attack execution: match/filter evaluation, a concurrency pool with an optional pacer,
 * a fetch executor (redirects not followed, timeout, 1 MiB response cap) and record types that
 * carry no bodies, headers or resolved payload values.
 */
import { setTimeout as delay } from "node:timers/promises"

import type { AttackMatcher, AttackMode, AttackSpec } from "./spec.ts"
import { buildRequest, type MarkerOccurrence, type NamedPick, type PlannedAttack } from "./plan.ts"
import { SecretRefError } from "../secret-ref.ts"

export const MAX_RESPONSE_BYTES = 1024 * 1024
/** Regex predicates match only this prefix of the body or the header block (backtracking bound). */
export const REGEX_SLICE_BYTES = 64 * 1024

export interface ResponseView {
  status: number
  bodyLength: number
  body: string
  /** `name: value` lines, one per response header. */
  headersText: string
}

export interface PredicateOutcome {
  label: string
  ok: boolean
}

/** Evaluate every declared predicate of one matcher; the label is the predicate field name. */
export function evaluatePredicates(matcher: AttackMatcher, view: ResponseView): PredicateOutcome[] {
  const out: PredicateOutcome[] = []
  if (matcher.status !== undefined) out.push({ label: "status", ok: matcher.status.includes(view.status) })
  if (matcher.minLength !== undefined) {
    out.push({ label: "minLength", ok: view.bodyLength >= matcher.minLength })
  }
  if (matcher.maxLength !== undefined) {
    out.push({ label: "maxLength", ok: view.bodyLength <= matcher.maxLength })
  }
  if (matcher.bodyIncludes !== undefined) {
    const ok = matcher.bodyIncludes.every((needle) => view.body.includes(needle))
    out.push({ label: "bodyIncludes", ok })
  }
  if (matcher.bodyRegex !== undefined) {
    const ok = new RegExp(matcher.bodyRegex).test(view.body.slice(0, REGEX_SLICE_BYTES))
    out.push({ label: "bodyRegex", ok })
  }
  if (matcher.headerRegex !== undefined) {
    const ok = new RegExp(matcher.headerRegex).test(view.headersText.slice(0, REGEX_SLICE_BYTES))
    out.push({ label: "headerRegex", ok })
  }
  return out
}

export interface HitEvaluation {
  hit: boolean
  /** Match predicate labels that were true. */
  matched: string[]
  /** Filter predicate labels that were true (any one filters the response out). */
  filtered: string[]
}

/** A hit is every match predicate true (absent match = true) and no filter predicate true. */
export function evaluateHit(
  spec: Pick<AttackSpec, "match" | "filter">,
  view: ResponseView,
): HitEvaluation {
  const matchOutcomes = spec.match === undefined ? [] : evaluatePredicates(spec.match, view)
  const matchOk = matchOutcomes.every((outcome) => outcome.ok)
  const matched = matchOutcomes.filter((outcome) => outcome.ok).map((outcome) => outcome.label)
  const filterOutcomes = spec.filter === undefined ? [] : evaluatePredicates(spec.filter, view)
  const filtered = filterOutcomes.filter((outcome) => outcome.ok).map((outcome) => outcome.label)
  return { hit: matchOk && filtered.length === 0, matched, filtered }
}

export interface AttackAttemptRecord {
  index: number
  picks: NamedPick[]
  /** Raw payload templates used (references intact, never the resolved value); null = blank. */
  templates: Record<string, string | null>
  status?: number
  bodyLength?: number
  durationMs: number
  hit: boolean
  matched: string[]
  filtered?: string[]
  error?: string
}

export interface AttackResults {
  schemaVersion: 1
  spec: string
  mode: AttackMode
  total: number
  hits: number
  errors: number
  requests: AttackAttemptRecord[]
}

export type AttackFetch = (url: string, init: RequestInit) => Promise<Response>

export interface ExecuteAttackOptions {
  spec: AttackSpec
  occurrences: readonly MarkerOccurrence[]
  plans: readonly PlannedAttack[]
  /** Resolve one raw payload template (secret references) immediately before its request. */
  resolve: (template: string) => string
  signal?: AbortSignal
  fetchImpl?: AttackFetch
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

function templatesOf(spec: AttackSpec, named: readonly NamedPick[]): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const pick of named) {
    out[pick.name] = pick.payloadIndex === null ? null : (spec.payloads[pick.name]?.[pick.payloadIndex] ?? null)
  }
  return out
}

function errorName(error: unknown): string {
  return error instanceof Error && error.name.length > 0 ? error.name : "Error"
}

/** Read a response body up to `maxBytes`; cancels the stream once the cap is reached. */
async function readCapped(response: Response, maxBytes: number): Promise<{ text: string; bytes: number }> {
  if (response.body === null) return { text: "", bytes: 0 }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value === undefined) continue
    const room = maxBytes - total
    if (room <= 0) {
      await reader.cancel()
      break
    }
    const slice = value.byteLength > room ? value.subarray(0, room) : value
    chunks.push(slice)
    total += slice.byteLength
    if (total >= maxBytes) {
      await reader.cancel()
      break
    }
  }
  const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
  return { text: buffer.toString("utf8"), bytes: total }
}

interface Pacer {
  take(): Promise<void>
}

function makePacer(
  ratePerSecond: number | undefined,
  now: () => number,
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  signal: AbortSignal | undefined,
): Pacer {
  if (ratePerSecond === undefined) return { take: async () => {} }
  const gap = 1000 / ratePerSecond
  let last: number | undefined
  let tail: Promise<void> = Promise.resolve()
  const aborted = (): boolean => signal?.aborted === true
  return {
    take: () => {
      const run = tail.then(async () => {
        if (aborted()) return
        if (last !== undefined) {
          const wait = gap - (now() - last)
          if (wait > 0) await sleep(wait, signal)
        }
        if (aborted()) return
        last = now()
      })
      tail = run.catch(() => {})
      return run
    },
  }
}

/** Run every planned request under concurrency/rate limits and return the evidence-safe record. */
export async function executeAttack(options: ExecuteAttackOptions): Promise<AttackResults> {
  const { spec, occurrences, plans } = options
  const now = options.now ?? (() => Date.now())
  // Abort-aware by default: an aborted wait clears its timer and resolves at once.
  const sleep =
    options.sleep ??
    ((ms: number, signal?: AbortSignal) =>
      signal === undefined
        ? delay(ms).then(() => undefined)
        : delay(ms, undefined, { signal }).then(
            () => undefined,
            () => undefined,
          ))
  const fetchImpl: AttackFetch = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const pacer = makePacer(spec.rate.ratePerSecond, now, sleep, options.signal)
  const records: (AttackAttemptRecord | undefined)[] = new Array(plans.length)

  const refusal = (plan: PlannedAttack, error: string): AttackAttemptRecord => ({
    index: plan.index,
    picks: plan.named,
    templates: templatesOf(spec, plan.named),
    durationMs: 0,
    hit: false,
    matched: [],
    error,
  })

  const runOne = async (plan: PlannedAttack): Promise<AttackAttemptRecord> => {
    const base = {
      index: plan.index,
      picks: plan.named,
      templates: templatesOf(spec, plan.named),
    }
    let values: (string | null)[]
    try {
      values = plan.occurrenceTemplates.map((template) => (template === null ? null : options.resolve(template)))
    } catch (error) {
      // SecretRefError names the reference only; a generic error is reduced to its name.
      const message = error instanceof SecretRefError ? error.message : `payload resolution failed (${errorName(error)})`
      return { ...base, durationMs: 0, hit: false, matched: [], error: message }
    }
    let built: ReturnType<typeof buildRequest>
    try {
      built = buildRequest(spec, occurrences, values)
    } catch (error) {
      const message = error instanceof Error ? error.message : "request build failed"
      return { ...base, durationMs: 0, hit: false, matched: [], error: message }
    }
    const started = now()
    const timeoutSignal = AbortSignal.timeout(spec.rate.timeoutMs)
    const signal = options.signal === undefined ? timeoutSignal : AbortSignal.any([options.signal, timeoutSignal])
    try {
      const response = await fetchImpl(built.url, {
        method: built.method,
        headers: built.headers,
        ...(built.body === undefined ? {} : { body: built.body }),
        redirect: "manual",
        signal,
      })
      const capped = await readCapped(response, MAX_RESPONSE_BYTES)
      const headersText = [...response.headers.entries()]
        .map(([name, value]) => `${name}: ${value}`)
        .join("\n")
      const view: ResponseView = {
        status: response.status,
        bodyLength: capped.bytes,
        body: capped.text,
        headersText,
      }
      const evaluation = evaluateHit(spec, view)
      return {
        ...base,
        status: response.status,
        bodyLength: capped.bytes,
        durationMs: now() - started,
        hit: evaluation.hit,
        matched: evaluation.matched,
        ...(evaluation.filtered.length > 0 ? { filtered: evaluation.filtered } : {}),
      }
    } catch (error) {
      const name = errorName(error)
      const aborted = options.signal?.aborted === true
      const label = aborted ? "aborted" : name === "TimeoutError" ? "timed out" : "request failed"
      return { ...base, durationMs: now() - started, hit: false, matched: [], error: `${label} (${name})` }
    }
  }

  const concurrency = Math.max(1, Math.min(spec.rate.concurrency, plans.length || 1))
  let cursor = 0
  // A getter: `aborted` can flip while a request is in flight, so TS must not narrow it.
  const isAborted = (): boolean => options.signal?.aborted === true
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = cursor
      cursor += 1
      if (i >= plans.length) return
      const plan = plans[i]!
      if (isAborted()) {
        records[i] = refusal(plan, "aborted (AbortError)")
        continue
      }
      await pacer.take()
      if (isAborted()) {
        records[i] = refusal(plan, "aborted (AbortError)")
        continue
      }
      records[i] = await runOne(plan)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))

  const requests = records.map((record, i) => {
    if (record !== undefined) return record
    const plan = plans[i]!
    return refusal(plan, "not executed")
  })
  const hits = requests.filter((record) => record.hit).length
  const errors = requests.filter((record) => record.error !== undefined).length
  return {
    schemaVersion: 1,
    spec: spec.name,
    mode: spec.mode,
    total: requests.length,
    hits,
    errors,
    requests,
  }
}
