import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  TargetError,
  assertTargetAllowed,
  isLoopbackHostname,
  resolveTargetDescriptorPath,
  splitHostPort,
} from "./target.ts"

describe("splitHostPort", () => {
  it("splits only a real port", () => {
    expect(splitHostPort("example.com:443")).toEqual({ host: "example.com", port: "443" })
    expect(splitHostPort("127.0.0.1:8080")).toEqual({ host: "127.0.0.1", port: "8080" })
    expect(splitHostPort("[::1]:3000")).toEqual({ host: "::1", port: "3000" })
    expect(splitHostPort("[::1]")).toEqual({ host: "::1" })
    expect(splitHostPort("2001:db8::1")).toEqual({ host: "2001:db8::1" })
    expect(splitHostPort("example.com")).toEqual({ host: "example.com" })
  })
})

describe("isLoopbackHostname", () => {
  it("knows the loopback set", () => {
    for (const host of [
      "127.0.0.1",
      "127.0.0.2",
      "127.1",
      "127.255.255.254",
      "localhost",
      "LOCALHOST",
      "[::1]",
      "::1",
    ]) {
      expect(isLoopbackHostname(host), host).toBe(true)
    }
    for (const host of ["localhost.example", "127.example.com", "10.0.0.1", "1270.0.0.1", "128.0.0.1"]) {
      expect(isLoopbackHostname(host), host).toBe(false)
    }
    expect(isLoopbackHostname("example.com")).toBe(false)
  })
})

describe("resolveTargetDescriptorPath", () => {
  it("accepts a directory or the descriptor file", () => {
    const dir = "/tmp/targets/demo"
    expect(resolveTargetDescriptorPath(dir)).toBe(path.join(dir, "target.json"))
    expect(resolveTargetDescriptorPath(path.join(dir, "target.json"))).toBe(path.join(dir, "target.json"))
  })
})

describe("assertTargetAllowed", () => {
  it("keeps the loopback, CIDR and remote rules", () => {
    expect(() => assertTargetAllowed({ id: "x", kind: "url", url: "http://127.0.0.1:3000" }, { allowRemote: false })).not.toThrow()
    expect(() => assertTargetAllowed({ id: "x", kind: "url", url: "https://example.com" }, { allowRemote: false })).toThrow(TargetError)
    expect(() => assertTargetAllowed({ id: "x", kind: "url", url: "https://example.com" }, { allowRemote: true })).not.toThrow()
    expect(() => assertTargetAllowed({ id: "x", kind: "host", host: "127.0.0.0/8" }, { allowRemote: false })).not.toThrow()
    expect(() => assertTargetAllowed({ id: "x", kind: "host", host: "10.0.0.0/8" }, { allowRemote: false })).toThrow(/allow-remote/)
    expect(() => assertTargetAllowed({ id: "x", kind: "host", host: "[::1]:22" }, { allowRemote: false })).not.toThrow()
    expect(() => assertTargetAllowed({ id: "x", kind: "url", url: "ftp://127.0.0.1" }, { allowRemote: false })).toThrow(/http\(s\)/)
  })
})
