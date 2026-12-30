/**
 * Response comparison for `replay diff`: status, case-insensitive header groups with sorted names,
 * full-body SHA-256 and a deterministic LCS line diff over a bounded body prefix.
 */
import crypto from "node:crypto"

import type { ReplayHeader, ReplayRecord, ReplayResponseOk } from "./store.ts"

export const MAX_DIFF_LINES = 500
export const MAX_DIFF_BYTES = 64 * 1024

export class ReplayDiffError extends Error {}

export interface HeaderDiff {
  added: ReplayHeader[]
  removed: ReplayHeader[]
  changed: { name: string; a: string[]; b: string[] }[]
}

export interface BodyLine {
  kind: "same" | "add" | "remove"
  text: string
}

export interface BodyDiff {
  same: boolean
  /** True when either recorded body hit the 1 MiB cap, so tails were not compared. */
  capped: boolean
  aLength: number
  bLength: number
  aHash: string
  bHash: string
  lines: BodyLine[]
  truncatedForDiff: boolean
}

export interface ReplayDiff {
  same: boolean
  status: { a: number; b: number; same: boolean }
  headers: HeaderDiff
  body: BodyDiff
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex")
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, "utf8")
}

interface HeaderGroup {
  name: string
  values: string[]
}

function groupHeaders(headers: readonly ReplayHeader[]): Map<string, HeaderGroup> {
  const groups = new Map<string, HeaderGroup>()
  for (const header of headers) {
    const key = header.name.toLowerCase()
    const existing = groups.get(key)
    if (existing === undefined) groups.set(key, { name: header.name, values: [header.value] })
    else existing.values.push(header.value)
  }
  return groups
}

function diffHeaders(a: readonly ReplayHeader[], b: readonly ReplayHeader[]): HeaderDiff {
  const aGroups = groupHeaders(a)
  const bGroups = groupHeaders(b)
  const keys = [...new Set([...aGroups.keys(), ...bGroups.keys()])].sort()
  const added: ReplayHeader[] = []
  const removed: ReplayHeader[] = []
  const changed: HeaderDiff["changed"] = []
  for (const key of keys) {
    const left = aGroups.get(key)
    const right = bGroups.get(key)
    if (left === undefined && right !== undefined) {
      for (const value of right.values) added.push({ name: right.name, value })
    } else if (right === undefined && left !== undefined) {
      for (const value of left.values) removed.push({ name: left.name, value })
    } else if (left !== undefined && right !== undefined) {
      const differs =
        left.values.length !== right.values.length ||
        left.values.some((value, index) => value !== right.values[index])
      if (differs) changed.push({ name: left.name, a: left.values, b: right.values })
    }
  }
  return { added, removed, changed }
}

/** A bounded prefix of the body's lines: at most 500 lines and 64 KiB. */
function prefixLines(text: string): { lines: string[]; truncated: boolean } {
  if (text === "") return { lines: [], truncated: false }
  const all = text.split("\n")
  const lines: string[] = []
  let bytes = 0
  let truncated = false
  for (let index = 0; index < all.length; index += 1) {
    const line = all[index]!
    const cost = byteLength(line) + (index > 0 ? 1 : 0)
    if (lines.length >= MAX_DIFF_LINES || bytes + cost > MAX_DIFF_BYTES) {
      truncated = true
      break
    }
    lines.push(line)
    bytes += cost
  }
  return { lines, truncated }
}

function lcsLines(a: readonly string[], b: readonly string[]): BodyLine[] {
  const n = a.length
  const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const out: BodyLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]! })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: "remove", text: a[i]! })
      i += 1
    } else {
      out.push({ kind: "add", text: b[j]! })
      j += 1
    }
  }
  while (i < n) {
    out.push({ kind: "remove", text: a[i]! })
    i += 1
  }
  while (j < m) {
    out.push({ kind: "add", text: b[j]! })
    j += 1
  }
  return out
}

function diffBody(a: string, b: string, capped: boolean): BodyDiff {
  const aHash = sha256(a)
  const bHash = sha256(b)
  const aLength = byteLength(a)
  const bLength = byteLength(b)
  const same = aHash === bHash && aLength === bLength
  const left = prefixLines(a)
  const right = prefixLines(b)
  return {
    same,
    capped,
    aLength,
    bLength,
    aHash,
    bHash,
    lines: lcsLines(left.lines, right.lines),
    truncatedForDiff: left.truncated || right.truncated,
  }
}

/** Compare two captured responses: status, headers and body; `same` is true only when all match. */
export function diffResponses(a: ReplayResponseOk, b: ReplayResponseOk): ReplayDiff {
  const headers = diffHeaders(a.headers, b.headers)
  const body = diffBody(a.body, b.body, a.bodyCapped || b.bodyCapped)
  const statusSame = a.status === b.status
  const same =
    statusSame &&
    headers.added.length === 0 &&
    headers.removed.length === 0 &&
    headers.changed.length === 0 &&
    body.same
  return { same, status: { a: a.status, b: b.status, same: statusSame }, headers, body }
}

/** Compare two replay records; a record whose request failed has no response to compare. */
export function diffReplays(a: ReplayRecord, b: ReplayRecord): ReplayDiff {
  if (!a.response.ok) {
    throw new ReplayDiffError(`replay ${a.replayId} has no captured response: ${a.response.error}`)
  }
  if (!b.response.ok) {
    throw new ReplayDiffError(`replay ${b.replayId} has no captured response: ${b.response.error}`)
  }
  return diffResponses(a.response, b.response)
}

/** Escape ASCII control characters (terminal escapes included) so untrusted text renders inert. */
export function escapeControlCharacters(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, (ch) =>
    `\\x${ch.charCodeAt(0).toString(16).padStart(2, "0")}`,
  )
}

function preview(value: string): string {
  const safe = escapeControlCharacters(value)
  return safe.length > 80 ? `${safe.slice(0, 80)}…` : safe
}

/** A deterministic text rendering of a replay diff. */
export function renderReplayDiff(diff: ReplayDiff): string {
  const out: string[] = []
  out.push(`status: ${diff.status.a} -> ${diff.status.b}${diff.status.same ? " (same)" : " (changed)"}`)
  const { added, removed, changed } = diff.headers
  if (added.length === 0 && removed.length === 0 && changed.length === 0) {
    out.push("headers: same")
  } else {
    out.push("headers:")
    for (const header of removed) out.push(`  - ${preview(header.name)}: ${preview(header.value)}`)
    for (const header of added) out.push(`  + ${preview(header.name)}: ${preview(header.value)}`)
    for (const header of changed) {
      out.push(
        `  ~ ${preview(header.name)}: ${preview(header.a.join(", "))} -> ${preview(header.b.join(", "))}`,
      )
    }
  }
  const { body } = diff
  const notes: string[] = []
  if (body.truncatedForDiff) notes.push("diff limited to a 500-line/64 KiB prefix")
  if (body.capped) notes.push("body capped at 1 MiB; tails not compared")
  const limit = notes.length === 0 ? "" : ` [${notes.join("; ")}]`
  out.push(
    `body: ${body.same ? "same" : "changed"} (${body.aLength} -> ${body.bLength} bytes, sha256 ${body.aHash.slice(0, 12)} -> ${body.bHash.slice(0, 12)})${limit}`,
  )
  if (!body.same) {
    for (const line of body.lines) {
      const prefix = line.kind === "same" ? "  " : line.kind === "add" ? "+ " : "- "
      out.push(`${prefix}${preview(line.text)}`)
    }
  }
  return out.join("\n")
}
