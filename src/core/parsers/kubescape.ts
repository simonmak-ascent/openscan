/**
 * Kubescape JSON report → Kubernetes/IaC findings.
 *
 * Kubescape nests failed controls under each resource. The parser is tolerant of the v3 layout:
 * `results[].controls[]` with `controlID`, `name`, `status.status` and an optional severity score;
 * the resource's file comes from `resourceSource`.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface KubescapeControl {
  controlID?: string
  name?: string
  status?: { status?: string }
  severity?: { scoreFactor?: number } | number
  rules?: { name?: string; paths?: { failedPath?: string }[] }[]
}

interface KubescapeResult {
  resourceID?: string
  resourceSource?: { relativePath?: string; fileName?: string }
  controls?: KubescapeControl[]
}

interface KubescapeJson {
  results?: KubescapeResult[]
}

function severityOf(control: KubescapeControl): Severity {
  const raw = typeof control.severity === "number" ? control.severity : control.severity?.scoreFactor
  if (raw === undefined) return "medium"
  if (raw >= 9) return "critical"
  if (raw >= 7) return "high"
  if (raw >= 4) return "medium"
  if (raw > 0) return "low"
  return "info"
}

export function parseKubescape(text: string): RawFinding[] {
  let doc: KubescapeJson
  try {
    doc = JSON.parse(text) as KubescapeJson
  } catch {
    throw new ParseError("kubescape-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object") throw new ParseError("kubescape-json: expected a JSON object")
  if (!Array.isArray(doc.results)) throw new ParseError("kubescape-json: no results[]")
  const findings: RawFinding[] = []
  for (const result of doc.results) {
    if (result === null || typeof result !== "object") throw new ParseError("kubescape-json: malformed result entry")
    const file = result.resourceSource?.relativePath ?? result.resourceSource?.fileName
    for (const control of result.controls ?? []) {
      if (control === null || typeof control !== "object") throw new ParseError("kubescape-json: malformed control entry")
      if ((control.status?.status ?? "").toLowerCase() !== "failed") continue
      const failedPaths = (control.rules ?? [])
        .filter((rule) => rule !== null && typeof rule === "object")
        .flatMap((rule) => rule.paths ?? [])
        .filter((entry) => entry !== null && typeof entry === "object")
        .map((entry) => entry.failedPath)
        .filter((value): value is string => value !== undefined && value !== "")
      findings.push({
        rule: control.controlID ?? control.name ?? "kubescape",
        title: control.name,
        severity: severityOf(control),
        message: `${control.name ?? control.controlID ?? "Kubescape control"} failed${
          failedPaths.length > 0 ? `: ${failedPaths.slice(0, 2).join(", ").slice(0, 160)}` : ""
        }`,
        ...(file !== undefined ? { file } : {}),
      })
    }
  }
  return findings
}
