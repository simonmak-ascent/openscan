/**
 * SARIF 2.1.0 export of a ScanReport.
 *
 * One run, one driver (OpenScan), one rule per distinct plugin+rule pair, one result per finding.
 * `partialFingerprints` carries the finding id so code-scanning style consumers can match across
 * runs. Levels follow SARIF: error for critical/high, warning for medium, note for low/info.
 */
import type { Finding } from "../findings.ts"
import type { Severity } from "../plugin.ts"
import { OPENSCAN_VERSION } from "../version.ts"
import type { ScanReport } from "./json.ts"

export const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json"
export const OPENSCAN_REPO = "https://github.com/simonmak-ascent/openscan"

export function sarifLevel(severity: Severity): "error" | "warning" | "note" {
  if (severity === "critical" || severity === "high") return "error"
  if (severity === "medium") return "warning"
  return "note"
}

function ruleId(finding: Finding): string {
  return `${finding.plugin}.${finding.rule}`
}

const SECURITY_SEVERITY: Record<Severity, string> = {
  critical: "9.5",
  high: "8.0",
  medium: "5.5",
  low: "3.0",
  info: "0.0",
}

function precisionOf(confidence: number | undefined): "very-high" | "high" | "medium" | "low" | undefined {
  if (confidence === undefined) return undefined
  if (confidence >= 0.8) return "very-high"
  if (confidence >= 0.6) return "high"
  if (confidence >= 0.4) return "medium"
  return "low"
}

export function buildSarif(
  report: ScanReport,
  toolVersion: string = OPENSCAN_VERSION,
  suppressed: readonly Finding[] = [],
): unknown {
  const toolsById = new Map((report.tools ?? []).map((tool) => [tool.id, tool]))
  const suppressedIds = new Set(suppressed.map((finding) => finding.id))
  const rules = new Map<
    string,
    {
      id: string
      shortDescription: { text: string }
      helpUri?: string
      properties?: Record<string, unknown>
    }
  >()
  const cweIds = new Set<string>()
  const owaspIds = new Set<string>()
  const asvsIds = new Set<string>()
  for (const finding of [...report.findings, ...suppressed]) {
    for (const id of finding.cwe) cweIds.add(id)
    if (finding.owasp !== undefined) owaspIds.add(finding.owasp)
    for (const id of finding.asvs ?? []) asvsIds.add(id)
    const id = ruleId(finding)
    if (rules.has(id)) continue
    const homepage = toolsById.get(finding.plugin)?.homepage
    const precision = precisionOf(finding.confidence)
    rules.set(id, {
      id,
      shortDescription: { text: finding.title },
      ...(homepage !== undefined ? { helpUri: homepage } : {}),
      properties: {
        "security-severity": SECURITY_SEVERITY[finding.severity],
        ...(precision !== undefined ? { precision } : {}),
      },
    })
  }
  const taxonomies = [
    {
      name: "CWE",
      version: "4.0",
      informationUri: "https://cwe.mitre.org/",
      taxa: [...cweIds].sort().map((id) => ({ id })),
    },
    {
      name: "OWASP Top 10",
      version: "2025",
      informationUri: "https://owasp.org/Top10/2025/",
      taxa: [...owaspIds].sort().map((id) => ({ id })),
    },
    {
      name: "OWASP ASVS",
      version: "5.0.0",
      informationUri: "https://owasp.org/www-project-application-security-verification-standard/",
      taxa: [...asvsIds].sort().map((id) => ({ id })),
    },
  ]
  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "OpenScan",
            version: toolVersion,
            informationUri: OPENSCAN_REPO,
            rules: [...rules.values()],
          },
        },
        taxonomies,
        properties: {
          tools: report.tools ?? [],
          suppressed: report.summary.suppressed,
          outsideDiff: report.summary.outsideDiff,
        },
        results: [...report.findings, ...suppressed].map((finding) => {
          const tool = toolsById.get(finding.plugin)
          const codeFlows = finding.codeFlows ?? []
          const isSuppressed = suppressedIds.has(finding.id)
          return {
            ruleId: ruleId(finding),
            level: sarifLevel(finding.severity),
            message: { text: finding.message },
            ...(finding.newSinceBaseline === undefined
              ? {}
              : { baselineState: finding.newSinceBaseline ? "new" : "unchanged" }),
            ...(isSuppressed
              ? { suppressions: [{ kind: "external", justification: "suppressed by triage policy" }] }
              : {}),
            locations: [
              {
                physicalLocation: {
                  ...(finding.location.file !== undefined
                    ? { artifactLocation: { uri: finding.location.file } }
                    : {}),
                  ...(finding.location.line !== undefined
                    ? { region: { startLine: finding.location.line } }
                    : {}),
                },
              },
            ],
            partialFingerprints: { openscanFingerprint: finding.id },
            ...(codeFlows.length > 0
              ? {
                  codeFlows: codeFlows.map((flow) => ({
                    ...(flow.message !== undefined ? { message: { text: flow.message } } : {}),
                    threadFlows: [
                      {
                        locations: flow.locations.map((location) => ({
                          location: {
                            ...(location.message !== undefined ? { message: { text: location.message } } : {}),
                            physicalLocation: {
                              ...(location.file !== undefined ? { artifactLocation: { uri: location.file } } : {}),
                              ...(location.line !== undefined ? { region: { startLine: location.line } } : {}),
                            },
                          },
                        })),
                      },
                    ],
                  })),
                }
              : {}),
            ...(finding.cwe.length > 0 || finding.owasp !== undefined || (finding.asvs ?? []).length > 0
              ? {
                  // SARIF reportingDescriptorReference: no taxonomyIndex; resolve by component name.
                  taxa: [
                    ...finding.cwe.map((id) => ({ id, toolComponent: { name: "CWE" } })),
                    ...(finding.owasp !== undefined
                      ? [{ id: finding.owasp, toolComponent: { name: "OWASP Top 10" } }]
                      : []),
                    ...(finding.asvs ?? []).map((id) => ({ id, toolComponent: { name: "OWASP ASVS" } })),
                  ],
                }
              : {}),
            properties: {
              plugin: finding.plugin,
              severity: finding.severity,
              ...(tool !== undefined
                ? {
                    tool: {
                      id: tool.id,
                      name: tool.name,
                      ...(tool.homepage !== undefined ? { homepage: tool.homepage } : {}),
                    },
                  }
                : {}),
              ...(finding.owasp !== undefined ? { owasp: finding.owasp } : {}),
              ...(finding.cwe.length > 0 ? { cwe: finding.cwe } : {}),
            },
          }
        }),
      },
    ],
  }
}

export function renderSarif(report: ScanReport, suppressed: readonly Finding[] = []): string {
  return `${JSON.stringify(buildSarif(report, OPENSCAN_VERSION, suppressed), null, 2)}\n`
}
