/**
 * Scan presets. A preset replaces the configured `plugins.enable` list while `plugins.disable`
 * and `plugins.override` are still honoured. DAST tools (nuclei, zap-baseline) stay opt-in and
 * still require `--allow-active`.
 */
export const OWASP_L1_PLUGINS = [
  "semgrep",
  "gitleaks",
  "trivy",
  "osv-scanner",
  "pnpm-audit",
  "bandit",
  "njsscan",
] as const

export const OWASP_L2_PLUGINS = [
  ...OWASP_L1_PLUGINS,
  "gosec",
  "trufflehog",
  "grype",
  "checkov",
  "hadolint",
] as const

export const PRESETS: Record<string, readonly string[]> = {
  "owasp-l1": OWASP_L1_PLUGINS,
  "owasp-l2": OWASP_L2_PLUGINS,
}
