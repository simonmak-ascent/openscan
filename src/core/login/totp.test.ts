import { describe, expect, it } from "vitest"

import { TotpError, decodeBase32, hotp, totpCode } from "./totp.ts"

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

function encodeBase32(text: string): string {
  let buffer = 0
  let bits = 0
  let out = ""
  for (const byte of Buffer.from(text, "utf8")) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += BASE32[(buffer >> bits) & 0x1f]
    }
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 0x1f]
  return out
}

describe("decodeBase32", () => {
  it("decodes case-insensitively, ignores spaces and padding", () => {
    const plain = decodeBase32("gezdgnbvgy3tqojq")
    expect(decodeBase32("GEZD GNBV GY3T QOJQ").equals(plain)).toBe(true)
    expect(decodeBase32("GEZDGNBVGY3TQOJQ====").equals(plain)).toBe(true)
    expect(plain.toString("utf8")).toBe("1234567890")
  })

  it("refuses invalid base32 without echoing the secret", () => {
    let caught: Error | undefined
    try {
      decodeBase32("NOT-BASE32!")
    } catch (error) {
      caught = error as Error
    }
    expect(caught).toBeInstanceOf(TotpError)
    expect(caught?.message).toContain("base32")
    expect(caught?.message).not.toContain("NOT-BASE32")
    expect(() => decodeBase32("   ")).toThrow(/empty/)
  })
})

describe("RFC 6238 Appendix B vectors", () => {
  const cases: [number, string, string, string][] = [
    [59, "94287082", "46119246", "90693936"],
    [1111111109, "07081804", "68084774", "25091201"],
    [1111111111, "14050471", "67062674", "99943326"],
    [1234567890, "89005924", "91819424", "93441116"],
    [2000000000, "69279037", "90698825", "38618901"],
    [20000000000, "65353130", "77737706", "47863826"],
  ]
  const secrets = {
    sha1: encodeBase32("12345678901234567890"),
    sha256: encodeBase32("12345678901234567890123456789012"),
    sha512: encodeBase32("1234567890123456789012345678901234567890123456789012345678901234"),
  }

  it("matches the published SHA-1, SHA-256 and SHA-512 codes at 8 digits", () => {
    for (const [seconds, sha1, sha256, sha512] of cases) {
      expect(totpCode({ secret: secrets.sha1, digits: 8, algorithm: "sha1", nowMs: seconds * 1000 }), `sha1 @${seconds}`).toBe(sha1)
      expect(totpCode({ secret: secrets.sha256, digits: 8, algorithm: "sha256", nowMs: seconds * 1000 }), `sha256 @${seconds}`).toBe(sha256)
      expect(totpCode({ secret: secrets.sha512, digits: 8, algorithm: "sha512", nowMs: seconds * 1000 }), `sha512 @${seconds}`).toBe(sha512)
    }
  })

  it("defaults to six digits, 30 seconds and SHA-1 and honours a custom period", () => {
    const secret = secrets.sha1
    const eight = totpCode({ secret, digits: 8, nowMs: 59_000 })
    expect(totpCode({ secret, nowMs: 59_000 })).toBe(eight.slice(-6))
    expect(totpCode({ secret, digits: 8, period: 60, nowMs: 60_000 })).toBe(hotp(decodeBase32(secret), 1, 8, "sha1"))
    expect(() => totpCode({ secret, digits: 5 })).toThrow(/digits/)
    expect(() => totpCode({ secret, period: 0 })).toThrow(/period/)
    expect(() => totpCode({ secret, period: 301 })).toThrow(/period/)
  })

  it("never puts the secret in an error message", () => {
    let caught: Error | undefined
    try {
      totpCode({ secret: "TOTALSECRET-NOT-BASE32", nowMs: 0 })
    } catch (error) {
      caught = error as Error
    }
    expect(caught).toBeInstanceOf(TotpError)
    expect(caught?.message).not.toContain("TOTALSECRET")
  })
})
