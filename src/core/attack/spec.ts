/**
 * Attack spec: a strict, schemaVersion 1 description of one templated HTTP request, its
 * Intruder-style §marker§ payload sets, the attack mode and optional match/filter predicates.
 *
 * A spec is operator-authored configuration, never target data. Parsing fails closed: a bad
 * marker, a marker in the URL origin or path, a forbidden transport header, a payload with a
 * control character or a malformed secret reference is refused before any request is sent.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { Severity } from "../plugin.ts"
import { secretRefSyntaxProblem } from "../secret-ref.ts"

export const MAX_ATTACK_SPEC_BYTES = 1024 * 1024
export const MAX_ATTACK_BODY = 256 * 1024
export const MAX_PAYLOAD_ENTRIES = 1000
export const MAX_PAYLOAD_LENGTH = 4096
export const MARKER = /§([A-Za-z][A-Za-z0-9_-]*)§/g
export const MARKER_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/
/** Node's fetch rejects these methods, so they are refused at parse instead of at request time. */
export const REFUSED_METHODS = new Set(["CONNECT", "TRACE", "TRACK"])
/** fetch recomputes transport headers; refusing them also blocks request smuggling. */
export const REFUSED_HEADERS = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "expect",
  "upgrade",
  "te",
])

export class AttackSpecError extends Error {}

export const AttackModeSchema = z.enum(["sniper", "battering-ram", "pitchfork", "cluster-bomb"])
export type AttackMode = z.infer<typeof AttackModeSchema>

const SeveritySchema = z.enum(["info", "low", "medium", "high", "critical"])

const MethodSchema = z
  .string()
  .min(1)
  .max(20)
  .regex(/^[A-Z]+$/, "must be an uppercase HTTP method")
  .refine((value) => !REFUSED_METHODS.has(value), "method is not supported by fetch")

const UrlSchema = z
  .string()
  .min(1)
  .max(4096)
  .superRefine((value, ctx) => {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      ctx.addIssue({ code: "custom", message: "must be a valid URL" })
      return
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "must be an http(s) URL" })
    }
    if (url.username !== "" || url.password !== "") {
      ctx.addIssue({ code: "custom", message: "must not carry credentials" })
    }
    if (url.hash !== "") ctx.addIssue({ code: "custom", message: "must not carry a fragment" })
    const queryAt = value.indexOf("?")
    const base = queryAt === -1 ? value : value.slice(0, queryAt)
    if (base.includes("§")) {
      ctx.addIssue({
        code: "custom",
        message: "markers are allowed only in the query string, header values and the body",
      })
    }
  })

const HeaderNameSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/, "must be an HTTP header name")
  .refine((name) => !REFUSED_HEADERS.has(name.toLowerCase()), "header is reserved by the transport")
const HeaderValueSchema = z
  .string()
  .max(8192)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")

export const MAX_AUTHZ_HEADERS = 32

/** An `authz.headers` value: an override, an empty string (remove the header), or a reference. */
const AuthzHeaderValueSchema = z
  .string()
  .max(8192)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")
  .refine((value) => !value.includes("§"), "must not contain a § marker")
  .refine(
    (value) => secretRefSyntaxProblem(value) === undefined,
    "must carry well-formed secret references",
  )

const AuthzSchema = z
  .object({
    headers: z
      .record(HeaderNameSchema, AuthzHeaderValueSchema)
      .refine(
        (headers) => Object.keys(headers).length >= 1 && Object.keys(headers).length <= MAX_AUTHZ_HEADERS,
        `must have between 1 and ${MAX_AUTHZ_HEADERS} headers`,
      ),
    lengthTolerancePercent: z.number().min(0).max(100).optional(),
  })
  .strict()

const RequestSchema = z
  .object({
    method: MethodSchema,
    url: UrlSchema,
    headers: z.record(HeaderNameSchema, HeaderValueSchema).optional(),
    body: z
      .string()
      .max(MAX_ATTACK_BODY)
      .refine((value) => !value.includes("\0"), "must not contain NUL")
      .optional(),
  })
  .strict()

const PayloadSchema = z
  .string()
  .max(MAX_PAYLOAD_LENGTH)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")
  .refine(
    (value) => secretRefSyntaxProblem(value) === undefined,
    "must carry well-formed secret references",
  )

const PayloadsSchema = z.record(
  z.string().regex(MARKER_NAME, "must be a marker name"),
  z.array(PayloadSchema).min(1).max(MAX_PAYLOAD_ENTRIES),
)

const RateSchema = z
  .object({
    concurrency: z.number().int().min(1).max(16).default(1),
    ratePerSecond: z.number().gt(0).lte(1000).optional(),
    timeoutMs: z.number().int().min(500).max(60000).default(10000),
  })
  .strict()

function regexField(label: string) {
  return z
    .string()
    .min(1)
    .max(500)
    .refine((value) => {
      try {
        new RegExp(value)
        return true
      } catch {
        return false
      }
    }, `${label} must be a valid regular expression`)
}

const MatcherBase = {
  status: z.array(z.number().int().min(100).max(599)).min(1).max(50).optional(),
  minLength: z.number().int().min(0).optional(),
  maxLength: z.number().int().min(0).optional(),
  bodyIncludes: z.array(z.string().min(1).max(500)).min(1).max(50).optional(),
  bodyRegex: regexField("bodyRegex").optional(),
  headerRegex: regexField("headerRegex").optional(),
}

