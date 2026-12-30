/**
 * The `replay` command: Repeater-style send of a saved raw HTTP request and Comparer-style diff of
 * two recorded responses.
 *
 * `replay send` resolves secret references into the wire request first, then runs final
 * validation, remote consent (`assertTargetAllowed`) and `--authorization` (`authorizeScan`) on
 * the resolved URL before one request through `sendOnce`. The record keeps the effective request
 * before resolution. With `--login <file>` a declarative login sequence runs first (credentialed
 * consent, per-step guards after substitution) and the target request is rendered from the
 * extracted variables and cookie jar in a single pass. No plugin runs and no run store is touched.
 */
import path from "node:path"

import { flagOn, last, type ParsedArgs } from "../core/args.ts"
import {
  MAX_RESPONSE_BYTES,
  sendOnce,
  type AttackFetch,
  type SendOnceResult,
} from "../core/attack/execute.ts"
import type { BuiltRequest } from "../core/attack/plan.ts"
import { loadConfig } from "../core/config.ts"
import {
  LoginSessionError,
  executeWithLogin,
  type LoginGuard,
  type LoginSessionResult,
} from "../core/login/session.ts"
import { loadLoginSpec, loginRefProblem, type LoginSpec } from "../core/login/spec.ts"
import {
  ReplayDiffError,
  diffReplays,
  escapeControlCharacters,
  renderReplayDiff,
} from "../core/replay/diff.ts"
import {
  ReplayRequestError,
  applyReplayEdit,
  collectReplayRefs,
  loadReplayEdit,
  loadReplayRequest,
  replayRefProblem,
  resolveReplayRequest,
} from "../core/replay/request.ts"
import {
  ReplayStoreError,
  newReplayId,
  readReplay,
  writeReplay,
  type ReplayHeader,
  type ReplayRecord,
  type ReplayResponse,
} from "../core/replay/store.ts"
import { assertTargetAllowed } from "../core/target.ts"
import { authorizeScan } from "./scope-guard.ts"

const DEFAULT_TIMEOUT_MS = 10_000
const USAGE =
  "replay: usage: replay send <request-file> [--edit <file>] [--login <file>] [--timeout <ms>] [--allow-remote] [--allow-credentialed] [--authorization <file>] [--json] | replay diff <replayA> <replayB> [--json]"

export interface ReplayInternal {
  /** Injected fetch (tests); defaults to global fetch through `sendOnce`. */
  fetchImpl?: AttackFetch
}

/** Error text safe for a terminal: request/edit-derived content never carries raw control characters. */
function messageOf(error: unknown): string {
  return escapeControlCharacters(error instanceof Error ? error.message : String(error))
}

/** Response header lines from `sendOnce.headersText`: split at the first `:`, one leading space trimmed. */
function parseHeaderText(text: string): ReplayHeader[] {
  const headers: ReplayHeader[] = []
  for (const line of text.split("\n")) {
    if (line === "") continue
    const at = line.indexOf(":")
    if (at <= 0) continue
    const name = line.slice(0, at)
    let value = line.slice(at + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    headers.push({ name, value })
  }
  return headers
}

function parseTimeout(args: ParsedArgs): number | string {
  const raw = last(args, "timeout")
  if (raw === undefined) return DEFAULT_TIMEOUT_MS
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 500 || value > 60_000) {
    return "--timeout must be an integer between 500 and 60000 (ms)"
  }
  return value
}

