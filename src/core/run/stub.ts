/** One synthetic finding for a plugin that could not produce a real one. */
import type { RawFinding } from "../plugin.ts"

export function stubFinding(rule: string, message: string, severity: RawFinding["severity"]): RawFinding {
  return { rule, title: rule, severity, message }
}
