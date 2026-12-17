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

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]", "::1"])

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
    const unbracketed = descriptor.host
      .slice(0, slash === -1 ? undefined : slash)
      .replace(/^\[([^\]]+)\](?::\d+)?$/, "$1")
    // Only strip a port when there is a single colon: an IPv6 address has several.
    const bare =
      unbracketed.indexOf(":") === unbracketed.lastIndexOf(":")
        ? unbracketed.replace(/:\d+$/, "")
        : unbracketed
    const loopbackCidr =
      prefix !== "" &&
      ((bare.startsWith("127.") && Number(prefix.slice(1)) >= 8) ||
        (bare === "::1" && Number(prefix.slice(1)) >= 128))
    if (!LOOPBACK_HOSTNAMES.has(bare) && !loopbackCidr && !safety.allowRemote) {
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
  if (!LOOPBACK_HOSTNAMES.has(url.hostname) && !safety.allowRemote) {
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
  const descriptorPath = path.isAbsolute(dir) ? dir : path.resolve(dir)
  const file = descriptorPath.endsWith(TARGET_FILENAME)
    ? descriptorPath
    : path.join(descriptorPath, TARGET_FILENAME)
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
