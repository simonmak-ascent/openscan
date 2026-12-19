/**
 * Named scan policies: a per-target bundle of plugin selection, extra args and consent.
 *
 * A policy is applied to the loaded config before a run starts (`--policy <name>`), so every
 * later check (registry, DAST guard, reference preflight) sees the effective configuration.
 * `enable` replaces the configured list; `args` are appended per plugin; `safety` is merged.
 */
import { ConfigError } from "./config.ts"
import type { OpenscanConfig } from "./schema.ts"
import { MAX_PLUGIN_ARGS } from "./schema.ts"

export interface ScanPolicy {
  enable?: string[]
  args?: Record<string, string[]>
  safety?: { allowActive?: boolean; allowCredentialed?: boolean; allowRemote?: boolean }
}

/**
 * Apply the policy named on the command line. An inherited property name is not a policy
 * (`Object.hasOwn`), and an unknown name is an error message rather than an empty policy.
 */
export function applyNamedPolicy(
  config: OpenscanConfig,
  name: string,
): { config: OpenscanConfig; error?: string } {
  const policy = Object.hasOwn(config.policies, name) ? config.policies[name] : undefined
  if (policy === undefined) return { config, error: `unknown policy ${name}` }
  return { config: applyPolicy(config, policy) }
}

/** The config a policy produces, or a `ConfigError` when its args overshoot the cap. */
export function applyPolicy(config: OpenscanConfig, policy: ScanPolicy): OpenscanConfig {
  const args: Record<string, string[]> = { ...config.plugins.args }
  for (const [id, extra] of Object.entries(policy.args ?? {})) {
    const merged = [...(args[id] ?? []), ...extra]
    if (merged.length > MAX_PLUGIN_ARGS) {
      throw new ConfigError(`policy args for ${id} exceed ${MAX_PLUGIN_ARGS} entries`)
    }
    args[id] = merged
  }
  return {
    ...config,
    plugins: {
      ...config.plugins,
      ...(policy.enable === undefined ? {} : { enable: policy.enable }),
      args,
    },
    safety: { ...config.safety, ...(policy.safety ?? {}) },
  }
}
