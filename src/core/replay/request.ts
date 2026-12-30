/**
 * Saved raw HTTP request parsing, strict JSON edit application and secret-reference handling for
 * the `replay` command.
 *
 * The effective request (after edits, references left intact) is what the record keeps. Validation,
 * secret resolution and scope checks run on the in-memory wire request built from it.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { BuiltRequest } from "../attack/plan.ts"
import { escapeControlCharacters } from "./diff.ts"
import { REFUSED_HEADERS, REFUSED_METHODS } from "../attack/spec.ts"
import {
  collectSecretRefs,
  resolveSecretRefs,
  secretRefProblem,
  secretRefSyntaxProblem,
  type SecretRef,
} from "../secret-ref.ts"

export const MAX_REPLAY_FILE_BYTES = 1024 * 1024
export const MAX_REPLAY_BODY_BYTES = 1024 * 1024

export class ReplayRequestError extends Error {}

const METHOD = /^[A-Z]+$/
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const AUTHORITY_OF = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]*)/
const CONTROL = /[\0\r\n]/

/** Check a URL string's syntax, references (never in the authority) and http(s) shape. */
export function validateReplayUrl(url: string, label = "replay request"): URL {
  if (CONTROL.test(url)) throw new ReplayRequestError(`${label}: URL contains a control character`)
  const authority = AUTHORITY_OF.exec(url)?.[1] ?? ""
  if (authority.includes("{") || collectSecretRefs(authority).length > 0) {
    throw new ReplayRequestError(`${label}: secret references are not allowed in the URL authority`)
  }
  const syntax = secretRefSyntaxProblem(url)
  if (syntax !== undefined) throw new ReplayRequestError(`${label}: URL: ${syntax}`)
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ReplayRequestError(`${label}: URL is not valid`)
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ReplayRequestError(`${label}: URL must be http(s)`)
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new ReplayRequestError(`${label}: URL must not carry credentials`)
  }
  if (parsed.hash !== "") throw new ReplayRequestError(`${label}: URL must not carry a fragment`)
  return parsed
}

function validateHeaderValue(label: string, name: string, value: string): void {
  if (CONTROL.test(value)) {
    throw new ReplayRequestError(`${label}: header ${name} must not contain NUL, CR or LF`)
  }
  const syntax = secretRefSyntaxProblem(value)
  if (syntax !== undefined) throw new ReplayRequestError(`${label}: header ${name}: ${syntax}`)
}

/** Validate a complete effective request (after edits, before resolution). */
export function validateReplayRequest(request: BuiltRequest, label = "replay request"): void {
  if (!METHOD.test(request.method) || REFUSED_METHODS.has(request.method)) {
    throw new ReplayRequestError(`${label}: method ${request.method} is not supported`)
  }
  validateReplayUrl(request.url, label)
  for (const [name, value] of Object.entries(request.headers)) {
    if (!HEADER_NAME.test(name)) {
      throw new ReplayRequestError(`${label}: invalid header name ${escapeControlCharacters(name)}`)
    }
    if (REFUSED_HEADERS.has(name.toLowerCase())) {
      throw new ReplayRequestError(`${label}: header ${name} is reserved by the transport`)
    }
    validateHeaderValue(label, name, value)
  }
  if (request.body !== undefined) {
    if (request.body.includes("\0")) throw new ReplayRequestError(`${label}: body must not contain NUL`)
    if (request.method === "GET" || request.method === "HEAD") {
      throw new ReplayRequestError(`${label}: ${request.method} must not carry a body`)
    }
    const syntax = secretRefSyntaxProblem(request.body)
    if (syntax !== undefined) throw new ReplayRequestError(`${label}: body: ${syntax}`)
  }
}

