/**
 * The authorization scope record: what an operator is allowed to test, and the pure matcher.
 *
 * It is an ADDITIONAL BOUND, never a bypass: `--allow-active` / `--allow-remote` stay mandatory,
 * and a record can only narrow a run. There is no signing field because OpenScan has no local
 * trust anchor to verify a signature against; the record carries an evidence reference and the
 * wording is "recorded authorisation", never "verified authorised".
 */
import crypto from "node:crypto"
import fs from "node:fs"
import net from "node:net"
import { z } from "zod"

import type { Target } from "./plugin.ts"
import { HostSchema } from "./schema.ts"
import { isLoopbackHostname, splitHostPort } from "./target.ts"

export class ScopeError extends Error {}

const Iso = z.iso.datetime({ offset: true })
const PortSchema = z.number().int().min(1).max(65535)
const PathPrefixSchema = z
  .string()
  .min(1)
  .startsWith("/", "must start with /")
  .refine((value) => !/%2f/i.test(value), "must not contain an encoded separator")
const MethodSchema = z.string().regex(/^[A-Z]+$/, "must be an uppercase HTTP method")

/** Exact host, IP, CIDR, or a leading `*.` wildcard; bare `*` and mid-label `*` are rejected. */
const HostPatternSchema = z
  .string()
  .min(1)
  .max(263)
  .superRefine((value, ctx) => {
    if (value === "*" || value === "**") {
      ctx.addIssue({ code: "custom", message: "a bare wildcard is not allowed" })
      return
    }
    if (splitHostPort(value).port !== undefined) {
      ctx.addIssue({ code: "custom", message: "must not carry a port" })
      return
    }
    if (value.startsWith("*.")) {
      if (!HostSchema.safeParse(value.slice(2)).success) {
        ctx.addIssue({ code: "custom", message: "the wildcard suffix must be a hostname" })
      }
      return
    }
    if (value.includes("*")) {
      ctx.addIssue({ code: "custom", message: "only a leading *. wildcard is allowed" })
      return
    }
    if (!HostSchema.safeParse(value).success) {
      ctx.addIssue({ code: "custom", message: "must be a hostname, IP or CIDR" })
      return
    }
  })

export const HostEntrySchema = z
  .object({
    host: HostPatternSchema,
    /** Effective set is `{80, 443}` when omitted. */
    ports: z.array(PortSchema).min(1).optional(),
    /** Explicit opt-in for a target that names no port (a host/CIDR range). Never implicit. */
    anyPort: z.boolean().optional(),
    pathPrefixes: z.array(PathPrefixSchema).min(1).optional(),
    methods: z.array(MethodSchema).min(1).optional(),
  })
  .strict()

export const AuthorizationRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    owner: z.string().min(1).max(200),
    engagement: z.string().min(1).max(200),
    contact: z.string().min(1).max(300).optional(),
    note: z.string().max(2000).optional(),
    hosts: z.array(HostEntrySchema).min(1).max(64),
    rate: z.object({ rps: z.number().positive(), burst: z.number().int().positive() }).strict().optional(),
    window: z.object({ from: Iso, to: Iso }).strict().optional(),
    expiresAt: Iso.optional(),
    evidence: z
      .object({ ref: z.string().min(1).max(500), sha256: z.string().regex(/^[a-f0-9]{64}$/).optional() })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((record, ctx) => {
    const hasWindow = record.window !== undefined
    const hasExpiry = record.expiresAt !== undefined
    if (hasWindow === hasExpiry) {
      ctx.addIssue({ code: "custom", path: ["window"], message: "exactly one of window or expiresAt is required" })
    }
    if (
      record.window !== undefined &&
      Date.parse(record.window.from) >= Date.parse(record.window.to)
    ) {
      ctx.addIssue({ code: "custom", path: ["window"], message: "window.from must be before window.to" })
    }
  })

export type AuthorizationRecord = z.infer<typeof AuthorizationRecordSchema>
export type HostEntry = z.infer<typeof HostEntrySchema>

export interface LoadedScope {
  record: AuthorizationRecord
  /** SHA-256 of the exact bytes parsed. */
  sha256: string
  source: string
}

