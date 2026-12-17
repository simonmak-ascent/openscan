/**
 * schemathesis code plugin: runs the tool against the URL target with the spec from `plugins.args`,
 * keeps the NDJSON report in the work directory (copied to evidence) and maps failed checks to
 * findings. Request bodies and headers are never copied.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../../src/core/evidence.ts"
import type { PluginModule, RawFinding, RunContext, Severity } from "../../src/core/plugin.ts"

interface SchemathesisFailure {
  type?: string
  code?: string
  operation?: string
  title?: string
  message?: string
  severity?: string
}

interface SchemathesisCheck {
  name?: string
  status?: string
  failure_info?: { failure?: SchemathesisFailure }
}

interface SchemathesisEvent {
  recorder?: {
    label?: string
    checks?: Record<string, SchemathesisCheck[]>
    interactions?: Record<string, { request?: { uri?: string } }>
  }
  status?: string
}

function severityFromSchemathesis(severity: string | undefined): Severity {
  switch ((severity ?? "").toLowerCase()) {
    case "critical":
      return "critical"
    case "high":
      return "high"
    case "medium":
      return "medium"
    case "low":
      return "low"
    default:
      return "medium"
  }
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.url
    if (target === undefined) throw new Error("the schemathesis plugin needs a URL target")
    const spec = ctx.args[0]
    if (spec === undefined) throw new Error("the schemathesis plugin needs a spec path in plugins.args")
    // The child runs in a fresh work directory; resolve a local spec against the caller's cwd.
    const specArg = /^[a-z][a-z0-9+.-]*:\/\//i.test(spec) ? spec : path.resolve(spec)
    const reportDir = path.join(ctx.workDir, "schemathesis-report")
    fs.mkdirSync(reportDir, { recursive: true })
    const result = await ctx.exec(
      "schemathesis",
      [
        "run",
        specArg,
        "--url",
        target,
        "--phases",
        "coverage",
        "--rate-limit",
        "5/s",
        "--checks",
        "status_code_conformance,not_a_server_error",
        "--report",
        "ndjson",
        "--report-dir",
        reportDir,
      ],
      { timeoutMs: 240_000 },
    )
    if (result.timedOut) throw new Error("schemathesis timed out")
    if (result.code !== 0 && result.code !== 1) {
      throw new Error(`schemathesis could not complete the run (exit ${String(result.code)})`)
    }
    const reports = fs.existsSync(reportDir)
      ? fs.readdirSync(reportDir).filter((name) => name.endsWith(".ndjson"))
      : []
    if (reports.length === 0) {
      throw new Error(`schemathesis wrote no NDJSON report (exit ${String(result.code)})`)
    }
    const findings: RawFinding[] = []
    reports.sort()
    reports.forEach((name, index) => {
      const outputName = index === 0 ? "report.ndjson" : `report-${index}.ndjson`
      const label = `schemathesis/${outputName}`
      const raw = fs.readFileSync(path.join(reportDir, name), "utf8")
      writePrivate(path.join(ctx.evidenceDir, outputName), raw)
      for (const line of raw.split("\n")) {
        if (line.trim() === "") continue
        let doc: Record<string, SchemathesisEvent>
        try {
          doc = JSON.parse(line) as Record<string, SchemathesisEvent>
        } catch {
          // A timeout can leave an unterminated final line.
          if (line === raw.split("\n").at(-1)) continue
          throw new Error("schemathesis-ndjson: a line is not JSON")
        }
        if (doc === null || typeof doc !== "object") continue
        const event = doc.ScenarioFinished
        if (event === undefined || event.status !== "failure") continue
        const checks = event.recorder?.checks ?? {}
        for (const [caseId, caseChecks] of Object.entries(checks)) {
          for (const check of caseChecks ?? []) {
            if (check.status !== "failure") continue
            const failure = check.failure_info?.failure ?? {}
            const uri = event.recorder?.interactions?.[caseId]?.request?.uri
            findings.push({
              rule: failure.code ?? check.name ?? "schemathesis",
              ...(failure.title !== undefined ? { title: failure.title } : {}),
              severity: severityFromSchemathesis(failure.severity),
              message: `${failure.operation ?? event.recorder?.label ?? "API call"}: ${
                (failure.message ?? "a check failed").split("\n")[0] ?? ""
              }`,
              ...(uri !== undefined ? { url: uri } : {}),
              evidence: label,
            })
          }
        }
      }
    })
    return findings
  },
}

export default plugin
