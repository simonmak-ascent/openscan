import { describe, expect, it } from "vitest"

import type { ParserId } from "../plugin.ts"
import { ParserIdSchema } from "../schema.ts"
import { parseOutput, parserAvailable } from "./index.ts"

describe("parser dispatch", () => {
  it("gives vitest-json a clear error instead of 'not registered'", () => {
    expect(parserAvailable("vitest-json")).toBe(true)
    expect(() => parseOutput("vitest-json", "{}", { plugin: "x", evidence: [] })).toThrow(
      /code plugin/,
    )
  })

  it("a null document never yields a raw TypeError from any registered parser", () => {
    for (const id of ParserIdSchema.options as ParserId[]) {
      if (!parserAvailable(id)) continue
      try {
        parseOutput(id, "null", { plugin: "x", evidence: [] })
      } catch (error) {
        expect(error, id).not.toBeInstanceOf(TypeError)
      }
    }
  })

  it("null array entries never yield a raw TypeError", () => {
    const cases: [ParserId, string][] = [
      ["bandit-json", '{"results":[null]}'],
      ["kics-json", '{"results":[null]}'],
      ["kubescape-json", '{"results":[null]}'],
      ["semgrep-json", '{"results":[null]}'],
      ["osv-json", '{"results":[null]}'],
      ["grype-json", '{"matches":[null]}'],
      ["trivy-json", '{"Results":[null]}'],
      ["sarif", '{"runs":[null]}'],
      ["njsscan-json", '{"nodejs":{"r":null}}'],
      ["pnpm-audit-json", '{"advisories":{"1":null}}'],
      ["osv-json", '{"results":[{"packages":[{"vulnerabilities":[null]}]}]}'],
      ["kics-json", '{"results":[{"files":[null]}]}'],
      ["kubescape-json", '{"results":[{"controls":[null]}]}'],
      ["pnpm-audit-json", '{"vulnerabilities":null}'],
      ["pnpm-audit-json", '{"vulnerabilities":{"x":null}}'],
      ["pnpm-audit-json", '{"vulnerabilities":{"x":{"via":[null]}}}'],
      ["sarif", '{"runs":[{"tool":{"driver":{"rules":[null]}},"results":[{"ruleId":"x"}]}]}'],
      ["njsscan-json", '{"nodejs":{"r":{"files":[null]}}}'],
      ["osv-json", '{"results":[{"packages":[{"vulnerabilities":[{"id":"x","severity":[null]}]}]}]}'],
      ["kubescape-json", '{"results":[{"controls":[{"status":{"status":"failed"},"rules":[null]}]}]}'],
      ["kubescape-json", '{"results":[{"controls":[{"status":{"status":"failed"},"rules":[{"paths":[null]}]}]}]}'],
      ["osv-json", '{"results":[{"packages":[{"vulnerabilities":[{"id":"x","affected":[null]}]}]}]}'],
      ["trivy-json", '{"Results":[{"Vulnerabilities":[{"VulnerabilityID":"x","CweIDs":null}]}]}'],
    ]
    for (const [id, document] of cases) {
      expect(() => parseOutput(id, document, { plugin: "x", evidence: [] }), id).not.toThrow(TypeError)
    }
  })

  it("rejects an unknown parser id", () => {
    expect(() =>
      parseOutput("nope" as never, "{}", { plugin: "x", evidence: [] }),
    ).toThrow(/not registered/)
  })
})