export function loadScope(file: string): LoadedScope {
  let bytes: Buffer
  try {
    bytes = fs.readFileSync(file)
  } catch (error) {
    throw new ScopeError(`${file}: cannot read authorization record (${String(error)})`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString("utf8"))
  } catch {
    throw new ScopeError(`${file}: not valid JSON`)
  }
  const parsed = AuthorizationRecordSchema.safeParse(raw)
  if (!parsed.success) throw new ScopeError(`${file}: ${z.prettifyError(parsed.error)}`)
  return {
    record: parsed.data,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    source: file,
  }
}

export interface ScopeDecision {
  allowed: boolean
  reason?: string
}

function normalisePath(value: string): string {
  const segments: string[] = []
  for (const segment of value.split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") segments.pop()
    else segments.push(segment)
  }
  return `/${segments.join("/")}`
}

function normalisePrefix(prefix: string): string {
  const normalised = normalisePath(prefix)
  return normalised === "/" ? normalised : normalised.replace(/\/$/, "")
}

function pathMatches(prefix: string, target: string): boolean {
  return prefix === "/" || target === prefix || target.startsWith(`${prefix}/`)
}

function normaliseCidr(value: string): string {
  const [address, prefix] = value.split("/")
  const family = net.isIP(address ?? "")
  if (family === 4) return `${(address ?? "").split(".").map(Number).join(".")}/${Number(prefix)}`
  if (family === 6) {
    // The WHATWG URL parser canonicalises IPv6 (lowercase, compressed).
    return `${new URL(`http://[${address}]/`).hostname.slice(1, -1)}/${Number(prefix)}`
  }
  return value.toLowerCase()
}

function inCidr(address: string, cidr: string): boolean {
  const family = net.isIP(address)
  if (family === 0) return false
  const [network, prefix] = cidr.split("/")
  const block = new net.BlockList()
  try {
    block.addSubnet(network!, Number(prefix), family === 4 ? "ipv4" : "ipv6")
  } catch {
    return false
  }
  return block.check(address, family === 4 ? "ipv4" : "ipv6")
}

function hostMatches(pattern: string, host: string): boolean {
  const lower = host.toLowerCase()
  if (pattern.startsWith("*.")) {
    const suffix = pattern.slice(2).toLowerCase()
    return lower !== suffix && lower.endsWith(`.${suffix}`)
  }
  const bare = pattern.replace(/^\[([^\]]+)\]$/, "$1")
  const ip = net.isIP(lower)
  if (ip !== 0 && bare.includes("/")) return inCidr(lower, bare)
  return lower === bare.toLowerCase()
}

function effectivePorts(entry: HostEntry): number[] {
  return entry.ports ?? [80, 443]
}

/**
 * Pure match of one target against a record at a fixed time.
 *
 * Loopback is always exempt. A path target has no network scope. A CIDR-valued host target is a
 * range and only matches an identical CIDR entry. Ports, path prefixes and the window are checked
 * per entry; methods and rate are recorded, never enforced.
 */
