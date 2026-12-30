/**
 * Login session runner: executes a login descriptor's steps against the target host, keeping an
 * in-memory cookie jar and the extracted variables, then renders and sends the target request.
 *
 * Every rendered step URL and the target URL is checked by the caller's guard (scope and
 * authorization) after substitution and before its fetch. Errors name the step, field, reference
 * or variable only: never a response body, a resolved reference or an extracted value.
 */
import {
  REGEX_SLICE_BYTES,
  sendOnce,
  type AttackFetch,
  type SendOnceResult,
} from "../attack/execute.ts"
import type { BuiltRequest } from "../attack/plan.ts"
import { collectSecretRefs } from "../secret-ref.ts"
import { CookieJar, mergeRequestCookies } from "./cookie-jar.ts"
import {
  LoginSpecError,
  MAX_VARIABLE_VALUE,
  declaredVariableNames,
  placeholderInAuthority,
  placeholderNames,
  renderLoginTemplate,
  validateRenderedRequest,
  type LoginExpect,
  type LoginSpec,
  type LoginStep,
} from "./spec.ts"
import { TotpError, totpCode } from "./totp.ts"

export class LoginSessionError extends Error {}

export interface LoginSummary {
  /** The descriptor's declared step count (constant per descriptor). */
  steps: number
  cookieNames: string[]
  variableNames: string[]
  reauthenticated: boolean
}

export interface LoginGuardContext {
  label: string
  source: "step" | "target"
  /** True when the template carried a secret reference or a placeholder. */
  substituted: boolean
}

/** Return a refusal message for the rendered URL, or undefined to allow the fetch. */
export type LoginGuard = (url: string, context: LoginGuardContext) => string | undefined

export interface LoginSessionInput {
  spec: LoginSpec
  /** The unresolved target request: references and placeholders intact. */
  target: BuiltRequest
  timeoutMs: number
  signal?: AbortSignal
  fetchImpl: AttackFetch
  now?: () => number
  env: Readonly<Record<string, string | undefined>>
  root: string
  guard: LoginGuard
}

export interface LoginSessionResult {
  wire: BuiltRequest
  response: SendOnceResult
  summary: LoginSummary
}

type SentOk = Extract<SendOnceResult, { ok: true }>

interface Rendered {
  built: BuiltRequest
  url: string
  label: string
  substituted: boolean
}

function templateSubstituted(value: string): boolean {
  return collectSecretRefs(value).length > 0 || placeholderNames(value).length > 0
}

function renderField(template: string, variables: ReadonlyMap<string, string>, input: LoginSessionInput, label: string): string {
  return renderLoginTemplate(template, {
    env: input.env,
    root: input.root,
    variables,
    label,
  })
}

function deriveTotp(
  totp: NonNullable<LoginStep["totp"]>,
  variables: ReadonlyMap<string, string>,
  input: LoginSessionInput,
  label: string,
  nowMs: number,
): string {
  const secret = renderField(totp.secret, variables, input, label)
  try {
    return totpCode({
      secret,
      digits: totp.digits ?? 6,
      period: totp.period ?? 30,
      algorithm: totp.algorithm ?? "sha1",
      nowMs,
    })
  } catch (error) {
    if (error instanceof TotpError) throw new LoginSessionError(`${label}: ${error.message}`)
    throw error
  }
}

function renderRequest(
  template: BuiltRequest,
  constraints: ReadonlyMap<string, string>,
  jar: CookieJar,
  input: LoginSessionInput,
  now: number,
  label: string,
  source: "step" | "target",
): Rendered {
  if (placeholderInAuthority(template.url)) {
    throw new LoginSessionError(`${label}: a placeholder is not allowed in the URL authority`)
  }
  const substituted = templateSubstituted(template.url)
  const url = renderField(template.url, constraints, input, `${label} URL`)
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(template.headers)) {
    headers[name] = renderField(value, constraints, input, `${label} header ${name}`)
  }
  const body = template.body === undefined ? undefined : renderField(template.body, constraints, input, `${label} body`)
  const merged = mergeRequestCookies(headers, jar, url, now)
  const built: BuiltRequest = {
    method: template.method,
    url,
    headers: merged,
    ...(body === undefined ? {} : { body }),
  }
  try {
    validateRenderedRequest(built, label)
  } catch (error) {
    if (error instanceof LoginSpecError) throw new LoginSessionError(error.message)
    throw error
  }
  const refusal = input.guard(url, { label, source, substituted })
  if (refusal !== undefined) throw new LoginSessionError(refusal)
  return { built, url, label, substituted }
}

