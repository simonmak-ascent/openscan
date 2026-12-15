/** The OWASP Top 10:2025 catalogue, and the documented CWE heuristic that maps into it. */

export const OWASP_2025 = {
  A01: "Broken Access Control (incl. SSRF)",
  A02: "Security Misconfiguration",
  A03: "Software Supply Chain Failures",
  A04: "Cryptographic Failures",
  A05: "Injection",
  A06: "Insecure Design",
  A07: "Authentication Failures",
  A08: "Software or Data Integrity Failures",
  A09: "Security Logging & Alerting Failures",
  A10: "Mishandling of Exceptional Conditions",
  LLM01: "Prompt Injection",
} as const

export type OwaspId = keyof typeof OWASP_2025

/** First match wins. A plugin can always override with RawFinding.owasp. */
const CWE_TO_OWASP: Record<number, OwaspId> = {
  22: "A01", 23: "A01", 35: "A01", 284: "A01", 285: "A01", 639: "A01", 918: "A01",
  16: "A02", 209: "A02", 256: "A02", 260: "A02", 532: "A02", 798: "A02", 1188: "A02",
  506: "A03", 829: "A03", 1104: "A03", 1357: "A03",
  261: "A04", 310: "A04", 319: "A04", 326: "A04", 327: "A04", 328: "A04", 330: "A04",
  74: "A05", 78: "A05", 79: "A05", 89: "A05", 90: "A05", 94: "A05", 917: "A05",
  20: "A06", 362: "A06", 400: "A06", 770: "A06", 840: "A06",
  287: "A07", 290: "A07", 306: "A07", 307: "A07", 384: "A07", 521: "A07", 613: "A07", 620: "A07",
  345: "A08", 353: "A08", 494: "A08", 502: "A08", 565: "A08", 915: "A08",
  117: "A09", 223: "A09", 311: "A09", 778: "A09",
  248: "A10", 391: "A10", 544: "A10", 703: "A10", 754: "A10", 755: "A10",
}

export function isOwaspId(value: string): value is OwaspId {
  return Object.hasOwn(OWASP_2025, value)
}

export function owaspForCwe(cwe: string): OwaspId | undefined {
  const match = /^CWE-(\d+)$/.exec(cwe)
  if (!match) return undefined
  return CWE_TO_OWASP[Number(match[1])]
}

export function mapOwasp(cwes: string[], override?: string): OwaspId | undefined {
  if (override !== undefined) return isOwaspId(override) ? override : undefined
  for (const cwe of cwes) {
    const id = owaspForCwe(cwe)
    if (id) return id
  }
  return undefined
}

export function owaspName(id: OwaspId): string {
  return OWASP_2025[id]
}
