/**
 * kubeconform `-output json` → raw findings for invalid or errored resources.
 * Valid and skipped resources are counts only (the tool omits them from `resources`).
 */
import type { RawFinding } from "../plugin.ts"

interface KubeconformResource {
  filename?: string
  kind?: string
  name?: string
  version?: string
  status?: string
  msg?: string
}

interface KubeconformReport {
  resources?: KubeconformResource[]
  summary?: { valid?: number; invalid?: number; errors?: number; skipped?: number }
}

export function parseKubeconform(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("kubeconform-json: output is empty")
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error("kubeconform-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("kubeconform-json: expected a report object")
  }
  const report = doc as KubeconformReport
  if (!Array.isArray(report.resources)) throw new Error("kubeconform-json: missing resources[]")
  const findings: RawFinding[] = []
  for (const resource of report.resources) {
    if (resource === null || typeof resource !== "object") continue
    const status = (resource.status ?? "").toLowerCase()
    if (status === "statusvalid" || status === "statusskipped") continue
    const kind = resource.kind ?? "resource"
    findings.push({
      rule: `k8s-${status.replace(/^status/, "").toLowerCase() || "invalid"}`,
      severity: status === "statusinvalid" ? "medium" : "low",
      message: `${kind} ${resource.name ?? ""} (${resource.version ?? "?"}): ${resource.msg ?? "schema validation failed"}`.trim(),
      ...(resource.filename !== undefined ? { file: resource.filename } : {}),
    })
  }
  return findings
}
