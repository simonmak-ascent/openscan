/**
 * Pure attack planning: marker occurrences, the four Intruder-style modes, the request cap and a
 * single-pass request builder that asserts the built URL stays on the template's origin and path.
 *
 * Payloads stay as raw templates here; secret references are resolved per request by the executor.
 */
import type { AttackSpec } from "./spec.ts"
import { MARKER, markersIn, queryOf } from "./spec.ts"

export const MAX_ATTACK_REQUESTS = 10_000

export class AttackPlanError extends Error {}

export interface MarkerOccurrence {
  name: string
  where: "query" | "header" | "body"
  /** The header name for a header occurrence. */
  header?: string
}

export interface NamedPick {
  name: string
  payloadIndex: number | null
}

export interface PlannedAttack {
  index: number
  /** One payload index per occurrence (null = the empty string), in occurrence order. */
  occurrencePicks: (number | null)[]
  /** Distinct marker names with the payload index each carries (null when untouched). */
  named: NamedPick[]
  /** Raw payload templates per occurrence (null = empty string); refs still unresolved. */
  occurrenceTemplates: (string | null)[]
}

/** Marker occurrences in document order: query, header values, then body. */
export function attackOccurrences(spec: AttackSpec): MarkerOccurrence[] {
  const out: MarkerOccurrence[] = []
  for (const name of markersIn(queryOf(spec.request.url))) out.push({ name, where: "query" })
  for (const [header, value] of Object.entries(spec.request.headers ?? {})) {
    for (const name of markersIn(value)) out.push({ name, where: "header", header })
  }
  if (spec.request.body !== undefined) {
    for (const name of markersIn(spec.request.body)) out.push({ name, where: "body" })
  }
  return out
}

/** Distinct marker names in order of first occurrence. */
export function distinctNames(occurrences: readonly MarkerOccurrence[]): string[] {
  const seen = new Set<string>()
  for (const occurrence of occurrences) seen.add(occurrence.name)
  return [...seen]
}

/**
 * The number of requests `spec` would send, without building them; throws `AttackPlanError` when
 * the mode is invalid (battering-ram with more than one marker) or the plan exceeds the cap.
 */
export function countAttackRequests(spec: AttackSpec): number {
  const occurrences = attackOccurrences(spec)
  const names = distinctNames(occurrences)
  const size = (name: string): number => spec.payloads[name]?.length ?? 0
  if (spec.mode === "sniper") {
    return occurrences.reduce((sum, occurrence) => sum + size(occurrence.name), 0)
  }
  if (spec.mode === "battering-ram") {
    if (names.length !== 1) {
      throw new AttackPlanError("battering-ram needs exactly one marker name")
    }
    return size(names[0]!)
  }
  if (spec.mode === "pitchfork") {
    return names.length === 0 ? 0 : Math.min(...names.map(size))
  }
  return names.reduce((product, name) => {
    const next = product * size(name)
    return next > MAX_ATTACK_REQUESTS ? MAX_ATTACK_REQUESTS + 1 : next
  }, 1)
}

/** Build every planned request for `spec`; throws when over the cap or the mode is invalid. */
export function planAttack(spec: AttackSpec): PlannedAttack[] {
  const occurrences = attackOccurrences(spec)
  const names = distinctNames(occurrences)
  const payloads = spec.payloads
  const emit = (picks: (number | null)[], named: NamedPick[]): PlannedAttack => ({
    index: 0,
    occurrencePicks: picks,
    named,
    occurrenceTemplates: occurrences.map((occurrence, at) => {
      const pick = picks[at]
      if (pick === null) return null
      return payloads[occurrence.name]?.[pick] ?? null
    }),
  })

  const plans: PlannedAttack[] = []
  const push = (plan: PlannedAttack): void => {
    if (plans.length >= MAX_ATTACK_REQUESTS) {
      throw new AttackPlanError(
        `attack plan exceeds ${MAX_ATTACK_REQUESTS} requests; narrow the payload sets or the mode`,
      )
    }
    plans.push({ ...plan, index: plans.length })
  }

  if (spec.mode === "sniper") {
    occurrences.forEach((occurrence, at) => {
      const size = payloads[occurrence.name]?.length ?? 0
      for (let p = 0; p < size; p += 1) {
        const picks: (number | null)[] = occurrences.map(() => null)
        picks[at] = p
        push(emit(picks, [{ name: occurrence.name, payloadIndex: p }]))
      }
    })
    return plans
  }

  if (spec.mode === "battering-ram") {
    if (names.length !== 1) throw new AttackPlanError("battering-ram needs exactly one marker name")
    const name = names[0]!
    const size = payloads[name]?.length ?? 0
    for (let p = 0; p < size; p += 1) {
      push(
        emit(
          occurrences.map(() => p),
          [{ name, payloadIndex: p }],
        ),
      )
    }
    return plans
  }

  if (spec.mode === "pitchfork") {
    const length = names.length === 0 ? 0 : Math.min(...names.map((name) => payloads[name]?.length ?? 0))
    for (let i = 0; i < length; i += 1) {
      push(
        emit(
          occurrences.map(() => i),
          names.map((name) => ({ name, payloadIndex: i })),
        ),
      )
    }
    return plans
  }

  // cluster-bomb: the Cartesian product over distinct marker names, in first-occurrence order.
  const picksFor = (combination: number[]): (number | null)[] =>
    occurrences.map((occurrence) => combination[names.indexOf(occurrence.name)] ?? null)
  const namedFor = (combination: number[]): NamedPick[] =>
    names.map((name, at) => ({ name, payloadIndex: combination[at] ?? null }))
  const total = names.reduce((product, name) => product * (payloads[name]?.length ?? 0), 1)
  if (total > MAX_ATTACK_REQUESTS) {
    throw new AttackPlanError(
      `attack plan exceeds ${MAX_ATTACK_REQUESTS} requests; narrow the payload sets or the mode`,
    )
  }
  const step = (position: number, combination: number[]): void => {
    if (position === names.length) {
      push(emit(picksFor(combination), namedFor(combination)))
      return
    }
    const size = payloads[names[position]!]?.length ?? 0
    for (let value = 0; value < size; value += 1) {
      step(position + 1, [...combination, value])
    }
  }
  if (names.length > 0) step(0, [])
  return plans
}

