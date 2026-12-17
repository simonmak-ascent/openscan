import { describe, expect, it } from "vitest"

import { parseKubeconform } from "./kubeconform.ts"

// Shape captured from kubeconform 0.8.0 `-output json -strict -summary` on an invalid Pod.
const invalid = JSON.stringify({
  resources: [
    {
      filename: "badpod.yaml",
      kind: "Pod",
      name: "bad",
      version: "v1",
      status: "statusInvalid",
      msg: "problem validating schema. Check JSON formatting",
      validationErrors: [{ path: "/spec", msg: "additional properties 'replicas' not allowed" }],
    },
  ],
  summary: { valid: 0, invalid: 1, errors: 0, skipped: 0 },
})

describe("parseKubeconform", () => {
  it("returns one finding per invalid resource and none for a clean summary", () => {
    const findings = parseKubeconform(invalid)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "k8s-invalid", severity: "medium", file: "badpod.yaml" })
    expect(findings[0]?.message).toContain("Pod bad")
    expect(parseKubeconform(JSON.stringify({ resources: [], summary: { valid: 1 } }))).toEqual([])
  })

  it("keeps an errored resource at low severity", () => {
    const errored = JSON.parse(invalid) as { resources: { status: string }[] }
    errored.resources[0]!.status = "statusError"
    expect(parseKubeconform(JSON.stringify(errored))[0]?.severity).toBe("low")
  })

  it("rejects non-JSON, non-object and a report without resources[]", () => {
    expect(() => parseKubeconform("nope")).toThrow(/not JSON/)
    expect(() => parseKubeconform("[]")).toThrow(/report object/)
    expect(() => parseKubeconform("{}")).toThrow(/resources/)
    expect(() => parseKubeconform("")).toThrow(/empty/)
  })
})
