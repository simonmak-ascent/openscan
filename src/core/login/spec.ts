/**
 * Login descriptor: a strict, schemaVersion 1 sequence of HTTP steps that logs in before a
 * target request. Steps render `{{var}}` placeholders from earlier steps and `{env:}`/`{file:}`
 * references in one single pass, are guarded by a success predicate and may extract variables.
 *
 * Parsing fails closed: a malformed placeholder, a placeholder in a URL authority, an unknown or
 * later-step variable, a bad regex or a rejected request field is refused before any request.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { BuiltRequest } from "../attack/plan.ts"
import {
  ReplayRequestError,
  validateReplayRequest,
} from "../replay/request.ts"
import {
  resolveSecretRefs,
  SecretRefError,
  secretRefProblem,
  secretRefSyntaxProblem,
  collectSecretRefs,
  type SecretRef,
  type SecretRefOptions,
} from "../secret-ref.ts"

export const MAX_LOGIN_FILE_BYTES = 1024 * 1024
export const MAX_LOGIN_STEPS = 20
export const MAX_LOGIN_EXTRACTS = 8
export const MAX_REGEX_LENGTH = 500
export const MAX_VARIABLE_VALUE = 1024
export const MAX_RENDERED_URL = 4096
export const MAX_RENDERED_HEADER = 8192
export const MAX_RENDERED_BODY = 1024 * 1024

export class LoginSpecError extends Error {}

export const PLACEHOLDER_NAME = /^[A-Za-z][A-Za-z0-9_]*$/
const RENDER_TOKEN = /\{\{([A-Za-z][A-Za-z0-9_]*)\}\}|\{(?:env|file):([^{}]*)\}/g
const SCHEME_OF = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/** Every well-formed `{{name}}` placeholder in `value`, in order. */
export function placeholderNames(value: string): string[] {
  return [...value.matchAll(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g)].map((match) => match[1]!)
}

/** A bounded excerpt of the first malformed `{{...}}`, or undefined when every one is a name. */
export function firstMalformedPlaceholder(value: string): string | undefined {
  let index = value.indexOf("{{")
  while (index >= 0) {
    const close = value.indexOf("}}", index + 2)
    if (close < 0) return value.slice(index, index + 32)
    const inner = value.slice(index + 2, close)
    if (!PLACEHOLDER_NAME.test(inner)) return `{{${inner.slice(0, 32)}}}`
    index = value.indexOf("{{", close + 2)
  }
  return undefined
}

/**
 * True when a placeholder or reference brace sits in the URL authority (scheme + host + port).
 * The string is normalised the way the URL parser does first (leading C0 controls/spaces and
 * every tab or newline are removed), then everything after the scheme's colon and its
 * slashes/backslashes up to the first `/`, `?`, `#` or `\` is the authority — so
 * ` http://{{x}}/p`, `ht\ttp://{{x}}/p`, `http:/{{x}}/p`, `http:{{x}}` and `http:\\{{x}}\p` are
 * all caught, and no `{` or `}` may reach a rendered host.
 */
