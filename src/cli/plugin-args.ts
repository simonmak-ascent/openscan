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