/** Parse a saved raw HTTP request (request line, headers, blank line, optional body). */
export function parseRawRequest(text: string, label = "request"): BuiltRequest {
  if (text.includes("\0")) throw new ReplayRequestError(`${label}: contains a NUL byte`)
  if (Buffer.byteLength(text, "utf8") > MAX_REPLAY_FILE_BYTES) {
    throw new ReplayRequestError(`${label}: larger than ${MAX_REPLAY_FILE_BYTES} bytes`)
  }
  const normalised = text.replace(/\r\n/g, "\n")
  if (normalised.includes("\r")) throw new ReplayRequestError(`${label}: contains a bare carriage return`)
  const lines = normalised.split("\n")
  const match = /^([A-Z]+) (\S+) (HTTP\/1\.[01])$/.exec(lines[0] ?? "")
  if (match === null) {
    throw new ReplayRequestError(`${label}: the first line is not a request line (METHOD target HTTP/1.x)`)
  }
  const method = match[1]!
  const target = match[2]!
  if (REFUSED_METHODS.has(method)) throw new ReplayRequestError(`${label}: method ${method} is not supported`)

  const parsed: [string, string][] = []
  const seen = new Set<string>()
  let index = 1
  for (; index < lines.length; index += 1) {
    const line = lines[index]!
    if (line === "") {
      index += 1
      break
    }
    if (line.startsWith(" ") || line.startsWith("\t")) {
      throw new ReplayRequestError(`${label}: folded header lines are not supported`)
    }
    const colon = line.indexOf(":")
    if (colon <= 0) throw new ReplayRequestError(`${label}: malformed header line`)
    const name = line.slice(0, colon)
    if (!HEADER_NAME.test(name)) {
      throw new ReplayRequestError(`${label}: invalid header name ${escapeControlCharacters(name)}`)
    }
    let value = line.slice(colon + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    const lower = name.toLowerCase()
    if (seen.has(lower)) throw new ReplayRequestError(`${label}: duplicate header ${name}`)
    seen.add(lower)
    if (lower === "transfer-encoding") {
      throw new ReplayRequestError(`${label}: Transfer-Encoding is not supported (the body is assumed decoded)`)
    }
    parsed.push([name, value])
  }
  const bodyText = index < lines.length ? lines.slice(index).join("\n") : ""
  const body = bodyText === "" ? undefined : bodyText
  const host = parsed.find(([name]) => name.toLowerCase() === "host")?.[1]

  let url: string
  if (/^https?:\/\//i.test(target)) {
    url = target
  } else if (target.startsWith("/")) {
    if (host === undefined || host === "") {
      throw new ReplayRequestError(`${label}: an origin-form target needs a Host header`)
    }
    url = `http://${host}${target}`
  } else {
    throw new ReplayRequestError(
      `${label}: only an origin-form (/path) or absolute http(s) URL target is supported`,
    )
  }

  const headers: Record<string, string> = {}
  for (const [name, value] of parsed) {
    // Transport framing headers are dropped; fetch recomputes them from the URL and body.
    if (REFUSED_HEADERS.has(name.toLowerCase())) continue
    headers[name] = value
  }
  const request: BuiltRequest = {
    method,
    url,
    headers,
    ...(body === undefined ? {} : { body }),
  }
  validateReplayRequest(request, label)
  return request
}

/** Load and parse a saved raw HTTP request file. */
export function loadReplayRequest(file: string): BuiltRequest {
  const resolved = path.resolve(file)
  let stat: fs.Stats
  try {
    stat = fs.statSync(resolved)
  } catch {
    throw new ReplayRequestError(`request file not found: ${resolved}`)
  }
  if (!stat.isFile()) throw new ReplayRequestError(`request file is not a regular file: ${resolved}`)
  if (stat.size > MAX_REPLAY_FILE_BYTES) {
    throw new ReplayRequestError(`request file is larger than ${MAX_REPLAY_FILE_BYTES} bytes: ${resolved}`)
  }
  return parseRawRequest(fs.readFileSync(resolved, "utf8"), resolved)
}

const EditMethodSchema = z
  .string()
  .min(1)
  .max(20)
  .regex(METHOD, "must be an uppercase HTTP method")
  .refine((value) => !REFUSED_METHODS.has(value), "method is not supported")

const EditHeaderNameSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(HEADER_NAME, "must be an HTTP header name")
  .refine((name) => !REFUSED_HEADERS.has(name.toLowerCase()), "header is reserved by the transport")

const EditHeaderValueSchema = z
  .string()
  .max(MAX_REPLAY_FILE_BYTES)
  .refine((value) => !CONTROL.test(value), "must not contain NUL, CR or LF")
  .refine(
    (value) => secretRefSyntaxProblem(value) === undefined,
    "must carry well-formed secret references",
  )

const ReplayEditSchema = z
  .object({
    method: EditMethodSchema.optional(),
    url: z
      .string()
      .min(1)
      .max(4096)
      .refine((value) => !CONTROL.test(value), "must not contain NUL, CR or LF")
      .refine(
        (value) => secretRefSyntaxProblem(value) === undefined,
        "must carry well-formed secret references",
      )
      .refine((value) => {
        try {
          validateReplayUrl(value, "replay edit")
          return true
        } catch {
          return false
        }
      }, "must be an http(s) URL with no credentials, fragment or reference in the authority")
      .optional(),
    headers: z.record(EditHeaderNameSchema, EditHeaderValueSchema.nullable()).optional(),
    body: z
      .string()
      .max(MAX_REPLAY_BODY_BYTES)
      .refine((value) => !value.includes("\0"), "must not contain NUL")
      .refine(
        (value) => secretRefSyntaxProblem(value) === undefined,
        "must carry well-formed secret references",
      )
      .nullable()
      .optional(),
  })
  .strict()

export interface ReplayEdit {
  method?: string
  url?: string
  headers?: Record<string, string | null>
  body?: string | null
}

/** Parse raw JSON as a replay edit object; `label` names the source in the error message. */
export function parseReplayEdit(raw: unknown, label = "replay edit"): ReplayEdit {
  const parsed = ReplayEditSchema.safeParse(raw)
  if (!parsed.success) throw new ReplayRequestError(`${label}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** Load a strict JSON edit file (1 MiB cap). */
export function loadReplayEdit(file: string): ReplayEdit {
  const resolved = path.resolve(file)
  let stat: fs.Stats
  try {
    stat = fs.statSync(resolved)
  } catch {
    throw new ReplayRequestError(`edit file not found: ${resolved}`)
  }
  if (!stat.isFile()) throw new ReplayRequestError(`edit file is not a regular file: ${resolved}`)
  if (stat.size > MAX_REPLAY_FILE_BYTES) {
    throw new ReplayRequestError(`edit file is larger than ${MAX_REPLAY_FILE_BYTES} bytes: ${resolved}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(resolved, "utf8"))
  } catch {
    throw new ReplayRequestError(`edit file is not valid JSON: ${resolved}`)
  }
  return parseReplayEdit(raw, resolved)
}

