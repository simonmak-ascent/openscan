/**
 * The incremental scan cache: an exact key and a bounded, evictable store.
 *
 * A cache entry is only valid for the exact inputs that produced it, so the key names every one and
 * a missing part is an error rather than a partial key. A corrupt entry is ignored and removed.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "./evidence.ts"

export interface CacheKeyParts {
  manifestSha256: string
  toolVersion: string
  argv: string[]
  targetHash: string
  scopeFlags: string
  settingsDigest: string
  openscanVersion: string
}

export const CACHE_KEY_PARTS = [
  "manifestSha256",
  "toolVersion",
  "argv",
  "targetHash",
  "scopeFlags",
  "settingsDigest",
  "openscanVersion",
] as const

/** A digest of the run settings that change what a plugin can observe. */
export function settingsDigest(settings: {
  maxStdoutBytes: number
  commandTimeoutMs: number
  commandTimeoutMsExplicit?: boolean
}): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([settings.maxStdoutBytes, settings.commandTimeoutMs, settings.commandTimeoutMsExplicit === true]))
    .digest("hex")
}

/** Stable hash of the seven parts; any missing part throws instead of producing a partial key. */
export function cacheKey(parts: Partial<CacheKeyParts>): string {
  const rows: [string, unknown][] = []
  for (const name of CACHE_KEY_PARTS) {
    const value = parts[name]
    if (value === undefined) throw new Error(`cache key is missing ${name}`)
    rows.push([name, value])
  }
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex")
}

export interface CacheEntry {
  key: string
  /** Plugin stdout, capped exactly as the run capped it. */
  stdout: string
  /** Whether the run capped the output; a hit must reproduce the same evidence. */
  truncated?: boolean
  /** The command's exit code; a hit must report what the miss reported. */
  code?: number | null
  bytes: number
  at: number
}

export interface CacheLimits {
  maxEntries: number
  maxBytes: number
}

export const CACHE_LIMITS: CacheLimits = { maxEntries: 10_000, maxBytes: 512 * 1024 * 1024 }

/**
 * LRU by entries and bytes under a private directory.
 *
 * `load` never throws on a corrupt file: it drops the entry instead. `set` evicts the least
 * recently used entries until both limits hold, then writes 0600 through `writePrivate`.
 */
export class CacheStore {
  readonly dir: string
  readonly limits: CacheLimits
  private readonly entries = new Map<string, CacheEntry>()
  private bytes = 0

  constructor(dir: string, limits: CacheLimits = CACHE_LIMITS) {
    this.dir = dir
    this.limits = limits
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!fs.lstatSync(dir).isDirectory()) throw new Error(`refusing cache ${dir}: not a real directory`)
    const loaded: CacheEntry[] = []
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".json")) continue
      const file = path.join(dir, name)
      try {
        if (!fs.lstatSync(file).isFile()) continue
      } catch {
        // A name that does not round-trip (or a race) is skipped, never fatal.
        continue
      }
      try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8")) as CacheEntry
        if (typeof entry.key !== "string" || typeof entry.stdout !== "string" || entry.key !== name.slice(0, -5)) {
          throw new Error("shape")
        }
        entry.bytes = Buffer.byteLength(entry.stdout)
        loaded.push(entry)
      } catch {
        fs.rmSync(file, { force: true })
      }
    }
    // Oldest first, so the map order is the LRU order the limits are enforced against.
    loaded.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    for (const entry of loaded) {
      this.entries.set(entry.key, entry)
      this.bytes += entry.bytes
    }
    this.enforce()
  }

  get size(): number {
    return this.entries.size
  }

  get bytesUsed(): number {
    return this.bytes
  }

  get(key: string): CacheEntry | undefined {
    const entry = this.entries.get(key)
    if (entry === undefined) return undefined
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry
  }

  set(key: string, stdout: string, truncated = false, code: number | null = 0): CacheEntry {
    const entry: CacheEntry = { key, stdout, truncated, code, bytes: Buffer.byteLength(stdout), at: Date.now() }
    // An entry that cannot fit on its own is returned but never stored: writing it would leave
    // the file and the in-memory limits disagreeing.
    if (this.limits.maxEntries < 1 || entry.bytes > this.limits.maxBytes) return entry
    const previous = this.entries.get(key)
    if (previous !== undefined) this.bytes -= previous.bytes
    this.entries.delete(key)
    this.entries.set(key, entry)
    this.bytes += entry.bytes
    this.enforce(key)
    const file = path.join(this.dir, `${key}.json`)
    fs.rmSync(file, { force: true })
    writePrivate(file, `${JSON.stringify(entry)}\n`)
    return entry
  }

  /** Drop entries last used before `before`; returns how many were removed. */
  prune(before: number): number {
    let removed = 0
    for (const [key, entry] of [...this.entries]) {
      if (entry.at >= before) continue
      this.entries.delete(key)
      this.bytes -= entry.bytes
      fs.rmSync(path.join(this.dir, `${key}.json`), { force: true })
      removed += 1
    }
    return removed
  }

  /** Evict least-recently-used entries; `keep` (the entry just inserted) is never evicted. */
  private enforce(keep?: string): void {
    while (this.entries.size > this.limits.maxEntries || this.bytes > this.limits.maxBytes) {
      const oldest = this.entries.keys().next().value as string
      if (oldest === keep) break
      const evicted = this.entries.get(oldest)!
      this.entries.delete(oldest)
      this.bytes -= evicted.bytes
      fs.rmSync(path.join(this.dir, `${oldest}.json`), { force: true })
    }
  }
}

/** Prune a cache directory to a cutoff without loading the whole store into memory. */
export function pruneCacheDir(dir: string, before: number): number {
  // Never follow a link: a symlinked cache directory would delete outside the run store.
  if (!fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory()) return 0
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return 0
  }
  let removed = 0
  for (const name of names) {
    if (!name.endsWith(".json")) continue
    const file = path.join(dir, name)
    try {
      if (!fs.lstatSync(file).isFile()) continue
    } catch {
      // A name that does not round-trip (or a race) is skipped, never fatal.
      continue
    }
    try {
      const entry = JSON.parse(fs.readFileSync(file, "utf8")) as { at?: number }
      if (typeof entry.at !== "number" || entry.at < before) {
        fs.rmSync(file, { force: true })
        removed += 1
      }
    } catch {
      // A malformed entry is dropped, as the constructor does; a hostile one cannot abort this.
      try {
        fs.rmSync(file, { force: true })
      } catch {
        continue
      }
    }
  }
  return removed
}

/** Content hash of a path target: relative path, size and file hash, in sorted order. */
export function hashTargetPath(root: string, maxEntries = 50_000): string {
  const rows: string[] = []
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      // Only the run store is excluded: tools do inspect .git and node_modules, so a change
      // there must invalidate the cache (a stale hit is a false negative).
      if (entry.name === ".openscan") continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (entry.isSymbolicLink()) {
        // A link is hashed by what it points at, never followed (no escape, no loop).
        rows.push(`${path.relative(root, full).split(path.sep).join("/")}\x00link\x00${fs.readlinkSync(full)}`)
        continue
      }
      if (!entry.isFile()) continue
      const stat = fs.statSync(full)
      const digest = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex")
      rows.push(`${path.relative(root, full).split(path.sep).join("/")}\x00${stat.size}\x00${digest}`)
      if (rows.length > maxEntries) throw new Error(`target too large to hash: ${maxEntries} entries`)
    }
  }
  walk(root)
  return crypto.createHash("sha256").update(rows.join("\n")).digest("hex")
}
