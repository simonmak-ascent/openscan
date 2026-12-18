import { describe, expect, it } from "vitest"

import { all, has, last, numberFlag, parseArgs } from "./args.ts"

describe("args", () => {
  it("parses positionals, repeated flags and bare flags", () => {
    const parsed = parseArgs(["scan", "--plugin", "a", "--plugin=b", "--json"])
    expect(parsed.command).toEqual(["scan"])
    expect(all(parsed, "plugin")).toEqual(["a", "b"])
    expect(last(parsed, "plugin")).toBe("b")
    expect(has(parsed, "json")).toBe(true)
    expect(has(parsed, "missing")).toBe(false)
  })

  it("reads a positive integer flag and rejects anything else", () => {
    expect(numberFlag(parseArgs(["--port", "3001"]), "port")).toBe(3001)
    expect(numberFlag(parseArgs([]), "port")).toBeUndefined()
    for (const bad of ["0", "-1", "1.5", "abc"]) {
      expect(() => numberFlag(parseArgs(["--port", bad]), "port")).toThrow(/positive integer/)
    }
  })
})