/** Apply a replay edit to an effective request and validate the result. */
export function applyReplayEdit(request: BuiltRequest, edit: ReplayEdit): BuiltRequest {
  const headers: Record<string, string> = { ...request.headers }
  for (const [name, value] of Object.entries(edit.headers ?? {})) {
    for (const existing of Object.keys(headers)) {
      if (existing.toLowerCase() === name.toLowerCase()) delete headers[existing]
    }
    if (value !== null) headers[name] = value
  }
  let body = request.body
  if (edit.body !== undefined) body = edit.body === null ? undefined : edit.body
  const next: BuiltRequest = {
    method: edit.method ?? request.method,
    url: edit.url ?? request.url,
    headers,
    ...(body === undefined ? {} : { body }),
  }
  validateReplayRequest(next, "replay edit")
  return next
}

/** Every secret reference in the effective request: URL, header values and body. */
export function collectReplayRefs(request: BuiltRequest): SecretRef[] {
  return [
    ...collectSecretRefs(request.url),
    ...Object.values(request.headers).flatMap((value) => collectSecretRefs(value)),
    ...(request.body === undefined ? [] : collectSecretRefs(request.body)),
  ]
}

export interface ReplayRefOptions {
  env: Readonly<Record<string, string | undefined>>
  root: string
}

/** The first unresolvable reference in the request, or undefined (names the field and reference only). */
export function replayRefProblem(request: BuiltRequest, options: ReplayRefOptions): string | undefined {
  const fields: [string, string][] = [
    ["URL", request.url],
    ...Object.entries(request.headers).map(([name, value]): [string, string] => [
      `header ${name}`,
      value,
    ]),
    ...(request.body === undefined ? [] : ([["body", request.body]] as [string, string][])),
  ]
  for (const [field, value] of fields) {
    if (collectSecretRefs(value).length === 0) continue
    const problem = secretRefProblem(value, options)
    if (problem !== undefined) return `${field}: ${problem}`
  }
  return undefined
}

/**
 * Build the in-memory wire request: resolve every secret reference in the URL, header values and
 * body. Refuses control characters in the resolved URL or a header (naming the field only) and a
 * NUL in the body; body newlines are allowed. Single-pass: a resolved value is never rescanned.
 */
function resolveField(value: string, options: ReplayRefOptions): string {
  // A field without a reference is used as written: the secret resolver's 8192-character cap
  // applies only to reference-bearing fields.
  return collectSecretRefs(value).length === 0 ? value : resolveSecretRefs(value, options)
}

export function resolveReplayRequest(request: BuiltRequest, options: ReplayRefOptions): BuiltRequest {
  const url = resolveField(request.url, options)
  if (CONTROL.test(url)) throw new ReplayRequestError("resolved URL contains a control character")
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ReplayRequestError("resolved URL is not valid")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ReplayRequestError("resolved URL must be http(s)")
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new ReplayRequestError("resolved URL must not carry credentials")
  }
  if (parsed.hash !== "") throw new ReplayRequestError("resolved URL must not carry a fragment")
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    const resolved = resolveField(value, options)
    if (CONTROL.test(resolved)) {
      throw new ReplayRequestError(`resolved header ${name} contains a control character`)
    }
    headers[name] = resolved
  }
  let body: string | undefined
  if (request.body !== undefined) {
    body = resolveField(request.body, options)
    if (body.includes("\0")) throw new ReplayRequestError("resolved body contains a NUL character")
  }
  return { method: request.method, url, headers, ...(body === undefined ? {} : { body }) }
}
