import { describe, expect, it } from "vitest"

import { METRIC_NAMES, VARIANTS } from "./run.ts"

describe("bench driver surface", () => {
  it("declares the seven metrics and the named variants", () => {
    expect(METRIC_NAMES).toEqual([
      "wallMs",
      "sumPluginMs",
      "longestPluginMs",
      "queueDelayMs",
      "maxConcurrent",
      "peakRssRatio",
      "cacheHitRate",
    ])
    expect(Object.keys(VARIANTS)).toContain("sleep-40")
  })
})
