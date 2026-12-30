/**
 * The effective `plugins.args` for one run: the configured map plus the DAST conveniences
 * (a ZAP context file, an API spec) that save hand-written flags.
 *
 * The policy's own args are already merged into the config by `applyPolicy`; this only adds flags
 * derived from other settings. It never reads a credential: the ZAP context path and the spec path
 * are recorded like any other arg, and the context file itself stays operator-owned.
 */
import fs from "node:fs"
import path from "node:path"

import { MAX_ATTACK_REQUESTS, countAttackRequests } from "../core/attack/plan.ts"
import { loadAttackSpec } from "../core/attack/spec.ts"
import type { Target } from "../core/plugin.ts"
import type { RegisteredPlugin } from "../core/registry.ts"
import { collectSecretRefs, secretRefProblem } from "../core/secret-ref.ts"
import type { OpenscanConfig } from "../core/schema.ts"

export interface DastArgs {
  args: Record<string, string[]>
  error?: string
}

export function dastPluginArgs(
  config: OpenscanConfig,
  runnable: readonly RegisteredPlugin[],
  root: string,
  apiSpec: string | undefined,
): DastArgs {
  const args: Record<string, string[]> = { ...config.plugins.args }
  const zap = config.dast?.zap
  if (zap !== undefined) {
    const contextFile = path.resolve(root, zap.contextFile)
    if (!fs.existsSync(contextFile)) {
      return { args, error: `dast.zap.contextFile not found: ${contextFile}` }
    }
    for (const id of ["zap-baseline", "zap-full"]) {
      if (!runnable.some((plugin) => plugin.manifest.id === id)) continue
      const existing = args[id] ?? []
      // An explicit -n (or -U) from the operator wins over the configured default.
      const injected: string[] = []
      if (!existing.includes("-n")) injected.push("-n", contextFile)
      if (!existing.includes("-U")) injected.push("-U", zap.user ?? "openscan")
      if (injected.length > 0) args[id] = [...existing, ...injected]
    }
  }
  if (apiSpec !== undefined) {
    if (!runnable.some((plugin) => plugin.manifest.id === "schemathesis")) {
      return { args, error: "--api-spec needs the schemathesis plugin enabled" }
    }
    if (!/^https?:\/\//.test(apiSpec) && !fs.existsSync(path.resolve(root, apiSpec))) {
      return { args, error: `--api-spec file not found: ${apiSpec}` }
    }
    const existing = args.schemathesis ?? []
    if (!existing.includes(apiSpec)) args.schemathesis = [apiSpec, ...existing]
  }
  return { args }
}

/**
 * The first problem with a configured reference, or undefined. Only plugins this run will execute
 * are checked (an unavailable plugin reports plugin-unavailable instead), and a credential needs
 * its own consent even when active scanning is allowed.
 */
export function referencePreflight(
  args: Record<string, string[]>,
  runnable: readonly RegisteredPlugin[],
  root: string,
  allowCredentialed: boolean,
): string | undefined {
  for (const plugin of runnable) {
    if (plugin.state !== "available") continue
    for (const arg of args[plugin.manifest.id] ?? []) {
      if (!allowCredentialed) {
        const [ref] = collectSecretRefs(arg)
        if (ref !== undefined) {
          return `plugin ${plugin.manifest.id}: secret reference ${ref.raw} needs --allow-credentialed`
        }
      }
      const problem = secretRefProblem(arg, { env: process.env, root })
      if (problem !== undefined) return `plugin ${plugin.manifest.id}: ${problem}`
    }
  }
  return undefined
}

export interface AttackArgs {
  args: Record<string, string[]>
  /** The spec's template URL, for the authorization preflight. */
  templateUrl?: string
  error?: string
}

/**
 * The `attack` plugin preflight, for the effective spec whether it came from the flag or from
 * `plugins.args.attack` (config or policy): a spec is required, it must load, payload and
 * `authz.headers` references need credentialed consent and must resolve, the template origin must
 * equal the target origin, and the plan must stay under the request cap. The flag's resolved path
 * is prepended to the plugin's args, mirroring the `--api-spec` injection.
 */
export function attackPluginArgs(
  args: Record<string, string[]>,
  runnable: readonly RegisteredPlugin[],
  root: string,
  attackSpecFlag: string | undefined,
  allowCredentialed: boolean,
  target: Target,
): AttackArgs {
  const runnableAttack = runnable.find((plugin) => plugin.manifest.id === "attack")
  if (attackSpecFlag === "true") return { args, error: "--attack-spec needs a file" }
  if (attackSpecFlag !== undefined && target.kind !== "url") {
    return { args, error: "--attack-spec needs a URL target" }
  }
  if (attackSpecFlag !== undefined && runnableAttack === undefined) {
    return { args, error: "--attack-spec needs the attack plugin enabled" }
  }
  if (runnableAttack === undefined) return { args }
  const targetUrl = target.url
  if (targetUrl === undefined) return { args, error: "the attack plugin needs a URL target" }
  const configured = args.attack?.[0]
  if (attackSpecFlag === undefined && configured === undefined) {
    return { args, error: "the attack plugin needs a spec: pass --attack-spec <file> or set plugins.args.attack" }
  }
  const flagPath = attackSpecFlag === undefined ? undefined : path.resolve(root, attackSpecFlag)
  const specRef = flagPath ?? configured!
  let spec: ReturnType<typeof loadAttackSpec>
  try {
    spec = loadAttackSpec(path.isAbsolute(specRef) ? specRef : path.resolve(root, specRef))
  } catch (error) {
    return { args, error: error instanceof Error ? error.message : "attack spec could not be loaded" }
  }
  const entries = [...Object.values(spec.payloads).flat(), ...Object.values(spec.authz?.headers ?? {})]
  const refs = entries.flatMap(collectSecretRefs)
  if (refs.length > 0 && !allowCredentialed) {
    return { args, error: `plugin attack: secret reference ${refs[0]!.raw} needs --allow-credentialed` }
  }
  for (const entry of entries) {
    if (collectSecretRefs(entry).length === 0) continue
    const problem = secretRefProblem(entry, { env: process.env, root })
    if (problem !== undefined) return { args, error: `plugin attack: ${problem}` }
  }
  const origin = new URL(spec.request.url).origin
  const targetOrigin = new URL(targetUrl).origin
  if (origin !== targetOrigin) {
    return { args, error: `attack spec origin ${origin} does not match target origin ${targetOrigin}` }
  }
  try {
    if (countAttackRequests(spec) > MAX_ATTACK_REQUESTS) {
      return { args, error: `attack plan exceeds ${MAX_ATTACK_REQUESTS} requests` }
    }
  } catch (error) {
    return { args, error: error instanceof Error ? error.message : "attack plan is invalid" }
  }
  const next: Record<string, string[]> = { ...args }
  if (flagPath !== undefined) next.attack = [flagPath, ...(args.attack ?? [])]
  return { args: next, templateUrl: spec.request.url }
}
