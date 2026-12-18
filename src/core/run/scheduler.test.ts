import { describe, expect, it } from "vitest"

import type { RegisteredPlugin } from "../registry.ts"
import { schedulePlugins } from "./scheduler.ts"

function plugin(id: string, exclusive = false): RegisteredPlugin {
  return {
    manifest: {
      schemaVersion: 1,
      id,
      name: id,
      version: "0.0.0",
      description: "fixture",
      kind: "command",
      capabilities: ["sast"],
      targets: ["path"],
      command: { argv: ["true"], parser: "sarif" },
      ...(exclusive ? { exclusive: true } : {}),
    },
    dir: `/plugins/${id}`,
    state: "available",
    missingBinaries: [],
  }
}

const tick = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe("schedulePlugins", () => {
  it("keeps input order and runs an exclusive plugin alone", async () => {
    let active = 0
    let exclusivePeak = 0
    const order: string[] = []
    const ids = ["a", "x", "b", "c"]
    const result = await schedulePlugins(ids.map((id) => plugin(id, id === "x")), 2, async (entry) => {
      order.push(entry.manifest.id)
      active += 1
      if (entry.manifest.id === "x") exclusivePeak = Math.max(exclusivePeak, active)
      await tick()
      active -= 1
      return entry.manifest.id
    })
    expect(result).toEqual(ids)
    expect(order).toEqual(ids)
    expect(exclusivePeak).toBe(1)
  })

  it("fills a batch to the concurrency and never exceeds it", async () => {
    let active = 0
    let peak = 0
    await schedulePlugins(["a", "b", "c", "d"].map((id) => plugin(id)), 3, async () => {
      active += 1
      peak = Math.max(peak, active)
      await tick()
      active -= 1
    })
    expect(peak).toBe(3)
  })
})
