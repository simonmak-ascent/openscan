import { describe, expect, it } from "vitest"

import {
  CookieJar,
  MAX_COOKIE_HEADER_BYTES,
  MAX_COOKIE_VALUE_BYTES,
  MAX_COOKIES,
  defaultCookiePath,
  domainMatches,
  mergeRequestCookies,
  parseSetCookie,
  pathMatches,
} from "./cookie-jar.ts"

const NOW = 1_800_000_000_000

describe("cookie matching primitives", () => {
  it("domain-matches subdomains only for a real host and strips case", () => {
    expect(domainMatches("app.example.com", "example.com")).toBe(true)
    expect(domainMatches("example.com", "example.com")).toBe(true)
    expect(domainMatches("badexample.com", "example.com")).toBe(false)
    expect(domainMatches("127.0.0.1", "example.com")).toBe(false)
  })

  it("path-matches on a segment boundary and computes the default path", () => {
    expect(pathMatches("/a/b", "/a")).toBe(true)
    expect(pathMatches("/ab", "/a")).toBe(false)
    expect(pathMatches("/a", "/a/")).toBe(false)
    expect(pathMatches("/a/b", "/a/")).toBe(true)
    expect(defaultCookiePath("/a/b/c")).toBe("/a/b")
    expect(defaultCookiePath("/a")).toBe("/")
    expect(defaultCookiePath("")).toBe("/")
  })
})

describe("parseSetCookie", () => {
  it("stores a bare cookie as host-only with the default path", () => {
    const cookie = parseSetCookie("sid=abc", "http://app.example.test:8080/login/form", NOW)
    expect(cookie).toMatchObject({
      name: "sid",
      value: "abc",
      domain: "app.example.test",
      hostOnly: true,
      path: "/login",
      secure: false,
      expiresAt: null,
    })
  })

  it("accepts a leading-dot Domain that matches the host and rejects a non-matching one", () => {
    const ok = parseSetCookie("a=1; Domain=.Example.Test; Path=/", "http://app.example.test/", NOW)
    expect(ok).toMatchObject({ domain: "example.test", hostOnly: false })
    const mixed = parseSetCookie("a=1; Domain=APP.EXAMPLE.TEST", "http://app.example.test/", NOW)
    expect(mixed).toMatchObject({ domain: "app.example.test", hostOnly: false })
    expect(parseSetCookie("a=1; Domain=other.test", "http://app.example.test/", NOW)).toBeUndefined()
    expect(parseSetCookie("a=1; Domain=app.example.test", "http://127.0.0.1/", NOW)).toBeUndefined()
  })

  it("prefers Max-Age over Expires and ignores malformed or oversized cookies", () => {
    const maxAge = parseSetCookie(
      "a=1; Max-Age=60; Expires=Wed, 01 Jan 2020 00:00:00 GMT",
      "http://h.test/",
      NOW,
    )
    expect(maxAge?.expiresAt).toBe(NOW + 60_000)
    const expires = parseSetCookie("a=1; Expires=Wed, 01 Jan 2031 00:00:00 GMT", "http://h.test/", NOW)
    expect(expires?.expiresAt).toBe(Date.parse("Wed, 01 Jan 2031 00:00:00 GMT"))
    expect(parseSetCookie("=nono", "http://h.test/", NOW)).toBeUndefined()
    expect(parseSetCookie("a=1\r\nSet-Cookie: b=2", "http://h.test/", NOW)).toBeUndefined()
    const huge = `a=${"x".repeat(MAX_COOKIE_VALUE_BYTES + 1)}`
    expect(parseSetCookie(huge, "http://h.test/", NOW)).toBeUndefined()
  })
})

