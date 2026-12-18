import { describe, expect, it } from "vitest"

import * as runner from "./runner.ts"
import { OPENSCAN_VERSION } from "./version.ts"

describe("runner entry", () => {
  it("re-exports the public surface of the split modules", () => {
    for (const name of [
      "runScan",
      "previousFingerprints",
      "execCaptured",
      "childEnv",
      "preflightPathTarget",
      "withTargetSeparator",
      "ENV_ALLOWLIST",
      "PROXY_ENV",
      "ANON_ENV",
      "OPENSCAN_VERSION",
    ]) {
      expect(runner, name).toHaveProperty(name)
    }
    expect(OPENSCAN_VERSION).toBe("1.1.0")
  })
})
