/**
 * SARIF 2.1.0 export of a ScanReport.
 *
 * One run, one driver (OpenScan), one rule per distinct plugin+rule pair, one result per finding.
 * `partialFingerprints` carries the finding id so code-scanning style consumers can match across
 * runs. Levels follow SARIF: error for critical/high, warning for medium, note for low/info.
 */
import type { Finding } from "../findings.ts"
import type { Severity } from "../plugin.ts"
import { OPENSCAN_VERSION } from "../runner.ts"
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

export function buildSarif(report: ScanReport, toolVersion: string = OPENSCAN_VERSION): unknown {
  const toolsById = new Map((report.tools ?? []).map((tool) => [tool.id, tool]))
  const rules = new Map<
    string,
    { id: string; shortDescription: { text: string }; helpUri?: string }
  >()
  for (const finding of report.findings) {
    const id = ruleId(finding)
    if (rules.has(id)) continue
    const homepage = toolsById.get(finding.plugin)?.homepage
    rules.set(id, {
      id,
      shortDescription: { text: finding.title },
      ...(homepage !== undefined ? { helpUri: homepage } : {}),
    })
  }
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
        properties: { tools: report.tools ?? [] },
        results: report.findings.map((finding) => {
          const tool = toolsById.get(finding.plugin)
          return {
            ruleId: ruleId(finding),
            level: sarifLevel(finding.severity),
            message: { text: finding.message },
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

export function renderSarif(report: ScanReport): string {
  return `${JSON.stringify(buildSarif(report), null, 2)}\n`
}