async function send(args: ParsedArgs, root: string, internal: ReplayInternal): Promise<number> {
  const fileArg = args.command[2]
  if (fileArg === undefined || fileArg === "true") {
    console.error(USAGE)
    return 1
  }
  let request: BuiltRequest
  try {
    request = loadReplayRequest(path.resolve(root, fileArg))
    const editArg = last(args, "edit")
    if (editArg !== undefined) {
      if (editArg === "true") {
        console.error("replay: --edit needs a file")
        return 1
      }
      request = applyReplayEdit(request, loadReplayEdit(path.resolve(root, editArg)))
    }
  } catch (error) {
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
  const timeout = parseTimeout(args)
  if (typeof timeout === "string") {
    console.error(`replay: ${timeout}`)
    return 1
  }
  const safety = loadConfig(root).config.safety
  const allowRemote = safety.allowRemote || flagOn(args, "allow-remote")
  const allowCredentialed = safety.allowCredentialed || flagOn(args, "allow-credentialed")
  const refs = collectReplayRefs(request)
  const loginArg = last(args, "login")
  if (loginArg === "true") {
    console.error("replay: --login needs a file")
    return 1
  }
  if (loginArg !== undefined) {
    if (!allowCredentialed) {
      console.error("replay: --login needs --allow-credentialed")
      return 1
    }
    return await sendWithLogin(args, root, internal, { request, loginArg, timeout, allowRemote })
  }
  if (refs.length > 0 && !allowCredentialed) {
    console.error(`replay: secret reference ${escapeControlCharacters(refs[0]!.raw)} needs --allow-credentialed`)
    return 1
  }
  let wire: BuiltRequest
  try {
    if (refs.length > 0) {
      const problem = replayRefProblem(request, { env: process.env, root })
      if (problem !== undefined) {
        console.error(`replay: ${escapeControlCharacters(problem)}`)
        return 1
      }
    }
    wire = resolveReplayRequest(request, { env: process.env, root })
  } catch (error) {
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
  // Scope is decided on the resolved URL, before any fetch.
  try {
    assertTargetAllowed({ id: "replay", kind: "url", url: wire.url }, { allowRemote })
  } catch (error) {
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
  const guard = authorizeScan({
    authorizationFile: last(args, "authorization"),
    root,
    target: { id: "replay", kind: "url", url: wire.url },
  })
  if (guard.error !== undefined) {
    if (refs.length === 0) {
      console.error(`replay: ${escapeControlCharacters(guard.error)}`)
    } else {
      // The authorization reason can quote the resolved path, which may contain a resolved secret.
      console.error("replay: authorization: the resolved URL is outside the authorization record")
    }
    return 1
  }
  const controller = new AbortController()
  const onSignal = (): void => controller.abort()
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)
  const startedAt = new Date().toISOString()
  const replayId = newReplayId()
  let response: ReplayResponse
  try {
    const sent = await sendOnce(wire, {
      timeoutMs: timeout,
      signal: controller.signal,
      ...(internal.fetchImpl === undefined ? {} : { fetchImpl: internal.fetchImpl }),
    })
    response = toReplayResponse(sent)
  } finally {
    process.removeListener("SIGINT", onSignal)
    process.removeListener("SIGTERM", onSignal)
  }
  const record: ReplayRecord = {
    schemaVersion: 1,
    replayId,
    startedAt,
    request: unresolvedRecordOf(request),
    response,
  }
  return recordAndReport(args, root, record)
}

interface LoginSendOptions {
  request: BuiltRequest
  loginArg: string
  timeout: number
  allowRemote: boolean
}

/** `replay send --login <file>`: run the login steps under per-step guards, then the target. */
async function sendWithLogin(
  args: ParsedArgs,
  root: string,
  internal: ReplayInternal,
  options: LoginSendOptions,
): Promise<number> {
  const { request, loginArg, timeout, allowRemote } = options
  let spec: LoginSpec
  try {
    spec = loadLoginSpec(path.resolve(root, loginArg))
  } catch (error) {
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
  const env = { env: process.env, root }
  if (collectReplayRefs(request).length > 0) {
    const problem = replayRefProblem(request, env)
    if (problem !== undefined) {
      console.error(`replay: ${escapeControlCharacters(problem)}`)
      return 1
    }
  }
  const stepProblem = loginRefProblem(spec, env)
  if (stepProblem !== undefined) {
    console.error(`replay: ${escapeControlCharacters(stepProblem)}`)
    return 1
  }
  const authorizationFile = last(args, "authorization")
  const guard: LoginGuard = (url, context) => {
    const target = { id: "replay-login", kind: "url" as const, url }
    try {
      assertTargetAllowed(target, { allowRemote })
    } catch (error) {
      if (context.substituted) {
        return `${context.label}: the resolved URL is outside the allowed scope (pass --allow-remote for non-loopback)`
      }
      return `${context.label}: ${messageOf(error)}`
    }
    const check = authorizeScan({ authorizationFile, root, target })
    if (check.error === undefined) return undefined
    if (context.substituted) {
      // The authorization reason can quote the resolved path, which may carry a secret.
      return `${context.label}: authorization: the resolved URL is outside the authorization record`
    }
    return `${context.label}: ${escapeControlCharacters(check.error)}`
  }
  const controller = new AbortController()
  const onSignal = (): void => controller.abort()
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)
  const startedAt = new Date().toISOString()
  const replayId = newReplayId()
  let outcome: LoginSessionResult
  try {
    outcome = await executeWithLogin({
      spec,
      target: request,
      timeoutMs: timeout,
      signal: controller.signal,
      fetchImpl: internal.fetchImpl ?? ((url, init) => fetch(url, init)),
      env: process.env,
      root,
      guard,
    })
  } catch (error) {
    const text = error instanceof LoginSessionError ? error.message : messageOf(error)
    console.error(`replay: ${escapeControlCharacters(text)}`)
    return 1
  } finally {
    process.removeListener("SIGINT", onSignal)
    process.removeListener("SIGTERM", onSignal)
  }
  const record: ReplayRecord = {
    schemaVersion: 1,
    replayId,
    startedAt,
    request: unresolvedRecordOf(request),
    response: toReplayResponse(outcome.response),
    login: outcome.summary,
  }
  return recordAndReport(args, root, record)
}

function unresolvedRecordOf(request: BuiltRequest): ReplayRecord["request"] {
  return {
    method: request.method,
    url: request.url,
    headers: request.headers,
    ...(request.body === undefined ? {} : { body: request.body }),
  }
}

function toReplayResponse(sent: SendOnceResult): ReplayResponse {
  return sent.ok
    ? {
        ok: true,
        status: sent.status,
        headers: parseHeaderText(sent.headersText),
        body: sent.body,
        bodyLength: sent.bodyLength,
        bodyCapped: sent.bodyLength >= MAX_RESPONSE_BYTES,
        durationMs: sent.durationMs,
      }
    : { ok: false, error: sent.error, durationMs: sent.durationMs }
}

function recordAndReport(args: ParsedArgs, root: string, record: ReplayRecord): number {
  let file: string
  try {
    file = writeReplay(root, record)
  } catch (error) {
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
  if (flagOn(args, "json")) {
    console.log(JSON.stringify(record, null, 2))
  } else if (record.response.ok) {
    console.log(
      `replay ${record.replayId}: status ${record.response.status}, ${record.response.bodyLength} bytes, ${record.response.durationMs} ms -> ${file}`,
    )
  } else {
    console.log(`replay ${record.replayId}: failed: ${record.response.error} -> ${file}`)
  }
  return record.response.ok ? 0 : 1
}

function diff(args: ParsedArgs, root: string): number {
  const a = args.command[2]
  const b = args.command[3]
  if (a === undefined || b === undefined || a === "true" || b === "true") {
    console.error(USAGE)
    return 1
  }
  try {
    const result = diffReplays(readReplay(root, a), readReplay(root, b))
    if (flagOn(args, "json")) console.log(JSON.stringify(result, null, 2))
    else console.log(renderReplayDiff(result))
    return 0
  } catch (error) {
    if (error instanceof ReplayDiffError || error instanceof ReplayStoreError || error instanceof ReplayRequestError) {
      console.error(`replay: ${messageOf(error)}`)
      return 1
    }
    console.error(`replay: ${messageOf(error)}`)
    return 1
  }
}

/** Dispatch `replay send` and `replay diff`. */
export async function replayCommand(
  args: ParsedArgs,
  root: string,
  internal: ReplayInternal = {},
): Promise<number> {
  const sub = args.command[1]
  if (sub === "send") return await send(args, root, internal)
  if (sub === "diff") return diff(args, root)
  console.error(USAGE)
  return 1
}
