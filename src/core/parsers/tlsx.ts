/**
 * tlsx `-json` (JSONL) → TLS findings.
 *
 * A certificate problem (expired, self-signed, mismatched, revoked, untrusted) is a finding with
 * its own severity; a healthy endpoint is one info row naming the TLS version.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface TlsxLine {
  host?: string
  port?: string | number
  tls_version?: string
  cipher?: string
  expired?: boolean
  self_signed?: boolean
  mismatched?: boolean
  revoked?: boolean
  untrusted?: boolean
  subject_cn?: string
  issuer_cn?: string
}

interface TlsxProblem {
  rule: string
  severity: Severity
  message: string
  cwe?: string[]
}

function problems(line: TlsxLine): TlsxProblem[] {
  const found: TlsxProblem[] = []
  const cert = ["CWE-295"]
  if (line.expired === true) found.push({ rule: "tlsx-expired", severity: "high", message: "the TLS certificate is expired", cwe: cert })
  if (line.revoked === true) found.push({ rule: "tlsx-revoked", severity: "high", message: "the TLS certificate is revoked", cwe: cert })
  if (line.self_signed === true) found.push({ rule: "tlsx-self-signed", severity: "medium", message: "the TLS certificate is self-signed", cwe: cert })
  if (line.mismatched === true) found.push({ rule: "tlsx-mismatched", severity: "medium", message: "the certificate does not match the host", cwe: cert })
  if (line.untrusted === true) found.push({ rule: "tlsx-untrusted", severity: "medium", message: "the certificate chain is untrusted", cwe: cert })
  const version = (line.tls_version ?? "").toLowerCase()
  if (["ssl30", "ssl3", "tls10", "tls1", "tls11", "tls1.1"].includes(version)) {
    found.push({ rule: "tlsx-weak-tls", severity: "medium", message: `weak TLS version ${version}`, cwe: ["CWE-326"] })
  }
  return found
}

export function parseTlsx(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  let lines = 0
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let entry: TlsxLine
    try {
      entry = JSON.parse(line) as TlsxLine
    } catch {
      continue
    }
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue
    lines += 1
    const location = entry.host !== undefined ? `${entry.host}${entry.port !== undefined ? `:${entry.port}` : ""}` : undefined
    const found = problems(entry)
    if (found.length === 0) {
      findings.push({
        rule: "tlsx-tls",
        title: "TLS endpoint",
        severity: "info",
        message: `${entry.tls_version ?? "TLS"} ${entry.cipher ?? ""}${
          entry.issuer_cn !== undefined ? ` (issuer ${entry.issuer_cn})` : ""
        }`.trim(),
        ...(location !== undefined ? { url: `tls://${location}` } : {}),
      })
    }
    for (const item of found) {
      findings.push({
        rule: item.rule,
        title: "TLS certificate",
        severity: item.severity,
        message: item.message,
        ...(item.cwe !== undefined ? { cwe: item.cwe } : {}),
        ...(location !== undefined ? { url: `tls://${location}` } : {}),
      })
    }
  }
  if (findings.length === 0 && lines === 0 && text.trim() !== "") {
    throw new ParseError("tlsx-jsonl: no JSON line could be parsed")
  }
  return findings
}
