/** Target argv construction: the `--` separator and the single-pass placeholder substitution. */
import type { Target } from "../plugin.ts"

/** The placeholders a manifest may use; the one list the substitution derives from. */
export const PLACEHOLDERS = ["target", "host", "workDir", "evidenceDir", "pluginDir"] as const
const PLACEHOLDER_PATTERN = new RegExp(`\\{(${PLACEHOLDERS.join("|")})\\}`, "g")

/**
 * Insert `--` before a standalone `{target}` so a target name can never be read as an option
 * (argument injection, CWE-88). Flag-valued targets use the `--flag={target}` form instead.
 */
export function withTargetSeparator(argv: string[]): string[] {
  const out: string[] = []
  for (const [index, arg] of argv.entries()) {
    if (arg === "{target}" && argv[index - 1] !== "--") out.push("--")
    out.push(arg)
  }
  return out
}

export interface PlaceholderContext {
  target: Target
  workDir: string
  evidenceDir: string
  pluginDir: string
}

/** One pass only: a target path containing `{workDir}` must not be re-expanded. */
export function substitutePlaceholders(value: string, context: PlaceholderContext): string {
  const placeholders: Record<string, string> = {
    target: context.target.path ?? context.target.url ?? context.target.host ?? "",
    host: context.target.host ?? "",
    workDir: context.workDir,
    evidenceDir: context.evidenceDir,
    pluginDir: context.pluginDir,
  }
  return value.replace(PLACEHOLDER_PATTERN, (_, key: string) => placeholders[key] ?? "")
}
