import { describe, expect, it } from "vitest"

import { parseOutput, parserAvailable } from "./index.ts"

describe("parser dispatch", () => {
  it("gives vitest-json a clear error instead of 'not registered'", () => {
    expect(parserAvailable("vitest-json")).toBe(true)
    expect(() => parseOutput("vitest-json", "{}", { plugin: "x", evidence: [] })).toThrow(
      /code plugin/,
    )
  })

  it("rejects an unknown parser id", () => {
    expect(() =>
      parseOutput("nope" as never, "{}", { plugin: "x", evidence: [] }),
    ).toThrow(/not registered/)
  })
})
