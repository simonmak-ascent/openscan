/**
 * The `--authorization` preflight for `scan`: load the record, decide the target, and decide the
 * attack spec's template URL too (markers replaced by `x`), so every attack request stays inside
 * the record's host, port and path bound. Extracted from `scan-command.ts` to keep it in budget.
 */
import path from "node:path"

import type { Target } from "../core/plugin.ts"
import { decide, loadScope, type LoadedScope } from "../core/scope.ts"

export interface ScopeGuardInput {
  authorizationFile: string | undefined
  root: string
  target: Target
  /** The attack spec's template URL (markers allowed in the query), when an attack spec is in use. */
  attackTemplateUrl?: string
  now?: Date
}

export interface ScopeGuardResult {
  authorization?: LoadedScope
  authorizationNow?: Date
  /** A `scan:`-level message (without the prefix) when the run must not start. */
  error?: string
}

/** The template URL with its §marker§ tokens replaced by `x`, so it parses as a concrete URL. */
export function templateUrlOf(url: string): string {
  return url.replace(/§[A-Za-z][A-Za-z0-9_-]*§/g, "x")
}

export function authorizeScan(input: ScopeGuardInput): ScopeGuardResult {
  const file = input.authorizationFile
  if (file === undefined) return {}
  if (file === "true") return { error: "--authorization needs a file" }
  if (input.target.kind === "path") {
    return { error: "--authorization does not apply to a path target" }
  }
  const resolved = path.isAbsolute(file) ? file : path.resolve(input.root, file)
  const authorization = loadScope(resolved)
  const authorizationNow = input.now ?? new Date()
  const decision = decide(input.target, authorization.record, authorizationNow)
  if (!decision.allowed) return { error: `authorization: ${decision.reason ?? "out of scope"}` }
  if (input.attackTemplateUrl !== undefined) {
    const template: Target = { id: "attack-template", kind: "url", url: templateUrlOf(input.attackTemplateUrl) }
    const templateDecision = decide(template, authorization.record, authorizationNow)
    if (!templateDecision.allowed) {
      return {
        error: `authorization: attack template out of scope: ${templateDecision.reason ?? "out of scope"}`,
      }
    }
  }
  return { authorization, authorizationNow }
}
