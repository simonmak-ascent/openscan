import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { CACHE_KEY_PARTS, CacheStore, cacheKey, hashTargetPath, pruneCacheDir, settingsDigest } from "./cache.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-cache-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const PARTS = {
  manifestSha256: "a".repeat(64),
  toolVersion: "1.0.0",
  argv: ["tool", "--json", "/tmp/x"],
  targetHash: "b".repeat(64),
  scopeFlags: "active:false,remote:false",
  settingsDigest: settingsDigest({ maxStdoutBytes: 1024, commandTimeoutMs: 1000 }),
  openscanVersion: "1.1.0",
}

describe("cache key", () => {
  it("settingsDigest distinguishes an explicit scan.timeoutMs from the default", () => {
    const implicit = settingsDigest({ maxStdoutBytes: 1024, commandTimeoutMs: 1000 })
    expect(settingsDigest({ maxStdoutBytes: 1024, commandTimeoutMs: 1000, commandTimeoutMsExplicit: false })).toBe(implicit)
    expect(
      settingsDigest({ maxStdoutBytes: 1024, commandTimeoutMs: 1000, commandTimeoutMsExplicit: true }),
    ).not.toBe(implicit)
  })

  it("is stable and changes with any part", () => {
    const key = cacheKey(PARTS)
    expect(cacheKey({ ...PARTS })).toBe(key)
    for (const name of CACHE_KEY_PARTS) {
      const changed = { ...PARTS, [name]: name === "argv" ? ["other"] : "different" }
      expect(cacheKey(changed), name).not.toBe(key)
    }
  })

  it("throws on a missing part", () => {
    const { argv: _argv, ...partial } = PARTS
    void _argv
    expect(() => cacheKey(partial)).toThrow(/missing argv/)
  })
})

describe("cache store", () => {
  it("round-trips an entry and evicts by entries", () => {
    const dir = path.join(tempDir(), "cache")
    const store = new CacheStore(dir, { maxEntries: 2, maxBytes: 1024 })
    store.set("k1", "one")
    store.set("k2", "two")
    expect(store.get("k1")?.stdout).toBe("one")
    store.set("k3", "three")
    expect(store.size).toBe(2)
    expect(store.get("k2")).toBeUndefined()
    expect(fs.statSync(path.join(dir, "k3.json")).mode & 0o777).toBe(0o600)
    const reloaded = new CacheStore(dir, { maxEntries: 2, maxBytes: 1024 })
    expect(reloaded.get("k3")?.stdout).toBe("three")
  })

  it("replaces an entry with the same key instead of failing on its existing file", () => {
    const dir = path.join(tempDir(), "cache")
    const store = new CacheStore(dir, { maxEntries: 4, maxBytes: 1024 })
    store.set("same", "one")
    expect(() => store.set("same", "two")).not.toThrow()
    expect(store.get("same")?.stdout).toBe("two")
    expect(new CacheStore(dir, { maxEntries: 4, maxBytes: 1024 }).get("same")?.stdout).toBe("two")
  })

  it("never stores an entry that cannot fit, and writes no orphan file", () => {
    const dir = path.join(tempDir(), "cache")
    const store = new CacheStore(dir, { maxEntries: 4, maxBytes: 5 })
    store.set("big", "123456")
    expect(store.size).toBe(0)
    expect(fs.readdirSync(dir)).toEqual([])
    store.set("ok", "12345")
    expect(store.get("ok")?.stdout).toBe("12345")
  })

  it("restores LRU order and enforces the limits on load", () => {
    const dir = path.join(tempDir(), "cache")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "old.json"), JSON.stringify({ key: "old", stdout: "a", bytes: 1, at: 1 }))
    fs.writeFileSync(path.join(dir, "new.json"), JSON.stringify({ key: "new", stdout: "b", bytes: 1, at: 2 }))
    const store = new CacheStore(dir, { maxEntries: 1, maxBytes: 1024 })
    expect(store.size).toBe(1)
    expect(store.get("new")?.stdout).toBe("b")
    expect(fs.existsSync(path.join(dir, "old.json"))).toBe(false)
  })

  it("prunes entries older than a cutoff", () => {
    const dir = path.join(tempDir(), "cache")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "old.json"), JSON.stringify({ key: "old", stdout: "a", bytes: 1, at: 1 }))
    fs.writeFileSync(path.join(dir, "new.json"), JSON.stringify({ key: "new", stdout: "b", bytes: 1, at: 100 }))
    const store = new CacheStore(dir, { maxEntries: 4, maxBytes: 1024 })
    expect(store.prune(50)).toBe(1)
    expect(store.get("old")).toBeUndefined()
    expect(store.get("new")?.stdout).toBe("b")
    expect(fs.existsSync(path.join(dir, "old.json"))).toBe(false)
  })

  it("refuses to construct a store on a symlinked directory", () => {
    const outside = tempDir()
    const root = tempDir()
    fs.symlinkSync(outside, path.join(root, "cache"))
    expect(() => new CacheStore(path.join(root, "cache"))).toThrow(/not a real directory/)
  })

  it("refuses a symlinked cache directory when pruning", () => {
    const outside = tempDir()
    fs.writeFileSync(path.join(outside, "keep.json"), JSON.stringify({ key: "keep", stdout: "x", bytes: 1, at: 1 }))
    const root = tempDir()
    fs.symlinkSync(outside, path.join(root, "cache"))
    expect(pruneCacheDir(path.join(root, "cache"), 100)).toBe(0)
    expect(fs.existsSync(path.join(outside, "keep.json"))).toBe(true)
  })

  it("does not throw on an unreadable cache directory", () => {
    const dir = path.join(tempDir(), "cache")
    fs.mkdirSync(dir)
    fs.chmodSync(dir, 0o000)
    expect(pruneCacheDir(dir, 100)).toBe(0)
    fs.chmodSync(dir, 0o700)
  })

  it("keeps the command exit code with the entry", () => {
    const store = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 2, maxBytes: 1024 })
    store.set("k", "out", false, 183)
    expect(store.get("k")?.code).toBe(183)
  })

  it("keeps truncation with the entry", () => {
    const store = new CacheStore(path.join(tempDir(), "cache"), { maxEntries: 2, maxBytes: 1024 })
    store.set("k", "capped", true)
    expect(store.get("k")?.truncated).toBe(true)
  })

  it("evicts by bytes and drops a corrupt entry", () => {
    const dir = path.join(tempDir(), "cache")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "bad.json"), "not json")
    const store = new CacheStore(dir, { maxEntries: 10, maxBytes: 10 })
    expect(store.size).toBe(0)
    expect(fs.existsSync(path.join(dir, "bad.json"))).toBe(false)
    store.set("big", "123456")
    store.set("small", "1")
    expect(store.bytesUsed).toBe(7)
    store.set("medium", "12345678")
    expect(store.get("big")).toBeUndefined()
    expect(store.get("small")?.stdout).toBe("1")
    expect(store.get("medium")?.stdout).toBe("12345678")
  })
})

