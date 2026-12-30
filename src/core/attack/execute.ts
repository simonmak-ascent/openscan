/**
 * Bounded attack execution: match/filter evaluation, a concurrency pool with an optional pacer,
 * a fetch executor (redirects not followed, timeout, 1 MiB response cap) and record types that
 * carry no bodies, headers or resolved payload values.
 */
import { setTimeout as delay } from "node:timers/promises"

import type { AttackMatcher, AttackMode, AttackSpec } from "./spec.ts"
import { buildRequest, type BuiltRequest, type MarkerOccurrence, type NamedPick, type PlannedAttack } from "./plan.ts"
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

export interface SendOnceOptions {
  timeoutMs: number
  signal?: AbortSignal
  fetchImpl?: AttackFetch
  now?: () => number
}

export type SendOnceResult =
  | {
      ok: true
      status: number
      bodyLength: number
      body: string
      headersText: string
      /** Each `Set-Cookie` response line separately, in wire order. */
      setCookies: string[]
      durationMs: number
    }
  | { ok: false; error: string; durationMs: number }

/** The default abort-aware sleep: an aborted wait clears its timer and resolves at once. */
export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return signal === undefined
    ? delay(ms).then(() => undefined)
    : delay(ms, undefined, { signal }).then(
        () => undefined,
        () => undefined,
      )
}

/** Send one built request: redirects are not followed, the timeout composes with the signal. */
export async function sendOnce(
  built: BuiltRequest,
  options: SendOnceOptions,
): Promise<SendOnceResult> {
  const now = options.now ?? (() => Date.now())
  const fetchImpl: AttackFetch = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const started = now()
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs)
  const signal =
    options.signal === undefined ? timeoutSignal : AbortSignal.any([options.signal, timeoutSignal])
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
    const setCookies = response.headers.getSetCookie()
    return {
      ok: true,
      status: response.status,
      bodyLength: capped.bytes,
      body: capped.text,
      headersText,
      setCookies,
      durationMs: now() - started,
    }
  } catch (error) {
    const name = errorName(error)
    const aborted = options.signal?.aborted === true
    const label = aborted ? "aborted" : name === "TimeoutError" ? "timed out" : "request failed"
    return { ok: false, durationMs: now() - started, error: `${label} (${name})` }
  }
}

export interface AttackRuntime {
  signal?: AbortSignal
  fetchImpl: AttackFetch
  now: () => number
}

/** Send one built request with the spec's timeout and the shared runtime (signal, fetch, clock). */
export function sendBuilt(
  built: BuiltRequest,
  timeoutMs: number,
  runtime: AttackRuntime,
): Promise<SendOnceResult> {
  return sendOnce(built, {
    timeoutMs,
    ...(runtime.signal === undefined ? {} : { signal: runtime.signal }),
    fetchImpl: runtime.fetchImpl,
    now: runtime.now,
  })
}

/**
 * Run `task` for every plan under the concurrency bound, the shared pacer and the abort checks;
 * an aborted or unexecuted plan gets a `refusal` record.
 */
export async function runPlans<T>(
  plans: readonly PlannedAttack[],
  concurrency: number,
  pacer: Pacer,
  isAborted: () => boolean,
  task: (plan: PlannedAttack) => Promise<T>,
  refusal: (plan: PlannedAttack, error: string) => T,
): Promise<T[]> {
  const records: (T | undefined)[] = new Array(plans.length)
  let cursor = 0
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
      records[i] = await task(plan)
    }
  }
  const width = Math.max(1, Math.min(concurrency, plans.length || 1))
  await Promise.all(Array.from({ length: width }, () => worker()))
  return plans.map((plan, i) => records[i] ?? refusal(plan, "not executed"))
}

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

export function templatesOf(spec: AttackSpec, named: readonly NamedPick[]): Record<string, string | null> {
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

export interface Pacer {
  take(): Promise<void>
}

export function makePacer(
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
  const sleep = options.sleep ?? defaultSleep
  const fetchImpl: AttackFetch = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const runtime: AttackRuntime = {
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    fetchImpl,
    now,
  }
  const pacer = makePacer(spec.rate.ratePerSecond, now, sleep, options.signal)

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
    const sent = await sendBuilt(built, spec.rate.timeoutMs, runtime)
    if (!sent.ok) {
      return { ...base, durationMs: sent.durationMs, hit: false, matched: [], error: sent.error }
    }
    const view: ResponseView = {
      status: sent.status,
      bodyLength: sent.bodyLength,
      body: sent.body,
      headersText: sent.headersText,
    }
    const evaluation = evaluateHit(spec, view)
    return {
      ...base,
      status: sent.status,
      bodyLength: sent.bodyLength,
      durationMs: sent.durationMs,
      hit: evaluation.hit,
      matched: evaluation.matched,
      ...(evaluation.filtered.length > 0 ? { filtered: evaluation.filtered } : {}),
    }
  }

  // A getter: `aborted` can flip while a request is in flight, so TS must not narrow it.
  const requests = await runPlans(
    plans,
    spec.rate.concurrency,
    pacer,
    () => options.signal?.aborted === true,
    runOne,
    refusal,
  )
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
