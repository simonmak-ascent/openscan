import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { firstSeen, targetMatches } from "./history.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function store(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-history-"))
  scratch.push(root)
  return root
}

function run(
  root: string,
  id: string,
  startedAt: string,
  findings: { id: string }[],
  target: { id: string; kind: string; path?: string } = { id: "demo", kind: "path", path: "/repo" },
): void {
  const dir = path.join(root, ".openscan", "runs", id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, "run.json"),
    JSON.stringify({
      runId: id,
      startedAt,
      finishedAt: startedAt,
      openscanVersion: "1",
      target,
      plugins: [],
      tools: [],
      reportFormats: [],
    }),
  )
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(findings))
}

describe("firstSeen", () => {
  it("dates a fingerprint to the oldest matching run that contains it", () => {
    const root = store()
    run(root, "20260101T000000Z-aaaaaa", "2026-01-01T00:00:00.000Z", [{ id: "old" }])
    run(root, "20260201T000000Z-bbbbbb", "2026-02-01T00:00:00.000Z", [{ id: "old" }, { id: "new" }])
    run(root, "20260301T000000Z-cccccc", "2026-03-01T00:00:00.000Z", [{ id: "new" }], {
      id: "other",
      kind: "path",
      path: "/repo",
    })
    const seen = firstSeen(root, { id: "demo", kind: "path", path: "/repo" })
    expect(seen.get("old")).toBe("2026-01-01T00:00:00.000Z")
    expect(seen.get("new")).toBe("2026-02-01T00:00:00.000Z")
  })

  it("orders by the recorded start time, not the run id", () => {
    const root = store()
    // Created in an order, an id order and a timestamp order that all disagree.
    run(root, "20260101T000000Z-zzzzzz", "2026-01-01T00:00:03.000Z", [{ id: "x" }])
    run(root, "20260101T000000Z-mmmmmm", "2026-01-01T00:00:01.000Z", [{ id: "x" }])
    run(root, "20260101T000000Z-aaaaaa", "2026-01-01T00:00:02.000Z", [{ id: "x" }])
    expect(firstSeen(root, { id: "demo", kind: "path", path: "/repo" }).get("x")).toBe("2026-01-01T00:00:01.000Z")
  })

  it("is empty without a run store", () => {
    expect(firstSeen(store(), { id: "demo", kind: "path" }).size).toBe(0)
  })
})

describe("targetMatches", () => {
  it("requires the full locator", () => {
    expect(targetMatches({ id: "a", kind: "path", path: "/x" }, { id: "a", kind: "path", path: "/x" })).toBe(true)
    expect(targetMatches({ id: "a", kind: "path", path: "/x" }, { id: "a", kind: "path", path: "/y" })).toBe(false)
    expect(targetMatches(undefined, { id: "a", kind: "path" })).toBe(false)
  })
})
