/**
 * Autorize-style authorization replay helpers: merge low-privilege header overrides onto a built
 * request, hash response bodies, compare the privileged baseline with the unprivileged response,
 * and shape the evidence-safe record.
 *
 * The record carries authz header NAMES with a set/remove action — never a header value in any
 * form (literal, raw template or resolved) — and no response body or response headers.
 */
import crypto from "node:crypto"

import type { AttackMode } from "./spec.ts"
import type { NamedPick } from "./plan.ts"

export class AuthzError extends Error {}

export interface AuthzHeaderAction {
  name: string
  /** `set` overrides/adds the header for the unprivileged request; `remove` deletes it. */
  action: "set" | "remove"
}

export interface AuthzSideRecord {
  status?: number
  bodyLength?: number
  bodyHash?: string
  durationMs: number
  error?: string
}

export interface AuthzBaselineRecord extends AuthzSideRecord {
  hit: boolean
  matched: string[]
  filtered?: string[]
}

export interface AuthzPairRecord {
  index: number
  picks: NamedPick[]
  /** Raw payload templates (references intact), as the existing attack evidence records them. */
  templates: Record<string, string | null>
  /** Sorted authz header names with their action; never a value. */
  headerActions: AuthzHeaderAction[]
  baseline: AuthzBaselineRecord
  /** null when the baseline was not a hit, so no unprivileged request was sent. */
  unprivileged: AuthzSideRecord | null
  bypass: boolean
  basis?: "hash" | "length"
}

export interface AuthzResults {
  schemaVersion: 1
  spec: string
  mode: AttackMode
  total: number
  bypasses: number
  errors: number
  requests: AuthzPairRecord[]
}

/** Lowercase 64-hex SHA-256 over the UTF-8 body text. */
export function bodyHash(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex")
}

/** Sorted authz header names with a `set`/`remove` action — never a value. */
export function authzHeaderActions(headers: Readonly<Record<string, string>>): AuthzHeaderAction[] {
  return Object.keys(headers)
    .map(
      (name): AuthzHeaderAction => ({
        name,
        action: headers[name] === "" ? "remove" : "set",
      }),
    )
    .sort((a, b) => {
      const lower = a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      return lower !== 0 ? lower : a.name.localeCompare(b.name)
    })
}

/**
 * Merge resolved `authz.headers` onto the baseline headers, case-insensitively: an empty template
 * removes the header, any other template overrides or adds it. A resolved value containing NUL, CR
 * or LF is refused with a message naming the header only (never the value).
 */
export function mergeAuthzHeaders(
  baselineHeaders: Readonly<Record<string, string>>,
  authzHeaders: Readonly<Record<string, string>>,
  resolve: (template: string) => string,
): Record<string, string> {
  const out: Record<string, string> = { ...baselineHeaders }
  for (const [name, template] of Object.entries(authzHeaders)) {
    for (const existing of Object.keys(out)) {
      if (existing.toLowerCase() === name.toLowerCase()) delete out[existing]
    }
    if (template === "") continue
    const value = resolve(template)
    if (/[\0\r\n]/.test(value)) {
      throw new AuthzError(`authz header ${name} resolved to a value with a control character`)
    }
    out[name] = value
  }
  return out
}

export interface AuthzComparison {
  bypass: boolean
  basis?: "hash" | "length"
}

export interface AuthzBody {
  status: number
  bodyLength: number
  bodyHash: string
}

/**
 * A bypass is the same status and the same body hash; only when `tolerancePercent` is above 0 does
 * a body length within that percentage of the baseline also count (basis `length`).
 */
export function compareAuthz(
  baseline: AuthzBody,
  unprivileged: AuthzBody,
  tolerancePercent: number,
): AuthzComparison {
  if (baseline.status !== unprivileged.status) return { bypass: false }
  if (baseline.bodyHash === unprivileged.bodyHash) return { bypass: true, basis: "hash" }
  if (tolerancePercent > 0 && baseline.bodyLength > 0) {
    const diff = Math.abs(unprivileged.bodyLength - baseline.bodyLength)
    if (diff * 100 <= tolerancePercent * baseline.bodyLength) return { bypass: true, basis: "length" }
  }
  return { bypass: false }
}
