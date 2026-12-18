import { describe, expect, it } from "vitest"

import { parseSarif } from "./sarif.ts"

const SARIF = {
  version: "2.1.0",
  runs: [
    {
      tool: {
        driver: {
          name: "demo",
          rules: [{ id: "r1", shortDescription: { text: "R1" }, properties: { cwe: ["CWE-79"] } }],
        },
      },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "xss" },
          locations: [
            { physicalLocation: { artifactLocation: { uri: "src/a.ts" }, region: { startLine: 4, startColumn: 2 } } },
          ],
          codeFlows: [
            {
              message: { text: "taint" },
              threadFlows: [
                {
                  locations: [
                    {
                      location: {
                        message: { text: "source" },
                        physicalLocation: { artifactLocation: { uri: "src/in.ts" }, region: { startLine: 1 } },
                      },
                    },
                    { location: { physicalLocation: { artifactLocation: { uri: "src/a.ts" }, region: { startLine: 4 } } } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}

describe("parseSarif", () => {
  it("maps a result to a raw finding with its location, severity and CWE", () => {
    const [finding] = parseSarif(JSON.stringify(SARIF))
    expect(finding).toMatchObject({
      rule: "r1",
      severity: "high",
      title: "R1",
      message: "xss",
      file: "src/a.ts",
      line: 4,
      column: 2,
      cwe: ["CWE-79"],
    })
  })

  it("carries the tool's code flow when it reports one", () => {
    const [finding] = parseSarif(JSON.stringify(SARIF))
    expect(finding?.codeFlows).toEqual([
      {
        message: "taint",
        locations: [
          { file: "src/in.ts", line: 1, message: "source" },
          { file: "src/a.ts", line: 4 },
        ],
      },
    ])
  })

  it("omits codeFlows when the result has none", () => {
    const plain = structuredClone(SARIF)
    delete (plain.runs[0]!.results[0] as { codeFlows?: unknown }).codeFlows
    expect(parseSarif(JSON.stringify(plain))[0]?.codeFlows).toBeUndefined()
  })

  it("survives malformed codeFlows and skips empty steps", () => {
    const malformed = structuredClone(SARIF) as unknown as { runs: { results: { codeFlows?: unknown }[] }[] }
    malformed.runs[0]!.results[0]!.codeFlows = [
      null,
      { threadFlows: {} },
      { threadFlows: [{ locations: {} }] },
      { threadFlows: [{ locations: [null, { location: {} }] }] },
    ]
    expect(parseSarif(JSON.stringify(malformed))[0]?.codeFlows).toBeUndefined()
  })

  it("keeps each thread as its own flow with its own message", () => {
    const threaded = structuredClone(SARIF) as unknown as { runs: { results: { codeFlows?: unknown }[] }[] }
    threaded.runs[0]!.results[0]!.codeFlows = [
      {
        message: { text: "outer" },
        threadFlows: [
          {
            message: { text: "thread one" },
            locations: [
              { location: { physicalLocation: { artifactLocation: { uri: "one.ts" }, region: { startLine: 1 } } } },
            ],
          },
          {
            locations: [
              { location: { physicalLocation: { artifactLocation: { uri: "two.ts" }, region: { startLine: 2 } } } },
            ],
          },
        ],
      },
    ]
    expect(parseSarif(JSON.stringify(threaded))[0]?.codeFlows).toEqual([
      { message: "thread one", locations: [{ file: "one.ts", line: 1 }] },
      { message: "outer", locations: [{ file: "two.ts", line: 2 }] },
    ])
  })

  it("keeps a URI with an invalid escape instead of throwing", () => {
    const bad = structuredClone(SARIF) as unknown as {
      runs: { results: { locations: { physicalLocation: { artifactLocation: { uri: string } } }[] }[] }[]
    }
    bad.runs[0]!.results[0]!.locations[0]!.physicalLocation.artifactLocation.uri = "src/%E0%A4%A.ts"
    expect(parseSarif(JSON.stringify(bad))[0]?.file).toBe("src/%E0%A4%A.ts")
  })

  it("rejects non-JSON and a log without runs", () => {
    expect(() => parseSarif("not json")).toThrow("sarif: output is not JSON")
    expect(() => parseSarif("{}")).toThrow("sarif: no runs[] in output")
  })
})
