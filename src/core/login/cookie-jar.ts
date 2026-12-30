/**
 * In-memory RFC 6265-lite cookie jar for a login sequence: parse `Set-Cookie` values, keep
 * host/path/secure/expiry rules without a public-suffix list, and build or merge a `Cookie`
 * request header. Nothing here is persisted and cookie values never appear in error messages.
 */

export const MAX_COOKIE_VALUE_BYTES = 4096
export const MAX_COOKIES = 50
export const MAX_COOKIE_HEADER_BYTES = 8192

export interface StoredCookie {
  name: string
  value: string
  /** Lowercase host or domain, without a leading dot. */
  domain: string
  /** True when the cookie came without a `Domain` attribute (exact-host match only). */
  hostOnly: boolean
  path: string
  secure: boolean
  /** Epoch milliseconds, or null for a session cookie. */
  expiresAt: number | null
}

const CONTROL = /[\0\r\n]/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

function hostIsIp(host: string): boolean {
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host
  return IPV4.test(bare) || bare.includes(":")
}

function asciiLower(value: string): string {
  return value.toLowerCase()
}

/** RFC 6265 §5.1.3 domain-match; the host may be a subdomain of a non-IP domain. */
export function domainMatches(host: string, domain: string): boolean {
  if (host === domain) return true
  if (hostIsIp(host)) return false
  return host.endsWith(`.${domain}`)
}

/** RFC 6265 §5.1.4 path-match. */
export function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (requestPath === cookiePath) return true
  if (requestPath.startsWith(cookiePath) && cookiePath.endsWith("/")) return true
  return requestPath.startsWith(`${cookiePath}/`)
}

/** RFC 6265 §5.1.4 default-path. */
export function defaultCookiePath(uriPath: string): string {
  if (!uriPath.startsWith("/")) return "/"
  const last = uriPath.lastIndexOf("/")
  return last <= 0 ? "/" : uriPath.slice(0, last)
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8")
}

/**
 * Parse one `Set-Cookie` value against the response URL. Returns undefined when the cookie is
 * malformed, carries a rejected `Domain`, or exceeds the value cap.
 */
export function parseSetCookie(
  line: string,
  responseUrl: string,
  now: number,
): StoredCookie | undefined {
  if (CONTROL.test(line)) return undefined
  const semicolon = line.indexOf(";")
  const pair = (semicolon < 0 ? line : line.slice(0, semicolon)).trim()
  const attributes = semicolon < 0 ? "" : line.slice(semicolon + 1)
  const equals = pair.indexOf("=")
  if (equals <= 0) return undefined
  const name = pair.slice(0, equals).trim()
  const value = pair.slice(equals + 1).trim()
  if (name.length === 0 || /[\s;]/.test(name)) return undefined
  if (byteLength(value) > MAX_COOKIE_VALUE_BYTES) return undefined

  let host: string
  let responsePath: string
  try {
    const url = new URL(responseUrl)
    host = asciiLower(url.hostname)
    responsePath = url.pathname
  } catch {
    return undefined
  }

  let domain: string | undefined
  let pathAttr: string | undefined
  let secure = false
  let maxAge: number | undefined
  let expires: number | undefined
  for (const raw of attributes.split(";")) {
    const part = raw.trim()
    if (part.length === 0) continue
    const at = part.indexOf("=")
    const attrName = asciiLower(at < 0 ? part : part.slice(0, at).trim())
    const attrValue = at < 0 ? "" : part.slice(at + 1).trim()
    if (attrName === "domain") {
      const stripped = attrValue.startsWith(".") ? attrValue.slice(1) : attrValue
      if (stripped.length === 0) continue
      domain = asciiLower(stripped)
    } else if (attrName === "path") {
      if (attrValue.startsWith("/")) pathAttr = attrValue
    } else if (attrName === "secure") {
      secure = true
    } else if (attrName === "max-age") {
      if (/^-?\d+$/.test(attrValue)) maxAge = Number(attrValue)
    } else if (attrName === "expires") {
      const parsed = Date.parse(attrValue)
      if (!Number.isNaN(parsed)) expires = parsed
    }
  }

  if (domain !== undefined) {
    if (hostIsIp(host) || hostIsIp(domain)) return undefined
    if (!domainMatches(host, domain)) return undefined
  }
  const hostOnly = domain === undefined
  const path = pathAttr ?? defaultCookiePath(responsePath)

  let expiresAt: number | null
  if (maxAge !== undefined) expiresAt = maxAge <= 0 ? 0 : now + maxAge * 1000
  else expiresAt = expires ?? null

  return { name, value, domain: domain ?? host, hostOnly, path, secure, expiresAt }
}

