/**
 * Target descriptors: `targets/<id>/target.json`, validated and resolved into a `Target`.
 *
 * A path target is the absolute realpath; a URL target must be http(s), and a non-loopback URL
 * needs the explicit allow-remote option. The lab binds 127.0.0.1, so loopback is the default.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { Target } from "./plugin.ts"
import { TargetDescriptorSchema, type TargetDescriptor } from "./schema.ts"

export const TARGET_FILENAME = "target.json"

export interface LoadedTarget extends Target {
  /** The descriptor this target came from. */
  descriptorPath: string
  start?: string
  description?: string
  owasp: string[]
}

export class TargetError extends Error {}

/**
 * The loopback exemption used by the URL and host target rules and by AI egress: `localhost`
 * (case-insensitive), `::1`/`[::1]`, and the whole 127.0.0.0/8 IPv4 block (dotted forms with
 * 1–4 parts, each octet 0–255). A DNS name such as `127.example.com` is not loopback.
 */
export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (lower === "localhost" || lower === "::1" || lower === "[::1]") return true
  if (!/^127(?:\.\d{1,3}){1,3}$/.test(lower)) return false
  return lower.split(".").every((part) => Number(part) <= 255)
}

/** `host`, `host:port`, `[v6]` or `[v6]:port` → the bare host and an optional port. */
export function splitHostPort(value: string): { host: string; port?: string } {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(value)
  if (bracketed) {
    return { host: bracketed[1]!, ...(bracketed[2] === undefined ? {} : { port: bracketed[2] }) }
  }
  // Only a single colon is a port: an IPv6 address has several.
  const first = value.indexOf(":")
  if (first !== -1 && first === value.lastIndexOf(":")) {
    return { host: value.slice(0, first), port: value.slice(first + 1) }
  }
  return { host: value }
}

/** Accept a target directory or the descriptor file itself, and return the descriptor path. */
export function resolveTargetDescriptorPath(dir: string): string {
  const descriptorPath = path.isAbsolute(dir) ? dir : path.resolve(dir)
  return descriptorPath.endsWith(TARGET_FILENAME)
    ? descriptorPath
    : path.join(descriptorPath, TARGET_FILENAME)
}

export function readTargetDescriptor(file: string): TargetDescriptor {
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (error) {
    throw new TargetError(`${file}: cannot read target descriptor (${String(error)})`)
  }
  const parsed = TargetDescriptorSchema.safeParse(raw)
  if (!parsed.success) throw new TargetError(`${file}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** Reject a url target that is not http(s), or a non-loopback one without allow-remote. */
export function assertTargetAllowed(
  descriptor: TargetDescriptor,
  safety: { allowRemote: boolean },
): void {
  if (descriptor.kind === "host" && descriptor.host !== undefined) {
    // A CIDR block is judged by its network address (the prefix is kept for the message).
    const slash = descriptor.host.indexOf("/")
    const prefix = slash === -1 ? "" : descriptor.host.slice(slash)
    const { host: bare } = splitHostPort(descriptor.host.slice(0, slash === -1 ? undefined : slash))
    const loopbackCidr =
      prefix !== "" &&
      ((bare.startsWith("127.") && Number(prefix.slice(1)) >= 8) ||
        (bare === "::1" && Number(prefix.slice(1)) >= 128))
    if (!isLoopbackHostname(bare) && !loopbackCidr && !safety.allowRemote) {
      throw new TargetError(
        `${descriptor.id}: ${bare}${prefix} is not loopback; pass --allow-remote to scan it`,
      )
    }
    return
  }
  if (descriptor.kind !== "url" || descriptor.url === undefined) return
  const url = new URL(descriptor.url)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TargetError(`${descriptor.id}: URL target must be http(s), got ${url.protocol}`)
  }
  if (!isLoopbackHostname(url.hostname) && !safety.allowRemote) {
    throw new TargetError(
      `${descriptor.id}: ${url.hostname} is not loopback; pass --allow-remote to scan it`,
    )
  }
}

/** Load one `target.json` from a target directory. */
export function loadTarget(
  dir: string,
  safety: { allowRemote: boolean } = { allowRemote: false },
): LoadedTarget {
  const file = resolveTargetDescriptorPath(dir)
  const descriptor = readTargetDescriptor(file)
  assertTargetAllowed(descriptor, safety)
  const base = path.dirname(file)
  if (descriptor.kind === "path" && descriptor.path !== undefined) {
    const resolved = fs.realpathSync(path.resolve(base, descriptor.path))
    return {
      id: descriptor.id,
      kind: "path",
      path: resolved,
      descriptorPath: file,
      start: descriptor.start,
      description: descriptor.description,
      owasp: descriptor.owasp ?? [],
    }
  }
  if (descriptor.kind === "host" && descriptor.host !== undefined) {
    return {
      id: descriptor.id,
      kind: "host",
      host: descriptor.host,
      descriptorPath: file,
      start: descriptor.start,
      description: descriptor.description,
      owasp: descriptor.owasp ?? [],
    }
  }
  return {
    id: descriptor.id,
    kind: "url",
    url: descriptor.url,
    descriptorPath: file,
    start: descriptor.start,
    description: descriptor.description,
    owasp: descriptor.owasp ?? [],
  }
}

/** Every `targets/<id>/target.json` under a directory, sorted by id. */
export function loadTargets(
  targetsDir: string,
  safety: { allowRemote: boolean } = { allowRemote: false },
): LoadedTarget[] {
  if (!fs.existsSync(targetsDir)) return []
  const found = fs
    .readdirSync(targetsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(targetsDir, entry.name))
    .filter((dir) => fs.existsSync(path.join(dir, TARGET_FILENAME)))
    .map((dir) => loadTarget(dir, safety))
  return found.sort((a, b) => a.id.localeCompare(b.id))
}
