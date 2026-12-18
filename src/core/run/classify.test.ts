import { describe, expect, it } from "vitest"

import { ParseDepthError, ParseTimeoutError } from "../parsers/index.ts"
import type { CommandSpec } from "../plugin.ts"
import { classifyCommandExit, limitTag } from "./classify.ts"

const spec = (exitCodes?: CommandSpec["exitCodes"]): CommandSpec => ({
  argv: ["tool"],
  parser: "sarif",
  ...(exitCodes === undefined ? {} : { exitCodes }),
})

describe("classifyCommandExit", () => {
  it("classifies fatal, findings, undeclared and a null code", () => {
    expect(classifyCommandExit(2, spec({ fatal: [2] }))).toBe("fatal")
    expect(classifyCommandExit(0, spec())).toBe("findings")
    expect(classifyCommandExit(1, spec({ findings: [1] }))).toBe("findings")
    expect(classifyCommandExit(3, spec({ findings: [0] }))).toBe("undeclared")
    expect(classifyCommandExit(null, spec())).toBe("undeclared")
  })
})

describe("limitTag", () => {
  it("names the depth cap and the timeout, and nothing for another error", () => {
    expect(limitTag(new ParseDepthError("deep"))).toEqual({ limit: "depth-cap" })
    expect(limitTag(new ParseTimeoutError("slow"))).toEqual({ limit: "timeout" })
    expect(limitTag(new Error("other"))).toEqual({})
  })
})