function parseUrl(url: string): { host: string; path: string; secure: boolean } | undefined {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
    return { host: asciiLower(parsed.hostname), path: parsed.pathname || "/", secure: parsed.protocol === "https:" }
  } catch {
    return undefined
  }
}

/**
 * The jar: stores accepted cookies for the rest of one invocation, caps their count and the
 * header size, and exposes names only (never a value) for summaries.
 */
export class CookieJar {
  private readonly cookies: StoredCookie[] = []
  private ignored = 0

  /** Store the accepted cookies of one response; expired ones are dropped and overflow ignored. */
  addFromResponse(url: string, setCookies: readonly string[], now: number): void {
    for (const line of setCookies) {
      const cookie = parseSetCookie(line, url, now)
      if (cookie === undefined) continue
      const existing = this.cookies.findIndex(
        (held) => held.name === cookie.name && held.domain === cookie.domain && held.path === cookie.path,
      )
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
        // RFC 6265 §5.3: an expired Set-Cookie still removes a cookie with the same name/domain/path.
        if (existing >= 0) this.cookies.splice(existing, 1)
        continue
      }
      if (existing >= 0) {
        this.cookies[existing] = cookie
        continue
      }
      if (this.cookies.length >= MAX_COOKIES) {
        this.ignored += 1
        continue
      }
      this.cookies.push(cookie)
    }
  }

  /** Matching `name=value` pairs longest-path-first, bounded to the Cookie header cap. */
  header(url: string, now: number): string {
    const target = parseUrl(url)
    if (target === undefined) return ""
    const matching = this.cookies
      .filter((cookie) => {
        if (cookie.expiresAt !== null && cookie.expiresAt <= now) return false
        if (cookie.hostOnly ? cookie.domain !== target.host : !domainMatches(target.host, cookie.domain)) {
          return false
        }
        if (!pathMatches(target.path, cookie.path)) return false
        return !cookie.secure || target.secure
      })
      .slice()
      .sort((left, right) => right.path.length - left.path.length)
    const parts: string[] = []
    let bytes = 0
    for (const cookie of matching) {
      const pair = `${cookie.name}=${cookie.value}`
      const added = byteLength(pair) + (parts.length === 0 ? 0 : 2)
      if (bytes + added > MAX_COOKIE_HEADER_BYTES) break
      parts.push(pair)
      bytes += added
    }
    return parts.join("; ")
  }

  /** Sorted unique cookie names in the jar (names only, never values). */
  names(): string[] {
    return [...new Set(this.cookies.map((cookie) => cookie.name))].sort()
  }

  /** How many cookies were dropped because the jar is full. */
  ignoredCount(): number {
    return this.ignored
  }
}

function literalCookieNames(value: string): Set<string> {
  const names = new Set<string>()
  for (const part of value.split(";")) {
    const at = part.indexOf("=")
    if (at > 0) names.add(part.slice(0, at).trim())
  }
  return names
}

/**
 * Append the jar's cookies for `url` to a header record. A literal `Cookie` header keeps its
 * pairs and wins on a name collision; the merged value stays within the header cap.
 */
export function mergeRequestCookies(
  headers: Record<string, string>,
  jar: CookieJar,
  url: string,
  now: number,
): Record<string, string> {
  const jarHeader = jar.header(url, now)
  if (jarHeader.length === 0) return { ...headers }
  const merged: Record<string, string> = { ...headers }
  const literalKey = Object.keys(headers).find((name) => name.toLowerCase() === "cookie")
  if (literalKey === undefined) {
    if (byteLength(jarHeader) <= MAX_COOKIE_HEADER_BYTES) merged.Cookie = jarHeader
    return merged
  }
  const literal = headers[literalKey]!
  const present = literalCookieNames(literal)
  const additions: string[] = []
  let bytes = byteLength(literal)
  for (const part of jarHeader.split("; ")) {
    const at = part.indexOf("=")
    if (at <= 0 || present.has(part.slice(0, at))) continue
    const added = byteLength(part) + 2
    if (bytes + added > MAX_COOKIE_HEADER_BYTES) break
    additions.push(part)
    bytes += added
  }
  if (additions.length > 0) {
    const base = literal.replace(/;\s*$/, "")
    merged[literalKey] = base === "" ? additions.join("; ") : `${base}; ${additions.join("; ")}`
  }
  return merged
}
