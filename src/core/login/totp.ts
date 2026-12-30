/**
 * RFC 6238 TOTP over a base32 shared secret, using node:crypto only.
 *
 * The secret is decoded once per code and never returned, logged or put in an error message;
 * `totpCode` returns a zero-padded decimal string of `digits` (6..8) characters.
 */
import crypto from "node:crypto"

export type TotpAlgorithm = "sha1" | "sha256" | "sha512"

export const TOTP_DEFAULT_DIGITS = 6
export const TOTP_DEFAULT_PERIOD = 30

export class TotpError extends Error {}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/** Decode an RFC 4648 base32 secret: case-insensitive, spaces ignored, `=` padding optional. */
export function decodeBase32(input: string): Buffer {
  const normalised = input.replace(/\s+/g, "").replace(/=+$/, "").toUpperCase()
  if (normalised.length === 0) throw new TotpError("totp secret is empty")
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of normalised) {
    const value = BASE32.indexOf(char)
    if (value < 0) throw new TotpError("totp secret is not valid base32")
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  if (bytes.length === 0) throw new TotpError("totp secret is too short")
  return Buffer.from(bytes)
}

/** RFC 4226 HOTP with RFC 6238's dynamic truncation. */
export function hotp(secret: Buffer, counter: number, digits: number, algorithm: TotpAlgorithm): string {
  if (!Number.isInteger(digits) || digits < 6 || digits > 8) {
    throw new TotpError("totp digits must be 6, 7 or 8")
  }
  if (!Number.isSafeInteger(counter) || counter < 0) throw new TotpError("totp counter out of range")
  const message = Buffer.alloc(8)
  message.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0)
  message.writeUInt32BE(counter >>> 0, 4)
  const mac = crypto.createHmac(algorithm, secret).update(message).digest()
  const offset = mac[mac.length - 1]! & 0x0f
  const binary =
    ((mac[offset]! & 0x7f) << 24) |
    ((mac[offset + 1]! & 0xff) << 16) |
    ((mac[offset + 2]! & 0xff) << 8) |
    (mac[offset + 3]! & 0xff)
  return String(binary % 10 ** digits).padStart(digits, "0")
}

export interface TotpInput {
  /** Base32 shared secret. */
  secret: string
  digits?: number
  period?: number
  algorithm?: TotpAlgorithm
  /** Epoch milliseconds (default Date.now()). */
  nowMs?: number
}

/** The time-based code for `nowMs`, with RFC 6238 defaults (6 digits, 30 s, SHA-1). */
export function totpCode(input: TotpInput): string {
  const digits = input.digits ?? TOTP_DEFAULT_DIGITS
  const period = input.period ?? TOTP_DEFAULT_PERIOD
  if (!Number.isInteger(period) || period < 1 || period > 300) {
    throw new TotpError("totp period must be between 1 and 300 seconds")
  }
  const algorithm = input.algorithm ?? "sha1"
  if (algorithm !== "sha1" && algorithm !== "sha256" && algorithm !== "sha512") {
    throw new TotpError("totp algorithm must be sha1, sha256 or sha512")
  }
  const secret = decodeBase32(input.secret)
  const counter = Math.floor((input.nowMs ?? Date.now()) / 1000 / period)
  return hotp(secret, counter, digits, algorithm)
}
