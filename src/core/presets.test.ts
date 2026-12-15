import { describe, expect, it } from "vitest"

import { OWASP_L1_PLUGINS, OWASP_L2_PLUGINS, PRESETS } from "./presets.ts"

describe("scan presets", () => {
  it("L1 is the passive/offline path-tool set and L2 is cumulative", () => {
    expect([...OWASP_L1_PLUGINS]).toEqual([
      "semgrep",
      "gitleaks",
      "trivy",
      "osv-scanner",
      "pnpm-audit",
      "bandit",
      "njsscan",
    ])
    expect(OWASP_L2_PLUGINS.length).toBeGreaterThan(OWASP_L1_PLUGINS.length)
    for (const id of OWASP_L1_PLUGINS) expect(OWASP_L2_PLUGINS).toContain(id)
    expect(PRESETS["owasp-l1"]).toBe(OWASP_L1_PLUGINS)
    expect(PRESETS["owasp-l2"]).toBe(OWASP_L2_PLUGINS)
  })

  it("keeps DAST tools opt-in", () => {
    expect(OWASP_L2_PLUGINS).not.toContain("nuclei")
    expect(OWASP_L2_PLUGINS).not.toContain("zap-baseline")
  })
})