export function placeholderInAuthority(url: string): boolean {
  const normalised = url.replace(/^[\u0000-\u0020]+/, "").replace(/[\t\n\r]/g, "")
  const scheme = SCHEME_OF.exec(normalised)
  if (scheme === null) return false
  const rest = normalised.slice(scheme[0].length).replace(/^[\\/]+/, "")
  const cut = rest.search(/[/?#\\]/)
  const authority = cut < 0 ? rest : rest.slice(0, cut)
  return authority.includes("{") || authority.includes("}")
}

const StatusSchema = z.number().int().min(100).max(599)

function compileRegex(source: string): RegExp | undefined {
  try {
    return new RegExp(source)
  } catch {
    return undefined
  }
}

function captureGroups(source: string): number | undefined {
  const regex = compileRegex(source)
  if (regex === undefined) return undefined
  const probe = new RegExp(`${source}|`).exec("")
  return probe === null ? 0 : probe.length - 1
}

const ExpectSchema = z
  .object({
    status: z.array(StatusSchema).min(1).max(10).optional(),
    bodyIncludes: z.string().min(1).max(200).optional(),
    bodyRegex: z
      .string()
      .min(1)
      .max(MAX_REGEX_LENGTH)
      .refine((value) => compileRegex(value) !== undefined, "must compile as a regular expression")
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined || value.bodyIncludes !== undefined || value.bodyRegex !== undefined,
    "expect must declare at least one of status, bodyIncludes or bodyRegex",
  )

const ExtractSchema = z
  .object({
    name: z.string().regex(PLACEHOLDER_NAME, "must be a variable name"),
    from: z.enum(["body", "header"]),
    header: z.string().min(1).max(200).optional(),
    regex: z.string().min(1).max(MAX_REGEX_LENGTH),
    group: z.number().int().min(1).max(9).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const groups = captureGroups(value.regex)
    if (groups === undefined) {
      ctx.addIssue({ code: "custom", path: ["regex"], message: "must compile as a regular expression" })
      return
    }
    if (groups < 1) {
      ctx.addIssue({ code: "custom", path: ["regex"], message: "needs at least one capture group" })
      return
    }
    if ((value.group ?? 1) > groups) {
      ctx.addIssue({
        code: "custom",
        path: ["group"],
        message: `exceeds the regex's ${groups} capture group(s)`,
      })
    }
    if (value.from === "header" && value.header === undefined) {
      ctx.addIssue({ code: "custom", path: ["header"], message: "required when from is header" })
    }
    if (value.from === "body" && value.header !== undefined) {
      ctx.addIssue({ code: "custom", path: ["header"], message: "only allowed when from is header" })
    }
  })

const RequestSchema = z
  .object({
    method: z.string().min(1).max(16),
    url: z.string().min(1).max(MAX_RENDERED_URL),
    headers: z
      .record(z.string().min(1).max(200), z.string().max(MAX_RENDERED_HEADER))
      .optional(),
    body: z.string().max(MAX_RENDERED_BODY).optional(),
  })
  .strict()

const TotpSchema = z
  .object({
    name: z.string().regex(PLACEHOLDER_NAME, "must be a variable name"),
    secret: z.string().min(1).max(500),
    digits: z.number().int().min(6).max(8).optional(),
    period: z.number().int().min(1).max(300).optional(),
    algorithm: z.enum(["sha1", "sha256", "sha512"]).optional(),
  })
  .strict()

const StepSchema = z
  .object({
    request: RequestSchema,
    expect: ExpectSchema,
    extract: z.array(ExtractSchema).max(MAX_LOGIN_EXTRACTS).optional(),
    totp: TotpSchema.optional(),
  })
  .strict()

const LoginSpecSchema = z
  .object({
    schemaVersion: z.literal(1),
    steps: z.array(StepSchema).min(1).max(MAX_LOGIN_STEPS),
    revalidateOn: z.array(StatusSchema).min(1).max(5).optional(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    const available = new Set<string>()
    const declared = new Set<string>()
    for (const [index, step] of spec.steps.entries()) {
      const at = ["steps", index] as const
      const request = step.request
      const built: BuiltRequest = {
        method: request.method,
        url: request.url,
        headers: request.headers ?? {},
        ...(request.body === undefined ? {} : { body: request.body }),
      }
      try {
        validateReplayRequest(built, "login step")
      } catch (error) {
        if (!(error instanceof ReplayRequestError)) throw error
        ctx.addIssue({ code: "custom", path: [...at, "request"], message: error.message })
      }
      if (placeholderInAuthority(request.url)) {
        ctx.addIssue({
          code: "custom",
          path: [...at, "request", "url"],
          message: "a placeholder is not allowed in the URL authority",
        })
      }
      if (step.totp !== undefined) {
        const refs = collectSecretRefs(step.totp.secret)
        if (refs.length !== 1 || refs[0]!.raw !== step.totp.secret) {
          ctx.addIssue({
            code: "custom",
            path: [...at, "totp", "secret"],
            message: "must be exactly one {env:NAME} or {file:path} reference",
          })
        }
        if (declared.has(step.totp.name)) {
          ctx.addIssue({
            code: "custom",
            path: [...at, "totp"],
            message: `variable ${step.totp.name} is declared twice`,
          })
        }
        declared.add(step.totp.name)
        available.add(step.totp.name)
      }
      const fields: [string, string[]][] = [
        ["url", [request.url]],
        ["headers", Object.values(request.headers ?? {})],
        ["body", request.body === undefined ? [] : [request.body]],
      ]
      for (const [field, values] of fields) {
        for (const value of values) {
          const malformed = firstMalformedPlaceholder(value)
          if (malformed !== undefined) {
            ctx.addIssue({
              code: "custom",
              path: [...at, "request", field],
              message: `malformed placeholder ${malformed}`,
            })
            continue
          }
          for (const name of placeholderNames(value)) {
            if (!available.has(name)) {
              ctx.addIssue({
                code: "custom",
                path: [...at, "request", field],
                message: `placeholder {{${name}}} names no earlier-step variable`,
              })
            }
          }
        }
      }
      for (const extract of step.extract ?? []) {
        if (declared.has(extract.name)) {
          ctx.addIssue({
            code: "custom",
            path: [...at, "extract"],
            message: `variable ${extract.name} is declared twice`,
          })
        }
        declared.add(extract.name)
        available.add(extract.name)
      }
    }
  })

export type LoginExpect = z.infer<typeof ExpectSchema>
export type LoginExtract = z.infer<typeof ExtractSchema>
export type LoginRequest = z.infer<typeof RequestSchema>
export type LoginStep = z.infer<typeof StepSchema>
export type LoginSpec = z.infer<typeof LoginSpecSchema>

/** Parse raw JSON as a login descriptor; `label` names the source in the error message. */
export function parseLoginSpec(raw: unknown, label = "login spec"): LoginSpec {
  const parsed = LoginSpecSchema.safeParse(raw)
  if (!parsed.success) throw new LoginSpecError(`${label}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** Load a strict JSON login descriptor (regular file, 1 MiB cap). */
export function loadLoginSpec(file: string): LoginSpec {
  const resolved = path.resolve(file)
  let stat: fs.Stats
  try {
    stat = fs.statSync(resolved)
  } catch {
    throw new LoginSpecError(`login file not found: ${resolved}`)
  }
  if (!stat.isFile()) throw new LoginSpecError(`login file is not a regular file: ${resolved}`)
  if (stat.size > MAX_LOGIN_FILE_BYTES) {
    throw new LoginSpecError(`login file is larger than ${MAX_LOGIN_FILE_BYTES} bytes: ${resolved}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(resolved, "utf8"))
  } catch {
    throw new LoginSpecError(`login file is not valid JSON: ${resolved}`)
  }
  return parseLoginSpec(raw, resolved)
}

/** Sorted names of every variable the descriptor declares. */
export function declaredVariableNames(spec: LoginSpec): string[] {
  const names = new Set<string>()
  for (const step of spec.steps) {
    for (const extract of step.extract ?? []) names.add(extract.name)
    if (step.totp !== undefined) names.add(step.totp.name)
  }
  return [...names].sort()
}

/** Every field of the descriptor as `[label, text]`, for reference collection and preflight. */
export function loginSpecFields(spec: LoginSpec): [string, string][] {
  const fields: [string, string][] = []
  for (const [index, step] of spec.steps.entries()) {
    const stepLabel = `step ${index + 1}`
    fields.push([`${stepLabel} URL`, step.request.url])
    for (const [name, value] of Object.entries(step.request.headers ?? {})) {
      fields.push([`${stepLabel} header ${name}`, value])
    }
    if (step.request.body !== undefined) fields.push([`${stepLabel} body`, step.request.body])
    if (step.totp !== undefined) fields.push([`${stepLabel} totp secret`, step.totp.secret])
  }
  return fields
}

/** Every secret reference in the descriptor's step URLs, header values and bodies. */
export function collectLoginRefs(spec: LoginSpec): SecretRef[] {
  return loginSpecFields(spec).flatMap(([, value]) => collectSecretRefs(value))
}

/** The first unresolvable reference in the descriptor, or undefined (names field and reference only). */
export function loginRefProblem(spec: LoginSpec, options: SecretRefOptions): string | undefined {
  for (const [label, value] of loginSpecFields(spec)) {
    if (collectSecretRefs(value).length === 0) continue
    const problem = secretRefProblem(value, options)
    if (problem !== undefined) return `${label}: ${problem}`
  }
  return undefined
}

export interface LoginRenderOptions extends SecretRefOptions {
  variables: ReadonlyMap<string, string>
  label: string
}

/**
 * Single-pass renderer: a `{{name}}` placeholder is inserted verbatim and a `{env:}`/`{file:}`
 * token is resolved on its own token; the inserted text is never rescanned.
 */
export function renderLoginTemplate(template: string, options: LoginRenderOptions): string {
  const malformed = firstMalformedPlaceholder(template)
  if (malformed !== undefined) {
    throw new LoginSpecError(`${options.label}: malformed placeholder ${malformed}`)
  }
  const syntax = secretRefSyntaxProblem(template)
  if (syntax !== undefined) throw new LoginSpecError(`${options.label}: ${syntax}`)
  return template.replace(RENDER_TOKEN, (match, variable: string | undefined) => {
    if (variable !== undefined) {
      const value = options.variables.get(variable)
      if (value === undefined) {
        throw new LoginSpecError(`${options.label}: unknown placeholder {{${variable}}}`)
      }
      return value
    }
    try {
      return resolveSecretRefs(match, options)
    } catch (error) {
      if (error instanceof SecretRefError) {
        throw new LoginSpecError(`${options.label}: ${error.message}`)
      }
      throw error
    }
  })
}

/** Re-validate a rendered request: replay request rules plus the rendered size caps. */
export function validateRenderedRequest(request: BuiltRequest, label: string): void {
  if (request.url.length > MAX_RENDERED_URL) {
    throw new LoginSpecError(`${label}: rendered URL is longer than ${MAX_RENDERED_URL} characters`)
  }
  for (const [name, value] of Object.entries(request.headers)) {
    if (Buffer.byteLength(value, "utf8") > MAX_RENDERED_HEADER) {
      throw new LoginSpecError(`${label}: rendered header ${name} exceeds ${MAX_RENDERED_HEADER} bytes`)
    }
  }
  if (request.body !== undefined && Buffer.byteLength(request.body, "utf8") > MAX_RENDERED_BODY) {
    throw new LoginSpecError(`${label}: rendered body exceeds ${MAX_RENDERED_BODY} bytes`)
  }
  try {
    validateReplayRequest(request, label)
  } catch (error) {
    if (error instanceof ReplayRequestError) throw new LoginSpecError(error.message)
    throw error
  }
}