function matcherSchema(label: string) {
  return z
    .object(MatcherBase)
    .strict()
    .refine((value) => Object.keys(value).length > 0, `${label} must declare at least one predicate`)
}

export interface AttackMatcher {
  status?: number[]
  minLength?: number
  maxLength?: number
  bodyIncludes?: string[]
  bodyRegex?: string
  headerRegex?: string
}

export interface AttackRequest {
  method: string
  url: string
  headers?: Record<string, string>
  body?: string
}

export interface AttackRate {
  concurrency: number
  ratePerSecond?: number
  timeoutMs: number
}

export interface AttackAuthz {
  headers: Record<string, string>
  lengthTolerancePercent?: number
}

export interface AttackSpec {
  schemaVersion: 1
  name: string
  severity: Severity
  request: AttackRequest
  payloads: Record<string, string[]>
  mode: AttackMode
  rate: AttackRate
  match?: AttackMatcher
  filter?: AttackMatcher
  authz?: AttackAuthz
}

const AttackSpecSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1).max(100),
    severity: SeveritySchema.default("medium"),
    request: RequestSchema,
    payloads: PayloadsSchema,
    mode: AttackModeSchema,
    rate: RateSchema.default({ concurrency: 1, timeoutMs: 10000 }),
    match: matcherSchema("match").optional(),
    filter: matcherSchema("filter").optional(),
    authz: AuthzSchema.optional(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    const names = markersInRequest(spec.request)
    if (names.length === 0) {
      ctx.addIssue({ code: "custom", path: ["request"], message: "attack spec needs at least one §marker§" })
    }
    if (spec.request.headers !== undefined) {
      for (const [name, value] of Object.entries(spec.request.headers)) {
        if (name.includes("§") || hasMalformedMarker(value)) {
          ctx.addIssue({ code: "custom", path: ["request", "headers", name], message: "malformed marker" })
        }
      }
    }
    if (hasMalformedMarker(queryOf(spec.request.url))) {
      ctx.addIssue({ code: "custom", path: ["request", "url"], message: "malformed marker in query" })
    }
    if (spec.request.body !== undefined && hasMalformedMarker(spec.request.body)) {
      ctx.addIssue({ code: "custom", path: ["request", "body"], message: "malformed marker in body" })
    }
    const declared = new Set(Object.keys(spec.payloads))
    for (const name of new Set(names)) {
      if (!declared.has(name)) {
        ctx.addIssue({ code: "custom", path: ["payloads"], message: `marker §${name}§ has no payload set` })
      }
    }
    for (const name of declared) {
      if (!names.includes(name)) {
        ctx.addIssue({ code: "custom", path: ["payloads", name], message: `payload set ${name} is unused` })
      }
    }
    if (spec.request.body !== undefined && ["GET", "HEAD"].includes(spec.request.method)) {
      ctx.addIssue({ code: "custom", path: ["request", "body"], message: `${spec.request.method} must not carry a body` })
    }
    if (spec.authz !== undefined) {
      const seen = new Set<string>()
      for (const name of Object.keys(spec.authz.headers)) {
        const lower = name.toLowerCase()
        if (seen.has(lower)) {
          ctx.addIssue({
            code: "custom",
            path: ["authz", "headers", name],
            message: "duplicate header name (case-insensitive)",
          })
        }
        seen.add(lower)
      }
    }
  })

/** The part of a URL after the first `?` (the fragment is refused, so this is the query). */
export function queryOf(url: string): string {
  const at = url.indexOf("?")
  return at === -1 ? "" : url.slice(at + 1)
}

/** Every marker name in `text`, in order (the marker may repeat). */
export function markersIn(text: string): string[] {
  return [...text.matchAll(MARKER)].map((match) => match[1]!)
}

/** True when a `§` remains once the well-formed markers are removed. */
export function hasMalformedMarker(text: string): boolean {
  return text.replace(MARKER, "").includes("§")
}

/** Marker names occurring in the request, in document order: query, header values, then body. */
export function markersInRequest(request: AttackRequest): string[] {
  const names = markersIn(queryOf(request.url))
  for (const value of Object.values(request.headers ?? {})) names.push(...markersIn(value))
  if (request.body !== undefined) names.push(...markersIn(request.body))
  return names
}

/** Parse raw JSON as an attack spec; `label` names the source in the error message. */
export function parseAttackSpec(raw: unknown, label = "attack spec"): AttackSpec {
  const parsed = AttackSpecSchema.safeParse(raw)
  if (!parsed.success) {
    throw new AttackSpecError(`${label}: ${z.prettifyError(parsed.error)}`)
  }
  return parsed.data as AttackSpec
}

/** Load and validate a spec file; errors name the file and never echo a payload value. */
export function loadAttackSpec(file: string): AttackSpec {
  const resolved = path.resolve(file)
  let stat: fs.Stats
  try {
    stat = fs.statSync(resolved)
  } catch {
    throw new AttackSpecError(`attack spec not found: ${resolved}`)
  }
  if (!stat.isFile()) throw new AttackSpecError(`attack spec is not a regular file: ${resolved}`)
  if (stat.size > MAX_ATTACK_SPEC_BYTES) {
    throw new AttackSpecError(`attack spec is larger than ${MAX_ATTACK_SPEC_BYTES} bytes: ${resolved}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(resolved, "utf8"))
  } catch {
    throw new AttackSpecError(`attack spec is not valid JSON: ${resolved}`)
  }
  return parseAttackSpec(raw, resolved)
}