export function decide(target: Target, record: AuthorizationRecord, now: Date): ScopeDecision {
  if (target.kind === "path") return { allowed: true, reason: "path target has no network scope" }

  let host: string
  let port: number | undefined
  let targetPath = "/"
  if (target.kind === "url") {
    const url = new URL(target.url!)
    host = url.hostname.replace(/^\[([^\]]+)\]$/, "$1").toLowerCase()
    port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port)
    targetPath = url.pathname
  } else {
    const parts = splitHostPort(target.host!)
    host = parts.host.toLowerCase()
    port = parts.port === undefined ? undefined : Number(parts.port)
  }

  if (isLoopbackHostname(host) || isLoopbackHostname(`[${host}]`)) return { allowed: true, reason: "loopback" }

  // A percent-encoded separator is one raw segment here but may decode to a different path remotely.
  if (target.kind === "url" && /%2f|%5c/i.test(targetPath)) {
    return { allowed: false, reason: "path contains an encoded separator; it cannot be proven inside the prefix" }
  }

  const cidrTarget = target.kind === "host" && host.includes("/")
  if (cidrTarget) {
    const [bare, prefixText] = host.split("/")
    const prefix = Number(prefixText)
    const loopbackCidr =
      (bare!.startsWith("127.") && prefix >= 8) || (bare === "::1" && prefix >= 128)
    if (loopbackCidr) return { allowed: true, reason: "loopback" }
  }
  if (cidrTarget) {
    const normalised = normaliseCidr(host)
    const identical = record.hosts.some((entry) => normaliseCidr(entry.host) === normalised)
    if (!identical) {
      return { allowed: false, reason: "CIDR containment is not evaluated; list the exact block" }
    }
    host = normalised.split("/")[0]!
  }

  const end = new Date(record.window?.to ?? record.expiresAt!)
  if (record.window !== undefined && now < new Date(record.window.from)) {
    return { allowed: false, reason: `record is not valid before ${record.window.from}` }
  }
  if (now > end) return { allowed: false, reason: `record expired at ${end.toISOString()}` }

  const pathNormalised = normalisePath(targetPath)
  const reasons: string[] = []
  for (const [index, entry] of record.hosts.entries()) {
    const label = `entry ${index + 1} (${entry.host})`
    if (!hostMatches(entry.host, host)) {
      reasons.push(`${label}: host not authorised`)
      continue
    }
    if (port === undefined) {
      // A host target names no port; the tool may probe any, so the bound needs explicit consent.
      if (entry.anyPort !== true) {
        reasons.push(
          `${label}: port cannot be proven for a ${cidrTarget ? "CIDR" : "host"} target; address host:<name>:<port> or set anyPort`,
        )
        continue
      }
    } else if (!effectivePorts(entry).includes(port)) {
      reasons.push(`${label}: port ${port} not permitted`)
      continue
    }
    const prefixes = entry.pathPrefixes ?? ["/"]
    if (target.kind === "host" && prefixes.some((prefix) => normalisePrefix(prefix) !== "/")) {
      reasons.push(`${label}: path cannot be proven for a host target`)
      continue
    }
    if (!prefixes.some((prefix) => pathMatches(normalisePrefix(prefix), pathNormalised))) {
      reasons.push(`${label}: path ${pathNormalised} not under ${prefixes.join(", ")}`)
      continue
    }
    return { allowed: true }
  }
  return { allowed: false, reason: reasons[0] ?? "no host entry" }
}

export interface AuthorizationSummary {
  ref: string
  engagement: string
  owner: string
  hosts: string[]
  ports?: number[]
  pathPrefixes?: string[]
  methods?: string[]
  expiresAt?: string
  window?: { from: string; to: string }
  recordSha256: string
  schemaVersion: 1
  evaluatedAt: string
  outcome: "allowed" | "refused"
  reason?: string
}

/** The run-metadata summary: no secrets, no evidence contents, just what was authorised. */
export function summarizeScope(loaded: LoadedScope, target: Target, now: Date): AuthorizationSummary {
  const decision = decide(target, loaded.record, now)
  const ports = [...new Set(loaded.record.hosts.flatMap((entry) => entry.ports ?? []))].sort((a, b) => a - b)
  const pathPrefixes = [...new Set(loaded.record.hosts.flatMap((entry) => entry.pathPrefixes ?? []))]
  const methods = [...new Set(loaded.record.hosts.flatMap((entry) => entry.methods ?? []))]
  return {
    ref: loaded.record.evidence?.ref ?? loaded.source,
    engagement: loaded.record.engagement,
    owner: loaded.record.owner,
    hosts: loaded.record.hosts.map((entry) => entry.host),
    ...(ports.length === 0 ? {} : { ports }),
    ...(pathPrefixes.length === 0 ? {} : { pathPrefixes }),
    ...(methods.length === 0 ? {} : { methods }),
    ...(loaded.record.expiresAt === undefined ? {} : { expiresAt: loaded.record.expiresAt }),
    ...(loaded.record.window === undefined ? {} : { window: loaded.record.window }),
    recordSha256: loaded.sha256,
    schemaVersion: 1,
    evaluatedAt: now.toISOString(),
    outcome: decision.allowed ? "allowed" : "refused",
    ...(decision.reason === undefined ? {} : { reason: decision.reason }),
  }
}
