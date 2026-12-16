/**
 * `grant check -o json` → raw findings. Grant evaluates licence policy; a package is reported
 * when its licence decision is "deny". Decisions "allow" and "ignore" are skipped (an ignored
 * package is one the operator deliberately excluded), and a target whose evaluation errored is a
 * parse failure rather than a clean scan.
 */
import type { RawFinding } from "../plugin.ts"

interface GrantLicense {
  id?: string
}

interface GrantPackage {
  name?: string
  version?: string
  decision?: string
  licenses?: GrantLicense[]
}

interface GrantTarget {
  evaluation?: { status?: string; findings?: { packages?: GrantPackage[] } }
}

interface GrantReport {
  run?: { targets?: GrantTarget[] }
}

export function parseGrant(text: string): RawFinding[] {
  if (text.trim() === "") throw new Error("grant-json: output is empty")
  let doc: GrantReport
  try {
    doc = JSON.parse(text) as GrantReport
  } catch {
    throw new Error("grant-json: output is not JSON")
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("grant-json: expected a report object")
  }
  const targets = doc.run?.targets
  if (!Array.isArray(targets)) throw new Error("grant-json: missing run.targets[]")
  const findings: RawFinding[] = []
  for (const target of targets) {
    if (target.evaluation?.status === "error") {
      throw new Error("grant-json: target evaluation failed")
    }
    for (const pkg of target.evaluation?.findings?.packages ?? []) {
      const decision = (pkg.decision ?? "deny").toLowerCase()
      if (decision === "allow" || decision === "ignore") continue
      const licenses = (pkg.licenses ?? []).map((license) => license.id).filter(
        (id): id is string => id !== undefined,
      )
      findings.push({
        rule: `license-${decision}`,
        title: "Licence policy violation",
        severity: decision === "deny" ? "medium" : "low",
        message: `${pkg.name ?? "package"}@${pkg.version ?? "?"}: licence ${
          licenses.length > 0 ? licenses.join(", ") : "unknown"
        } ${decision} by policy`,
      })
    }
  }
  return findings
}