function checkExpectation(expect: LoginExpect, sent: SentOk, label: string): void {
  if (expect.status !== undefined && !expect.status.includes(sent.status)) {
    throw new LoginSessionError(`${label}: expectation failed (status)`)
  }
  if (expect.bodyIncludes !== undefined && !sent.body.includes(expect.bodyIncludes)) {
    throw new LoginSessionError(`${label}: expectation failed (bodyIncludes)`)
  }
  if (expect.bodyRegex !== undefined) {
    const slice = sent.body.slice(0, REGEX_SLICE_BYTES)
    if (!new RegExp(expect.bodyRegex).test(slice)) {
      throw new LoginSessionError(`${label}: expectation failed (bodyRegex)`)
    }
  }
}

function headerValue(headersText: string, name: string): string | undefined {
  const wanted = name.toLowerCase()
  for (const line of headersText.split("\n")) {
    const at = line.indexOf(":")
    if (at < 0) continue
    if (line.slice(0, at).trim().toLowerCase() === wanted) return line.slice(at + 1).trim()
  }
  return undefined
}

function applyExtracts(
  stepExtracts: NonNullable<LoginSpec["steps"][number]["extract"]>,
  sent: SentOk,
  variables: Map<string, string>,
  label: string,
): void {
  for (const extract of stepExtracts) {
    const source =
      extract.from === "body"
        ? sent.body.slice(0, REGEX_SLICE_BYTES)
        : headerValue(sent.headersText.slice(0, REGEX_SLICE_BYTES), extract.header ?? "")
    if (source === undefined) {
      throw new LoginSessionError(`${label}: extract ${extract.name} did not match`)
    }
    const match = new RegExp(extract.regex).exec(source)
    const value = match?.[extract.group ?? 1]
    if (value === undefined) {
      throw new LoginSessionError(`${label}: extract ${extract.name} did not match`)
    }
    if (/[\0\r\n]/.test(value)) {
      throw new LoginSessionError(`${label}: extract ${extract.name} contains a control character`)
    }
    if (Buffer.byteLength(value, "utf8") > MAX_VARIABLE_VALUE) {
      throw new LoginSessionError(`${label}: extract ${extract.name} is longer than ${MAX_VARIABLE_VALUE} characters`)
    }
    variables.set(extract.name, value)
  }
}

async function sendBuilt(built: BuiltRequest, input: LoginSessionInput, now: () => number): Promise<SendOnceResult> {
  return sendOnce(built, {
    timeoutMs: input.timeoutMs,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    fetchImpl: input.fetchImpl,
    now,
  })
}

async function attempt(input: LoginSessionInput, now: () => number): Promise<{
  wire: BuiltRequest
  response: SendOnceResult
  jar: CookieJar
  variables: Map<string, string>
}> {
  const jar = new CookieJar()
  const variables = new Map<string, string>()
  for (const [index, step] of input.spec.steps.entries()) {
    const label = `login step ${index + 1}`
    if (step.totp !== undefined) {
      const code = deriveTotp(step.totp, variables, input, `${label} totp secret`, now())
      variables.set(step.totp.name, code)
    }
    const rendered = renderRequest(
      {
        method: step.request.method,
        url: step.request.url,
        headers: step.request.headers ?? {},
        ...(step.request.body === undefined ? {} : { body: step.request.body }),
      },
      variables,
      jar,
      input,
      now(),
      label,
      "step",
    )
    const sent = await sendBuilt(rendered.built, input, now)
    if (!sent.ok) throw new LoginSessionError(`${label}: request failed`)
    checkExpectation(step.expect, sent, label)
    applyExtracts(step.extract ?? [], sent, variables, label)
    jar.addFromResponse(rendered.url, sent.setCookies, now())
  }
  const targetVars = new Map<string, string>()
  for (const name of declaredVariableNames(input.spec)) {
    const value = variables.get(name)
    if (value !== undefined) targetVars.set(name, value)
  }
  const target = renderRequest(input.target, targetVars, jar, input, now(), "target", "target")
  const response = await sendBuilt(target.built, input, now)
  return { wire: target.built, response, jar, variables }
}

/**
 * Run the login sequence, then render and send the target request. A response whose status is in
 * `revalidateOn` triggers at most one rerun of the steps with a fresh jar and one resend.
 */
export async function executeWithLogin(input: LoginSessionInput): Promise<LoginSessionResult> {
  const now = input.now ?? (() => Date.now())
  let outcome = await attempt(input, now)
  let reauthenticated = false
  if (outcome.response.ok && input.spec.revalidateOn?.includes(outcome.response.status) === true) {
    reauthenticated = true
    outcome = await attempt(input, now)
  }
  const summary: LoginSummary = {
    steps: input.spec.steps.length,
    cookieNames: outcome.jar.names(),
    variableNames: [...outcome.variables.keys()].sort(),
    reauthenticated,
  }
  return { wire: outcome.wire, response: outcome.response, summary }
}
