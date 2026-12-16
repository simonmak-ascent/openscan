import { describe, expect, it } from "vitest"

import { parseKubescape } from "./kubescape.ts"

const fixture = JSON.stringify({
  results: [
    {
      resourceID: "/v1/pods/default/nginx",
      resourceSource: { relativePath: "deploy/nginx.yaml" },
      controls: [
        { controlID: "C-0016", name: "Allow privilege escalation", status: { status: "failed" }, severity: { scoreFactor: 8 } },
        { controlID: "C-0009", name: "Resource limits", status: { status: "passed" }, severity: { scoreFactor: 4 } },
        { controlID: "C-0030", name: "Network policy", status: { status: "failed" }, rules: [{ name: "r", paths: [{ failedPath: "spec.template.spec.containers[0].securityContext" }] }] },
      ],
    },
  ],
})

describe("parseKubescape", () => {
  it("keeps failed controls with mapped severity, file and failed paths", () => {
    const findings = parseKubescape(fixture)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "C-0016", severity: "high", file: "deploy/nginx.yaml" })
    expect(findings[1]).toMatchObject({ rule: "C-0030", severity: "medium" })
    expect(findings[1]?.message).toContain("spec.template.spec.containers[0].securityContext")
  })

  it("throws on non-JSON and a document without results", () => {
    expect(() => parseKubescape("nope")).toThrow(/not JSON/)
    expect(() => parseKubescape("{}")).toThrow(/results/)
  })
})