export interface BuiltRequest {
  method: string
  url: string
  headers: Record<string, string>
  body?: string
}

/** One-pass substitution: values are inserted literally and never rescanned for markers. */
function substitute(text: string, takeValue: () => string | null): string {
  return text.replace(MARKER, () => takeValue() ?? "")
}

/**
 * Assert a built URL stays on the template's origin and path, is http(s) and carries no
 * credentials or fragment. Returns the parsed URL.
 */
export function assertSameOriginAndPath(builtUrl: string, templateUrl: string): URL {
  const built = new URL(builtUrl)
  const template = new URL(templateUrl)
  if (built.protocol !== "http:" && built.protocol !== "https:") {
    throw new AttackPlanError(`attack URL must be http(s): ${built.protocol}`)
  }
  if (built.username !== "" || built.password !== "") {
    throw new AttackPlanError("attack URL must not carry credentials")
  }
  if (built.hash !== "") throw new AttackPlanError("attack URL must not carry a fragment")
  if (built.origin !== template.origin) {
    throw new AttackPlanError(`attack URL escaped the template origin: ${built.origin}`)
  }
  if (built.pathname !== template.pathname) {
    throw new AttackPlanError(`attack URL escaped the template path: ${built.pathname}`)
  }
  return built
}

/**
 * Build the concrete request for one planned row from resolved occurrence values (null = empty).
 * Throws `AttackPlanError` when the built URL or a header value carries a control character,
 * which can happen after a `{file:path}` / `{env:NAME}` reference resolves.
 */
export function buildRequest(
  spec: AttackSpec,
  occurrences: readonly MarkerOccurrence[],
  values: readonly (string | null)[],
): BuiltRequest {
  if (values.length !== occurrences.length) {
    throw new AttackPlanError("attack planner: value count does not match occurrences")
  }
  let cursor = 0
  const nextValue = (): string | null => {
    const value = values[cursor] ?? null
    cursor += 1
    return value
  }
  const url = spec.request.url
  const queryAt = url.indexOf("?")
  const base = queryAt === -1 ? url : url.slice(0, queryAt)
  const query = queryAt === -1 ? "" : url.slice(queryAt + 1)
  const builtUrl = queryAt === -1 ? base : `${base}?${substitute(query, nextValue)}`
  if (/[\0\r\n]/.test(builtUrl)) {
    throw new AttackPlanError("resolved payload contains a control character in the URL")
  }
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(spec.request.headers ?? {})) {
    const substituted = substitute(value, nextValue)
    if (/[\0\r\n]/.test(substituted)) {
      throw new AttackPlanError(`resolved payload contains a control character in header ${name}`)
    }
    headers[name] = substituted
  }
  let body: string | undefined
  if (spec.request.body !== undefined) {
    body = substitute(spec.request.body, nextValue)
  }
  if (cursor !== occurrences.length) {
    throw new AttackPlanError("attack planner: occurrence count does not match the template")
  }
  assertSameOriginAndPath(builtUrl, url)
  return {
    method: spec.request.method,
    url: builtUrl,
    headers,
    ...(body === undefined ? {} : { body }),
  }
}
