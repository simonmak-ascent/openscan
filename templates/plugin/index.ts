/**
 * A code plugin: the default export is `{ run(ctx) }`; the manifest lives in plugin.json.
 *
 * Replace the example with a real check. `ctx` gives the target, a fresh work directory, an
 * evidence directory (mode 0700; write files 0600), a logger, `trace` (a checkpoint on the run
 * timeline, shown as `plugin:<event>`), an abort signal, and `exec()` (argv array, no shell,
 * allowlisted environment, timeout).
 */
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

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
