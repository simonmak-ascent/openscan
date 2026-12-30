import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { PluginManifestSchema } from "../schema.ts"
import {
  authorizationDigest,
  cacheEligible,
  commandCacheKeyFor,
  scopeFlagsString,
} from "./command-cache.ts"

const settings = { maxStdoutBytes: 1024, commandTimeoutMs: 5000 }

describe("cacheEligibility", () => {
  it("excludes opted-out, DAST and secret adapters and allows a plain one", () => {
    const base = {
      hasCache: true,
      hasTargetHash: true,
      exclusive: false,
      extraRefArgs: 0,
      capabilities: ["sast"],
    }
    expect(cacheEligible(base)).toBe(true)
    expect(cacheEligible({ ...base, cacheExcluded: true })).toBe(false)
    expect(cacheEligible({ ...base, capabilities: ["dast"] })).toBe(false)
    expect(cacheEligible({ ...base, capabilities: ["secrets"] })).toBe(false)
    expect(cacheEligible({ ...base, exclusive: true })).toBe(false)
    expect(cacheEligible({ ...base, extraRefArgs: 1 })).toBe(false)
    expect(cacheEligible({ ...base, hasCache: false })).toBe(false)
    expect(cacheEligible({ ...base, hasTargetHash: false })).toBe(false)
  })

  it("marks the seven source-echoing SAST manifests cacheExcluded", () => {
    const pluginsDir = path.resolve(import.meta.dirname, "..", "..", "..", "plugins")
    for (const id of ["bandit", "semgrep", "opengrep", "njsscan", "gosec", "devskim", "psalm"]) {
      const manifest = PluginManifestSchema.parse(
        JSON.parse(fs.readFileSync(path.join(pluginsDir, id, "plugin.json"), "utf8")),
      )
      expect(manifest.cacheExcluded, id).toBe(true)
      const key = commandCacheKeyFor({
        manifest,
        manifestSha256: "a".repeat(64),
        toolVersion: manifest.version,
        argv: ["node", "-e", "0"],
        extraRefArgs: 0,
        hasCache: true,
        targetHash: "b".repeat(64),
        settings,
        openscanVersion: "1.2.0",
      })
      expect(key, id).toBeUndefined()
    }
  })
})

describe("authorization digest in the cache key", () => {
  it("treats three authorization states as three different scope flags", () => {
    const recordA = {
      schemaVersion: 1 as const,
      owner: "o",
      engagement: "e",
      expiresAt: "2030-01-01T00:00:00.000Z",
      hosts: [{ host: "a.test" }],
    }
    const recordB = { ...recordA, hosts: [{ host: "b.test" }] }
    expect(authorizationDigest(undefined)).toBe("none")
    expect(authorizationDigest(recordA)).not.toBe(authorizationDigest(recordB))
    expect(authorizationDigest({ ...recordA })).toBe(authorizationDigest(recordA))
    expect(scopeFlagsString(false, undefined)).not.toBe(scopeFlagsString(false, recordA))
    const keyFor = (authorization: typeof recordA | undefined): string | undefined =>
      commandCacheKeyFor({
        manifest: { version: "1.0.0", capabilities: ["sast"] },
        manifestSha256: "a".repeat(64),
        toolVersion: "1.0.0",
        argv: ["node", "-e", "0"],
        extraRefArgs: 0,
        hasCache: true,
        targetHash: "b".repeat(64),
        ...(authorization === undefined ? {} : { authorization }),
        settings,
        openscanVersion: "1.2.0",
      })
    const keys = [keyFor(undefined), keyFor(recordA), keyFor(recordB)]
    expect(new Set(keys).size).toBe(3)
    expect(keyFor(recordA)).toBe(keys[1])
  })
})
