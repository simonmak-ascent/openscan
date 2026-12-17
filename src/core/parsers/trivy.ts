/**
 * Trivy `--format json` → raw findings.
 *
 * One Trivy document carries three result kinds (vulnerabilities, misconfigurations, secrets);
 * all three normalise into the same raw shape, which is the aggregation OpenScan exists to do.
 */
import { severityFromTrivy } from "../findings.ts"
import type { RawFinding } from "../plugin.ts"

interface TrivyVulnerability {
  VulnerabilityID?: string
  PkgName?: string
  InstalledVersion?: string
  FixedVersion?: string
  Severity?: string
  Title?: string
  Description?: string
  CweIDs?: string[]
}

interface TrivyMisconfiguration {
  ID?: string
  Title?: string
  Description?: string
  Severity?: string
  CauseMetadata?: { StartLine?: number }
}

interface TrivySecret {
  RuleID?: string
  Title?: string
  Severity?: string
  StartLine?: number
}

interface TrivyResult {
  Target?: string
  Vulnerabilities?: TrivyVulnerability[]
  Misconfigurations?: TrivyMisconfiguration[]
  Secrets?: TrivySecret[]
}

interface TrivyJson {
  Results?: TrivyResult[]
}

export function parseTrivy(text: string): RawFinding[] {
  let doc: TrivyJson
  try {
    doc = JSON.parse(text) as TrivyJson
  } catch (error) {
    throw new Error(`trivy-json: output is not JSON`)
  }
  if (doc === null || typeof doc !== "object") throw new Error("trivy-json: expected a JSON object")
  if (!Array.isArray(doc.Results)) throw new Error("trivy-json: no Results[]")
  const findings: RawFinding[] = []
  for (const result of doc.Results) {
    if (result === null || typeof result !== "object") throw new Error("trivy-json: malformed result entry")
    for (const vuln of result.Vulnerabilities ?? []) {
      if (vuln === null || typeof vuln !== "object") throw new Error("trivy-json: malformed vulnerability entry")
      const fixed = vuln.FixedVersion !== undefined && vuln.FixedVersion !== ""
      findings.push({
        rule: vuln.VulnerabilityID ?? "trivy-vulnerability",
        title: vuln.Title ?? vuln.VulnerabilityID,
        severity: severityFromTrivy(vuln.Severity ?? "UNKNOWN"),
        message: `${vuln.PkgName ?? "package"} ${vuln.InstalledVersion ?? "?"}${
          fixed ? ` → fix in ${vuln.FixedVersion}` : " (no fixed version known)"
        }: ${vuln.Title ?? vuln.VulnerabilityID ?? ""}`,
        ...(result.Target !== undefined ? { file: result.Target } : {}),
        ...(Array.isArray(vuln.CweIDs) ? { cwe: vuln.CweIDs.map(normaliseCwe) } : {}),
      })
    }
    for (const misconfig of result.Misconfigurations ?? []) {
      if (misconfig === null || typeof misconfig !== "object") throw new Error("trivy-json: malformed misconfiguration entry")
      findings.push({
        rule: misconfig.ID ?? "trivy-misconfig",
        title: misconfig.Title,
        severity: severityFromTrivy(misconfig.Severity ?? "UNKNOWN"),
        message: misconfig.Description ?? misconfig.Title ?? "misconfiguration",
        ...(result.Target !== undefined ? { file: result.Target } : {}),
        ...(misconfig.CauseMetadata?.StartLine !== undefined
          ? { line: misconfig.CauseMetadata.StartLine }
          : {}),
      })
    }
    for (const secret of result.Secrets ?? []) {
      if (secret === null || typeof secret !== "object") throw new Error("trivy-json: malformed secret entry")
      findings.push({
        rule: secret.RuleID ?? "trivy-secret",
        title: secret.Title,
        severity: severityFromTrivy(secret.Severity ?? "UNKNOWN"),
        // The matched value is never copied: it stays in the raw evidence.
        message: `potential secret (${secret.Title ?? secret.RuleID ?? "rule"}); value kept only in raw evidence`,
        ...(result.Target !== undefined ? { file: result.Target } : {}),
        ...(secret.StartLine !== undefined ? { line: secret.StartLine } : {}),
      })
    }
  }
  return findings
}

function normaliseCwe(value: string): string {
  return /^CWE-\d+$/i.test(value) ? value.toUpperCase() : value
}
