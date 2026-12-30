/**
 * Cache eligibility and key construction for command adapters.
 *
 * A cache entry is valid only for the exact inputs that produced it, so the scope flags include a
 * digest of the authorization record (not merely whether one existed) and two different records
 * never share a key. Adapters whose raw stdout carries secrets or source excerpts are excluded.
 */
import crypto from "node:crypto"

import { cacheKey, settingsDigest, type CacheKeyParts } from "../cache.ts"
import type { AuthorizationRecord } from "../scope.ts"

export interface CacheEligibility {
  hasCache: boolean
  hasTargetHash: boolean
  exclusive: boolean
  /** Number of extra argv entries carrying secret references. */
  extraRefArgs: number
  capabilities: readonly string[]
  cacheExcluded?: boolean
}

/** Deterministic, secret-free, non-DAST adapters only; `cacheExcluded` opts an adapter out. */
export function cacheEligible(input: CacheEligibility): boolean {
  return (
    input.hasCache &&
    input.hasTargetHash &&
    !input.exclusive &&
    input.extraRefArgs === 0 &&
    !input.capabilities.includes("dast") &&
    !input.capabilities.includes("secrets") &&
    input.cacheExcluded !== true
  )
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, canonical(record[key])]),
    )
  }
  return value
}

/** SHA-256 over the canonical authorization record, or `none` when no record was supplied. */
export function authorizationDigest(record: AuthorizationRecord | undefined): string {
  if (record === undefined) return "none"
  return crypto.createHash("sha256").update(JSON.stringify(canonical(record))).digest("hex")
}

/** The scope flags part of the cache key: the active flag plus the authorization identity. */
export function scopeFlagsString(allowActive: boolean, authorization: AuthorizationRecord | undefined): string {
  return `active:${allowActive},authorization:${authorizationDigest(authorization)}`
}

export interface CommandCacheKeyInput {
  manifestSha256: string
  toolVersion: string
  argv: string[]
  targetHash: string
  allowActive?: boolean
  authorization?: AuthorizationRecord
  settings: Parameters<typeof settingsDigest>[0]
  openscanVersion: string
}

export interface CommandCacheKeyForInput {
  manifest: {
    version: string
    exclusive?: boolean
    capabilities: readonly string[]
    cacheExcluded?: boolean
  }
  manifestSha256: string
  toolVersion: string | undefined
  argv: string[]
  extraRefArgs: number
  hasCache: boolean
  targetHash: string | undefined
  allowActive?: boolean
  authorization?: AuthorizationRecord
  settings: Parameters<typeof settingsDigest>[0]
  openscanVersion: string
}

/** The cache key for one command adapter run, or undefined when the adapter is not cacheable. */
export function commandCacheKeyFor(input: CommandCacheKeyForInput): string | undefined {
  const eligible = cacheEligible({
    hasCache: input.hasCache,
    hasTargetHash: input.targetHash !== undefined,
    exclusive: input.manifest.exclusive === true,
    extraRefArgs: input.extraRefArgs,
    capabilities: input.manifest.capabilities,
    ...(input.manifest.cacheExcluded === undefined
      ? {}
      : { cacheExcluded: input.manifest.cacheExcluded }),
  })
  if (!eligible || input.targetHash === undefined) return undefined
  return commandCacheKey({
    manifestSha256: input.manifestSha256,
    toolVersion: input.toolVersion ?? input.manifest.version,
    argv: input.argv,
    targetHash: input.targetHash,
    ...(input.allowActive === true ? { allowActive: true } : {}),
    ...(input.authorization === undefined ? {} : { authorization: input.authorization }),
    settings: input.settings,
    openscanVersion: input.openscanVersion,
  })
}

/** The seven-part cache key for one command adapter invocation. */
export function commandCacheKey(input: CommandCacheKeyInput): string {
  const parts: CacheKeyParts = {
    manifestSha256: input.manifestSha256,
    toolVersion: input.toolVersion,
    argv: input.argv,
    targetHash: input.targetHash,
    scopeFlags: scopeFlagsString(input.allowActive === true, input.authorization),
    settingsDigest: settingsDigest(input.settings),
    openscanVersion: input.openscanVersion,
  }
  return cacheKey(parts)
}
