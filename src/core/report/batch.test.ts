import { describe, expect, it } from "vitest"

import { parseTargetList, renderIndex, slug, type BatchReportRow, mapLimit } from "./batch.ts"

describe("parseTargetList", () => {
  it("accepts URLs, bare IPs and hostnames, ignoring blanks and comments", () => {
    const { targets, errors } = parseTargetList(
      ["# targets", "", "https://example.test/x", "10.0.0.5", "www.ascent.partners"].join("\n"),
    )
    expect(errors).toEqual([])
    expect(targets).toHaveLength(3)
    expect(targets[0]).toMatchObject({ line: 3, kind: "url", value: "https://example.test/x" })
    expect(targets[1]).toMatchObject({ kind: "host", value: "10.0.0.5" })
    expect(targets[2]).toMatchObject({ kind: "host", value: "www.ascent.partners" })
  })

  it("reports invalid and duplicate lines with their line numbers", () => {
    const { targets, errors } = parseTargetList(
      ["nope with spaces", "https://example.test", "https://example.test"].join("\n"),
    )
    expect(targets).toHaveLength(1)
    expect(errors.map((error) => error.line)).toEqual([1, 3])
    expect(errors[0]?.error).toMatch(/not an http\(s\) URL/)
    expect(errors[1]?.error).toMatch(/duplicate/)
  })

  it("derives stable filesystem-safe ids", () => {
    expect(slug("https://www.Example.test/a?b=1")).toBe("www.example.test-a-b-1")
    expect(slug("10.0.0.5")).toBe("10.0.0.5")
  })
})

describe("renderIndex", () => {
  const row = (id: string, exitCode: number): BatchReportRow => ({
    target: `https://${id}.test`,
    id,
    runId: `20261216T000000Z-${id}`,
    exitCode,
    total: 2,
    bySeverity: { high: 1, low: 1 },
    report: `${id}.json`,
  })

  it("writes a deterministic JSON index and a markdown table sorted by id", () => {
    const { json, markdown } = renderIndex([row("b", 0), row("a", 1)], "json")
    const parsed = JSON.parse(json) as { targets: number; failed: number; rows: { id: string }[] }
    expect(parsed.targets).toBe(2)
    expect(parsed.failed).toBe(1)
    expect(parsed.rows.map((entry) => entry.id)).toEqual(["a", "b"])
    expect(markdown).toContain("| https://a.test |")
    expect(markdown.indexOf("https://a.test")).toBeLessThan(markdown.indexOf("https://b.test"))
    expect(markdown).toContain("exit 1")
  })
})

describe("mapLimit", () => {
  const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  it("keeps input order and never exceeds the limit", async () => {
    let active = 0
    let peak = 0
    const results = await mapLimit([30, 5, 20, 1], 2, async (ms, index) => {
      active += 1
      peak = Math.max(peak, active)
      await delay(ms)
      active -= 1
      return index
    })
    expect(results).toEqual([0, 1, 2, 3])
    expect(peak).toBe(2)
  })

  it("runs every item even when one rejects, then rethrows the first failure", async () => {
    const ran: number[] = []
    await expect(
      mapLimit([0, 1, 2, 3], 2, async (item) => {
        ran.push(item)
        if (item === 1) throw new Error("boom")
        return item
      }),
    ).rejects.toThrow("boom")
    expect([...ran].sort()).toEqual([0, 1, 2, 3])
  })

  it("is sequential at width 1", async () => {
    const started: number[] = []
    await mapLimit([3, 2, 1], 1, async (item) => {
      started.push(item)
      return item
    })
    expect(started).toEqual([3, 2, 1])
  })
})
