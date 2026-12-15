import { describe, expect, it } from "vitest"
import config from "../vitest.config.ts"

describe("vitest config", () => {
  it("excludes the lab target and generated directories from the root run", () => {
    const exclude = config.test?.exclude ?? []
    expect(exclude).toContain("**/node_modules/**")
    expect(exclude).toContain("**/targets/**")
    expect(exclude).toContain("**/.openscan/**")
  })
})
