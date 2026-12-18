import { describe, expect, it } from "vitest"

import type { TraceEvent } from "../core/trace.ts"
import {
  cacheHitRate,
  longestPluginMs,
  maxConcurrent,
  peakRssRatio,
  queueDelayMs,
  spansFromTrace,
  sumPluginMs,
  wallMs,
  type PluginSpan,
} from "./metrics.ts"

const event = (at: string, plugin: string | null, name = "plugin-start"): TraceEvent => ({
  seq: 0,
  at,
  event: name as TraceEvent["event"],
  plugin,
  data: {},
})

describe("metrics", () => {
  it("derives one span per plugin from its first and last event", () => {
    const spans = spansFromTrace([
      event("2026-12-18T00:00:00.000Z", null, "run-start"),
      event("2026-12-18T00:00:01.000Z", "a"),
      event("2026-12-18T00:00:03.000Z", "a", "normalise"),
      event("2026-12-18T00:00:02.000Z", "b"),
      event("2026-12-18T00:00:05.000Z", "b", "normalise"),
    ])
    expect(spans).toEqual([
      { plugin: "a", startMs: Date.parse("2026-12-18T00:00:01.000Z"), endMs: Date.parse("2026-12-18T00:00:03.000Z") },
      { plugin: "b", startMs: Date.parse("2026-12-18T00:00:02.000Z"), endMs: Date.parse("2026-12-18T00:00:05.000Z") },
    ])
  })

  it("computes a hand-worked case", () => {
    const spans: PluginSpan[] = [
      { plugin: "a", startMs: 0, endMs: 100 },
      { plugin: "b", startMs: 50, endMs: 150 },
      { plugin: "c", startMs: 200, endMs: 220 },
    ]
    expect(wallMs(spans)).toBe(220)
    expect(sumPluginMs(spans)).toBe(220)
    expect(longestPluginMs(spans)).toBe(100)
    expect(queueDelayMs(spans)).toBe(250)
    expect(maxConcurrent(spans)).toBe(2)
  })

  it("proves the longest plugin is not the wall time when work is serialised", () => {
    // The naive "critical path = wall" formula expects them equal; sequential work refutes it.
    const sequential: PluginSpan[] = [
      { plugin: "a", startMs: 0, endMs: 100 },
      { plugin: "b", startMs: 100, endMs: 200 },
    ]
    expect(wallMs(sequential)).toBe(200)
    expect(longestPluginMs(sequential)).toBe(100)
    expect(longestPluginMs(sequential)).not.toBe(wallMs(sequential))
  })

  it("scores RSS and cache rates", () => {
    expect(peakRssRatio(100, 40)).toBe(0.4)
    expect(peakRssRatio(0, 0)).toBe(1)
    expect(cacheHitRate(3, 1)).toBe(0.75)
    expect(cacheHitRate(0, 0)).toBe(0)
  })
})
