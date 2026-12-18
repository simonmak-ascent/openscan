/** Landing-page content assertions for the catalogue and mapping pages it links to. */

/** Tool ids the catalogue page must keep visible. */
const TOOL_IDS = [
  "semgrep",
  "gitleaks",
  "trivy",
  "osv-scanner",
  "pnpm-audit",
  "nuclei",
  "bandit",
  "gosec",
  "njsscan",
  "trufflehog",
  "grype",
  "checkov",
  "hadolint",
  "zap-baseline",
  "zap-full",
  "kubescape",
  "nikto",
  "wapiti",
  "kics",
  "dockle",
  "dalfox",
  "wafw00f",
  "httpx",
  "lab",
  "psalm",
  "devskim",
  "cppcheck",
  "shellcheck",
  "sqlfluff",
  "gitleaks-git",
  "kingfisher",
  "titus",
  "secretlint",
  "grant",
  "pip-audit",
  "cargo-deny",
  "govulncheck",
  "kubera",
  "spotbugs",
  "opengrep",
  "kube-score",
  "tflint",
  "ansible-lint",
  "ssh-audit",
  "tlsx",
] as const

export interface DocsContentInput {
  /** OWASP Top 10:2025 id → name pairs (from `src/core/owasp.ts`). */
  owasp: ReadonlyArray<readonly [string, string]>
  /** Page stem → `docs/<stem>.md` source. */
  pages: ReadonlyMap<string, string>
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
}

/** Tag-stripped, entity-decoded, whitespace-collapsed lowercase text for content assertions. */
export function plainText(source: string): string {
  return decodeEntities(source.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").toLowerCase()
}

/** Whole-token match: `lab` must not be satisfied by `plugin-unavailable`. */
function mentions(text: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(?<![a-z0-9_-])${escaped}(?![a-z0-9_-])`).test(text)
}

/**
 * V5-content for content owned by another page: the landing page links to the catalogue and the
 * mapping, so those pages must carry every tool id and every OWASP id/name. A missing page is
 * reported rather than silently passing.
 */
export function contentIssues(input: DocsContentInput): string[] {
  const issues: string[] = []
  const toolsPage = input.pages.get("tools")
  if (toolsPage === undefined) {
    issues.push("V5-content: docs/tools.md is missing")
  } else {
    const toolsPlain = plainText(toolsPage)
    for (const id of TOOL_IDS) {
      if (!mentions(toolsPlain, id)) issues.push(`V5-content: tool id ${id} is missing from docs/tools.md`)
    }
  }
  const owaspPage = input.pages.get("owasp-top10-2025")
  if (owaspPage === undefined) {
    issues.push("V5-content: docs/owasp-top10-2025.md is missing")
  } else {
    // One row per entry: the id and its name must share a line, so A05 is not satisfied by
    // LLM01's "Prompt Injection".
    const owaspLines = owaspPage.split(/\r?\n/).map((line) => plainText(line))
    for (const [id, name] of input.owasp) {
      const lowerId = id.toLowerCase()
      const lowerName = name.toLowerCase()
      if (!owaspLines.some((line) => mentions(line, lowerId))) {
        issues.push(`V5-content: OWASP id ${id} is missing from docs/owasp-top10-2025.md`)
      }
      if (!owaspLines.some((line) => mentions(line, lowerId) && mentions(line, lowerName))) {
        issues.push(`V5-content: OWASP name ${name} is missing from docs/owasp-top10-2025.md`)
      }
    }
  }
  return issues
}
