/** Shared CLI test fixtures (no `.test.ts` suffix, so vitest does not run it as a suite). */

/** One high-severity SARIF result from a tool called `demo`. */
export const SARIF_ONE_HIGH = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "demo", rules: [{ id: "r1", shortDescription: { text: "R1" } }] } },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "demo finding" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})
