/**
 * attack code plugin: runs an Intruder-equivalent request attack from an operator-authored spec.
 *
 * The spec path is `ctx.args[0]` (injected by `--attack-spec <file>` or set in `plugins.args.attack`
 * / a policy), resolved against `ctx.root`. The template URL's origin must equal the target's
 * origin; payload `{env:NAME}` / `{file:path}` references resolve per request and only with
 * credentialed consent. Body, headers and resolved values are never recorded: the evidence file
 * keeps raw templates (references intact), indices, status, length and predicate labels.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { executeAttack, type AttackAttemptRecord } from "../../src/core/attack/execute.ts"
import { executeAuthzAttack } from "../../src/core/attack/execute-authz.ts"
import type { AuthzPairRecord } from "../../src/core/attack/authz.ts"
import {
  MAX_ATTACK_REQUESTS,
  attackOccurrences,
  countAttackRequests,
  planAttack,
  type NamedPick,
} from "../../src/core/attack/plan.ts"
import { loadAttackSpec, type AttackSpec } from "../../src/core/attack/spec.ts"
import { writePrivate } from "../../src/core/evidence.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"
import { collectSecretRefs, resolveSecretRefs, secretRefProblem } from "../../src/core/secret-ref.ts"

const RESULTS_FILE = "attack-results.json"
const EVIDENCE_LABEL = `attack/${RESULTS_FILE}`
const AUTHZ_RESULTS_FILE = "authz-results.json"
const AUTHZ_EVIDENCE_LABEL = `attack/${AUTHZ_RESULTS_FILE}`

/** Lowercase 64-hex SHA-256 over the rule, spec name, mode and request index. */
export function attackFingerprint(spec: AttackSpec, index: number): string {
  return crypto
    .createHash("sha256")
    .update(["attack-hit", spec.name, spec.mode, String(index)].join("\0"))
    .digest("hex")
}

/** Same shape for the authorization-replay finding (`authz-bypass`). */
export function authzFingerprint(spec: AttackSpec, index: number): string {
  return crypto
    .createHash("sha256")
    .update(["authz-bypass", spec.name, spec.mode, String(index)].join("\0"))
    .digest("hex")
}

function describePicks(picks: readonly NamedPick[]): string {
  if (picks.length === 0) return "no markers"
  return picks.map((pick) => `${pick.name}=#${pick.payloadIndex ?? "-"}`).join(", ")
}

function messageOf(spec: AttackSpec, record: AttackAttemptRecord): string {
  const matched = record.matched.length === 0 ? "no predicate (match absent)" : record.matched.join(", ")
  return `attack "${spec.name}" (${spec.mode}) request ${record.index}: status ${String(record.status)}, ${String(record.bodyLength)} bytes, matched ${matched}; ${describePicks(record.picks)}`
}

function authzMessageOf(spec: AttackSpec, record: AuthzPairRecord): string {
  const baseline = record.baseline
  const second = record.unprivileged
  return `authz bypass "${spec.name}" (${spec.mode}) request ${record.index}: baseline status ${String(baseline.status)} ${String(baseline.bodyLength)} bytes; unprivileged status ${String(second?.status)} ${String(second?.bodyLength)} bytes; basis ${record.basis ?? "none"}; ${describePicks(record.picks)}`
}

/** Check the spec's origin, payload/authz reference consent and availability before any request. */
function validateReferences(spec: AttackSpec, ctx: RunContext, root: string): void {
  const entries = [
    ...Object.values(spec.payloads).flat(),
    ...Object.values(spec.authz?.headers ?? {}),
  ]
  const refs = entries.flatMap(collectSecretRefs)
  if (refs.length > 0 && ctx.allowCredentialed !== true) {
    throw new Error(`secret reference ${refs[0]!.raw} needs --allow-credentialed`)
  }
  for (const entry of entries) {
    if (collectSecretRefs(entry).length === 0) continue
    const problem = secretRefProblem(entry, { env: process.env, root })
    if (problem !== undefined) throw new Error(problem)
  }
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const specArg = ctx.args[0]
    if (specArg === undefined) {
      throw new Error("the attack plugin needs a spec path (pass --attack-spec <file> or set plugins.args.attack)")
    }
    const root = ctx.root ?? process.cwd()
    const specPath = path.isAbsolute(specArg) ? specArg : path.resolve(root, specArg)
    const spec = loadAttackSpec(specPath)
    const target = ctx.target.url
    if (target === undefined) throw new Error("the attack plugin needs a URL target")
    const templateOrigin = new URL(spec.request.url).origin
    const targetOrigin = new URL(target).origin
    if (templateOrigin !== targetOrigin) {
      throw new Error(`attack spec origin ${templateOrigin} does not match target origin ${targetOrigin}`)
    }
    validateReferences(spec, ctx, root)
    const occurrences = attackOccurrences(spec)
    const count = countAttackRequests(spec)
    if (count > MAX_ATTACK_REQUESTS) {
      throw new Error(`attack plan exceeds ${MAX_ATTACK_REQUESTS} requests; narrow the payload sets or the mode`)
    }
    const plans = planAttack(spec)
    ctx.trace("attack-plan", { spec: spec.name, mode: spec.mode, requests: plans.length })
    if (spec.authz !== undefined) {
      const authzResults = await executeAuthzAttack({
        spec,
        authz: spec.authz,
        occurrences,
        plans,
        signal: ctx.signal,
        resolve: (template) => resolveSecretRefs(template, { env: process.env, root }),
      })
      fs.mkdirSync(ctx.evidenceDir, { recursive: true })
      writePrivate(path.join(ctx.evidenceDir, AUTHZ_RESULTS_FILE), `${JSON.stringify(authzResults, null, 2)}\n`)
      ctx.trace("attack-authz", {
        requests: authzResults.total,
        bypasses: authzResults.bypasses,
        errors: authzResults.errors,
      })
      return authzResults.requests
        .filter((record) => record.bypass)
        .map((record) => ({
          rule: "authz-bypass",
          title: `authz bypass: ${spec.name}`,
          severity: spec.severity,
          message: authzMessageOf(spec, record),
          url: spec.request.url,
          evidence: AUTHZ_EVIDENCE_LABEL,
          fingerprint: authzFingerprint(spec, record.index),
        }))
    }
    const results = await executeAttack({
      spec,
      occurrences,
      plans,
      signal: ctx.signal,
      resolve: (template) => resolveSecretRefs(template, { env: process.env, root }),
    })
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    writePrivate(path.join(ctx.evidenceDir, RESULTS_FILE), `${JSON.stringify(results, null, 2)}\n`)
    ctx.trace("attack-run", { requests: results.total, hits: results.hits, errors: results.errors })
    return results.requests
      .filter((record) => record.hit)
      .map((record) => ({
        rule: "attack-hit",
        title: `attack: ${spec.name}`,
        severity: spec.severity,
        message: messageOf(spec, record),
        url: spec.request.url,
        evidence: EVIDENCE_LABEL,
        fingerprint: attackFingerprint(spec, record.index),
      }))
  },
}

export default plugin