describe("CookieJar", () => {
  it("sends a cookie only to the exact host when host-only, and to subdomains when Domain was set", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://app.example.test/", ["hostonly=1", "shared=2; Domain=example.test"], NOW)
    expect(jar.header("http://app.example.test/x", NOW)).toBe("hostonly=1; shared=2")
    expect(jar.header("http://other.example.test/", NOW)).toBe("shared=2")
    expect(jar.header("http://app.example.test:9000/x", NOW)).toBe("hostonly=1; shared=2")
  })

  it("honours path, secure and expiry rules and orders longest path first", () => {
    const jar = new CookieJar()
    jar.addFromResponse(
      "https://h.test/app/page",
      [
        "root=1; Path=/",
        "deep=2; Path=/app/page",
        "secureonly=3; Path=/; Secure",
        "gone=4; Max-Age=0",
        "short=5; Max-Age=30; Path=/",
      ],
      NOW,
    )
    expect(jar.header("https://h.test/app/page/more", NOW)).toBe(
      "deep=2; root=1; secureonly=3; short=5",
    )
    expect(jar.header("http://h.test/app/page", NOW)).toBe("deep=2; root=1; short=5")
    expect(jar.header("https://h.test/other", NOW)).toBe("root=1; secureonly=3; short=5")
    expect(jar.header("https://h.test/app/page", NOW + 31_000)).toBe("deep=2; root=1; secureonly=3")
  })

  it("drops an existing cookie when a later Set-Cookie clears it", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://h.test/", ["sid=1; Path=/"], NOW)
    expect(jar.header("http://h.test/", NOW)).toBe("sid=1")
    jar.addFromResponse("http://h.test/", ["sid=; Max-Age=0"], NOW)
    expect(jar.header("http://h.test/", NOW)).toBe("")
    expect(jar.names()).toEqual([])
  })

  it("caps the jar at 50 cookies and counts what it ignored", () => {
    const jar = new CookieJar()
    const lines = Array.from({ length: MAX_COOKIES + 3 }, (_, index) => `c${index}=v`)
    jar.addFromResponse("http://h.test/", lines, NOW)
    expect(jar.names()).toHaveLength(MAX_COOKIES)
    expect(jar.ignoredCount()).toBe(3)
  })

  it("exports sorted names only and bounds the built header", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://h.test/", ["zeta=1", "alpha=2", "mid=3"], NOW)
    expect(jar.names()).toEqual(["alpha", "mid", "zeta"])
    const wide = new CookieJar()
    const big = "x".repeat(2000)
    wide.addFromResponse(
      "http://h.test/",
      ["a=" + big, "b=" + big, "c=" + big, "d=" + big, "e=" + big],
      NOW,
    )
    const header = wide.header("http://h.test/", NOW)
    expect(Buffer.byteLength(header, "utf8")).toBeLessThanOrEqual(MAX_COOKIE_HEADER_BYTES)
    expect(header.split("; ").length).toBeLessThan(5)
  })
})

describe("mergeRequestCookies", () => {
  it("sets the Cookie header when none is present", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://h.test/", ["a=1"], NOW)
    expect(mergeRequestCookies({ Accept: "text/html" }, jar, "http://h.test/", NOW)).toEqual({
      Accept: "text/html",
      Cookie: "a=1",
    })
  })

  it("appends jar pairs after a literal Cookie header and skips colliding names", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://h.test/", ["a=jar", "b=jar"], NOW)
    const merged = mergeRequestCookies({ cookie: "a=literal; c=3" }, jar, "http://h.test/", NOW)
    expect(merged.cookie).toBe("a=literal; c=3; b=jar")
  })

  it("does not emit a leading or doubled separator for an empty or trailing-semicolon literal header", () => {
    const jar = new CookieJar()
    jar.addFromResponse("http://h.test/", ["b=jar"], NOW)
    expect(mergeRequestCookies({ Cookie: "" }, jar, "http://h.test/", NOW).Cookie).toBe("b=jar")
    expect(mergeRequestCookies({ Cookie: "a=1;" }, jar, "http://h.test/", NOW).Cookie).toBe("a=1; b=jar")
  })

  it("leaves headers untouched when the jar has nothing for the URL", () => {
    const jar = new CookieJar()
    const headers = { Accept: "*/*" }
    expect(mergeRequestCookies(headers, jar, "http://h.test/", NOW)).toEqual({ Accept: "*/*" })
    expect(headers).toEqual({ Accept: "*/*" })
  })
})
