/** Pure outcome classification for a command adapter: no spawn, no write, no trace. */
import { ParseDepthError, ParseTimeoutError } from "../parsers/index.ts"
import type { CommandSpec } from "../plugin.ts"

export type ExitClass = "fatal" | "findings" | "undeclared"

/** Which bucket a process exit code falls in, per the manifest's declared codes. */
export function classifyCommandExit(code: number | null, spec: CommandSpec): ExitClass {
  const codes = spec.exitCodes ?? {}
  if (code !== null && (codes.fatal ?? []).includes(code)) return "fatal"
  if (code !== null && (codes.findings ?? [0]).includes(code)) return "findings"
  return "undeclared"
}

/** The `limit` tag a parse failure carries, if any. */
export function limitTag(error: unknown): { limit?: "depth-cap" | "timeout" } {
  if (error instanceof ParseDepthError) return { limit: "depth-cap" }
  if (error instanceof ParseTimeoutError) return { limit: "timeout" }
  return {}
}