describe("hashTargetPath", () => {
  it("is stable and changes with file content", () => {
    const root = tempDir()
    fs.writeFileSync(path.join(root, "a.txt"), "one")
    fs.mkdirSync(path.join(root, "nested"))
    fs.writeFileSync(path.join(root, "nested", "b.txt"), "two")
    const first = hashTargetPath(root)
    expect(hashTargetPath(root)).toBe(first)
    fs.writeFileSync(path.join(root, "a.txt"), "changed")
    expect(hashTargetPath(root)).not.toBe(first)
  })

  it("does not hash the run store inside the target", () => {
    const root = tempDir()
    fs.writeFileSync(path.join(root, "a.txt"), "one")
    const first = hashTargetPath(root)
    fs.mkdirSync(path.join(root, ".openscan", "runs"), { recursive: true })
    fs.writeFileSync(path.join(root, ".openscan", "runs", "x.json"), "changes every run")
    expect(hashTargetPath(root)).toBe(first)
  })

  it("hashes .git content, which tools like gitleaks and trivy read", () => {
    const root = tempDir()
    fs.mkdirSync(path.join(root, ".git"))
    fs.writeFileSync(path.join(root, ".git", "HEAD"), "ref: refs/heads/main")
    const first = hashTargetPath(root)
    fs.writeFileSync(path.join(root, ".git", "HEAD"), "ref: refs/heads/other")
    expect(hashTargetPath(root)).not.toBe(first)
  })

  it("hashes a symlink by its target and never follows it", () => {
    const root = tempDir()
    fs.writeFileSync(path.join(root, "a.txt"), "one")
    fs.symlinkSync("a.txt", path.join(root, "link"))
    const first = hashTargetPath(root)
    fs.unlinkSync(path.join(root, "link"))
    fs.symlinkSync("elsewhere.txt", path.join(root, "link"))
    expect(hashTargetPath(root)).not.toBe(first)
  })
})
