import { describe, expect, it } from "vitest"

import { main } from "../cli.ts"
import { OPENSCAN_VERSION } from "../core/version.ts"
import { captureConsole } from "./test-helpers.ts"

async function capture(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  return captureConsole(() => main(argv))
}

describe("the version flag", () => {
  it("prints only the version for --version and -V and exits 0", async () => {
    for (const flag of ["--version", "-V"]) {
      const got = await capture([flag])
      expect(got.code, flag).toBe(0)
      expect(got.out, flag).toBe(OPENSCAN_VERSION)
      expect(got.err, flag).toBe("")
    }
    expect(OPENSCAN_VERSION).toBe("1.2.0")
  })

  it("does not treat a version flag alongside a command as the version request", async () => {
    const got = await capture(["frobnicate", "--version"])
    expect(got.code).toBe(1)
    expect(got.err).toContain("unknown command")
  })
})
