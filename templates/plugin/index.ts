/**
 * A code plugin: the default export is `{ run(ctx) }`; the manifest lives in plugin.json.
 *
 * The structural types below are defined locally so this file is self-contained in any project
 * (an installed OpenScan keeps its own types in the `@simonmak-ascent/openscan` package); they mirror
 * `RawFinding`/`RunContext` in the plugin contract.
 *
 * Replace the example with a real check. `ctx` gives the target, a fresh work directory, an
 * evidence directory (mode 0700; write files 0600), a logger, `trace` (a checkpoint on the run
 * timeline, shown as `plugin:<event>`), `args` (validated extra arguments from `plugins.args`;
 * the raw, recorded list) and `resolvedArgs` (the same entries with secret references resolved —
 * opt in by spreading it into `exec`, and never log it),
 * an abort signal, and `exec()` (argv array, no shell, allowlisted environment, timeout).
 */

type Severity = "critical" | "high" | "medium" | "low" | "info"

interface ExecResult {
  code: number | null
  signal: string | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated: boolean
}

interface RunContext {
  runId: string
  target: { id: string; kind: "path" | "url"; path?: string; url?: string }
  workDir: string
  evidenceDir: string
  log(message: string): void
  trace(event: string, data?: Record<string, unknown>): void
  args: readonly string[]
  resolvedArgs: readonly string[]
  signal: AbortSignal
  exec(
    command: string,
    args: string[],
    options?: {
      cwd?: string
      timeoutMs?: number
      signal?: AbortSignal
      env?: Record<string, string>
    },
  ): Promise<ExecResult>
}

interface RawFinding {
  rule: string
  title?: string
  severity: Severity
  message: string
  file?: string
  line?: number
  column?: number
  url?: string
  cwe?: string[]
  owasp?: string
  fingerprint?: string
  evidence?: string
  remediation?: string
  confidence?: number
  fixable?: boolean
}

interface PluginModule {
  run(ctx: RunContext): Promise<RawFinding[]>
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    ctx.trace("start", { target: ctx.target.id })
    ctx.log(`scanning ${ctx.target.id}`)
    const findings: RawFinding[] = [
      {
        rule: "example-rule",
        title: "Example finding",
        severity: "info",
        message: "Replace this with a real check, or delete the file when you add a command adapter.",
        owasp: "A05",
        remediation: "Upgrade to the fixed version, then re-run the scan.",
      },
    ]
    ctx.trace("done", { findings: findings.length })
    return findings
  },
}

export default plugin
