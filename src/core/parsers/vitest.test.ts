import { describe, expect, it } from "vitest"

import { parseVitestJson } from "./vitest.ts"

const fixture = JSON.stringify({
  numTotalTests: 2,
  testResults: [
    {
      name: "/repo/targets/owasp-lab/src/server.test.ts",
      assertionResults: [
        { title: "A01: alice reads bob's account", status: "passed", failureMessages: [] },
        { title: "A02: the debug endpoint leaks", status: "failed", failureMessages: ["boom"] },
      ],
    },
  ],
})

describe("parseVitestJson", () => {
  it("flattens every assertion with its file and failure messages", () => {
    expect(parseVitestJson(fixture)).toEqual([
      {
        title: "A01: alice reads bob's account",
        status: "passed",
        file: "/repo/targets/owasp-lab/src/server.test.ts",
        failureMessages: [],
      },
      {
        title: "A02: the debug endpoint leaks",
        status: "failed",
        file: "/repo/targets/owasp-lab/src/server.test.ts",
        failureMessages: ["boom"],
      },
    ])
  })

  it("rejects non-JSON and a document without testResults", () => {
    expect(() => parseVitestJson("not json")).toThrow(/not JSON/)
    expect(() => parseVitestJson("{}")).toThrow(/testResults/)
  })
})
