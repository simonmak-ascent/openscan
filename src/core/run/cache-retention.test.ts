import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { CacheStore } from "../cache.ts"
import { pruneRootCache, runScan } from "./run-scan.ts"
import { cleanup, fixture, manifest, options, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("cache retention", () => {
  it("drops cache entries older than the oldest kept run", async () => {
    const root = tempDir()
    const value = manifest("cache-demo", {
      command: {
        argv: ["node", "-e", `process.stdout.write('{"version":"2.1.0","runs":[]}')`, "{target}"],
        parser: "sarif",
      },
    })
    const plugin = fixture(root, value)
    const cache = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 10, maxBytes: 1024 * 1024 })
    const first = await runScan({ ...options(root, [plugin]), cache, keepRuns: 0 })
    expect(first.plugins[0]?.outcome).toBe("ok")
    expect(cache.size).toBe(1)
    const second = await runScan({ ...options(root, [plugin]), cache, keepRuns: 0 })
    expect(second.plugins[0]?.outcome).toBe("ok")
    // The second run hits (nothing stored) and pruning then drops the entry from the run before it.
    expect(cache.size).toBe(0)
  })

  it("prunes a leftover root cache even when this run does not use the cache", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("noop", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"version":"2.1.0","runs":[]}')`, "{target}"],
          parser: "sarif",
        },
      }),
    )
    const cacheDir = path.join(root, ".openscan", "cache")
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, "old.json"), JSON.stringify({ key: "old", stdout: "x", bytes: 1, at: 1 }))
    await runScan(options(root, [plugin]))
    expect(fs.existsSync(path.join(cacheDir, "old.json"))).toBe(false)
  })

  it("ignores a run record whose start time is in the future", () => {
    const root = tempDir()
    const runsDir = path.join(root, ".openscan", "runs")
    // Sorted first, but its timestamp is impossible: it must not pin the cutoff.
    fs.mkdirSync(path.join(runsDir, "19700101T000000Z-aaaaaa"), { recursive: true })
    fs.writeFileSync(
      path.join(runsDir, "19700101T000000Z-aaaaaa", "run.json"),
      JSON.stringify({ startedAt: "9999-01-01T00:00:00.000Z" }),
    )
    fs.mkdirSync(path.join(runsDir, "20260102T000000Z-bbbbbb"), { recursive: true })
    fs.writeFileSync(
      path.join(runsDir, "20260102T000000Z-bbbbbb", "run.json"),
      JSON.stringify({ startedAt: "2026-01-02T00:00:00.000Z" }),
    )
    const cacheDir = path.join(root, ".openscan", "cache")
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(
      path.join(cacheDir, "old.json"),
      JSON.stringify({ key: "old", stdout: "x", bytes: 1, at: Date.parse("2026-01-01T00:00:00.000Z") }),
    )
    fs.writeFileSync(
      path.join(cacheDir, "new.json"),
      JSON.stringify({ key: "new", stdout: "y", bytes: 1, at: Date.parse("2026-01-03T00:00:00.000Z") }),
    )
    expect(pruneRootCache(root)).toBe(1)
    expect(fs.existsSync(path.join(cacheDir, "old.json"))).toBe(false)
    expect(fs.existsSync(path.join(cacheDir, "new.json"))).toBe(true)
  })

  it("never uses or prunes a cache through a symlinked .openscan", async () => {
    const outside = tempDir()
    const cacheDir = path.join(outside, "cache")
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(
      path.join(cacheDir, "sentinel.json"),
      JSON.stringify({ key: "sentinel", stdout: "x", bytes: 1, at: 1 }),
    )
    const root = tempDir()
    fs.symlinkSync(outside, path.join(root, ".openscan"))
    const plugin = fixture(
      root,
      manifest("noop", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"version":"2.1.0","runs":[]}')`, "{target}"],
          parser: "sarif",
        },
      }),
    )
    const targetDir = path.join(root, "src")
    fs.mkdirSync(targetDir)
    const opts = options(root, [plugin])
    // The target is a subdirectory, so preflight never sees the planted .openscan link.
    await expect(
      runScan({
        ...opts,
        target: { id: "fixture", kind: "path", path: targetDir },
        settings: { ...opts.settings, cache: true },
      }),
    ).rejects.toThrow(/not a real directory/)
    // The symlinked store is refused: nothing outside is loaded, written, pruned or created.
    expect(fs.readdirSync(cacheDir)).toEqual(["sentinel.json"])
    expect(fs.existsSync(path.join(outside, "runs"))).toBe(false)
    expect(pruneRootCache(root)).toBe(0)
    expect(fs.existsSync(path.join(cacheDir, "sentinel.json"))).toBe(true)
  })

  it("prunes the root cache past an incomplete run directory", () => {
    const root = tempDir()
    const runsDir = path.join(root, ".openscan", "runs")
    // A crashed run: the directory exists, run.json does not.
    fs.mkdirSync(path.join(runsDir, "20260101T000000Z-aaaaaa"), { recursive: true })
    fs.mkdirSync(path.join(runsDir, "20260102T000000Z-bbbbbb"), { recursive: true })
    fs.writeFileSync(
      path.join(runsDir, "20260102T000000Z-bbbbbb", "run.json"),
      JSON.stringify({ startedAt: "2026-01-02T00:00:00.000Z" }),
    )
    const cacheDir = path.join(root, ".openscan", "cache")
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, "old.json"), JSON.stringify({ key: "old", stdout: "x", bytes: 1, at: 1 }))
    fs.writeFileSync(
      path.join(cacheDir, "new.json"),
      JSON.stringify({ key: "new", stdout: "y", bytes: 1, at: Date.parse("2026-01-03T00:00:00.000Z") }),
    )
    expect(pruneRootCache(root)).toBe(1)
    expect(fs.existsSync(path.join(cacheDir, "old.json"))).toBe(false)
    expect(fs.existsSync(path.join(cacheDir, "new.json"))).toBe(true)
  })
})
