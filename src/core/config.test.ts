import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { ConfigError, DEFAULTS, loadConfig } from "./config.ts"
import { TargetError, assertTargetAllowed, loadTarget } from "./target.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-config-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function writeJson(file: string, value: unknown): string {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value))
  return file
}

describe("loadConfig", () => {
  it("returns the documented defaults when the file is absent", () => {
    const loaded = loadConfig(tempDir())
    expect(loaded.config.pluginDirs).toEqual(["./plugins"])
    expect(loaded.settings.concurrency).toBe(DEFAULTS.concurrency)
    expect(loaded.settings.keepRuns).toBe(10)
    expect(loaded.settings.commandTimeoutMs).toBe(120_000)
  })

  it("loads a valid config and lets it override a default", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), {
      pluginDirs: ["./plugins", "./more"],
      scan: { concurrency: 2, keepRuns: 3 },
    })
    const loaded = loadConfig(dir)
    expect(loaded.config.pluginDirs).toEqual(["./plugins", "./more"])
    expect(loaded.settings.concurrency).toBe(2)
    expect(loaded.settings.keepRuns).toBe(3)
  })

  it("returns the configured plugins.args map, and {} when absent", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), {
      plugins: { args: { nuclei: ["-tags", "cve"] } },
    })
    expect(loadConfig(dir).config.plugins.args).toEqual({ nuclei: ["-tags", "cve"] })
    expect(loadConfig(tempDir()).config.plugins.args).toEqual({})
  })

  it("reads scan.codeTimeoutMs, defaulting to 300000", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), { scan: { codeTimeoutMs: 960_000 } })
    expect(loadConfig(dir).settings.codeTimeoutMs).toBe(960_000)
    expect(loadConfig(tempDir()).settings.codeTimeoutMs).toBe(DEFAULTS.codeTimeoutMs)
  })

  it("records whether scan.timeoutMs was set by the operator", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), { scan: { timeoutMs: 5_400_000 } })
    expect(loadConfig(dir).settings.commandTimeoutMsExplicit).toBe(true)
    expect(loadConfig(tempDir()).settings.commandTimeoutMsExplicit).toBe(false)
  })

  it("reads scan.budgetMs, defaulting to 0, and rejects a negative value", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), { scan: { budgetMs: 600_000 } })
    expect(loadConfig(dir).settings.budgetMs).toBe(600_000)
    expect(loadConfig(tempDir()).settings.budgetMs).toBe(0)
    const bad = tempDir()
    writeJson(path.join(bad, "openscan.config.json"), { scan: { budgetMs: -1 } })
    expect(() => loadConfig(bad)).toThrow(ConfigError)
  })

  it("rejects an unknown key, naming the file", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "openscan.config.json"), { scans: {} })
    expect(() => loadConfig(dir)).toThrow(ConfigError)
    expect(() => loadConfig(dir)).toThrow(/openscan\.config\.json/)
  })

  it("rejects malformed JSON", () => {
    const dir = tempDir()
    fs.writeFileSync(path.join(dir, "openscan.config.json"), "{not json")
    expect(() => loadConfig(dir)).toThrow(ConfigError)
  })
})

describe("loadTarget", () => {
  it("resolves a path target to its absolute realpath", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "target.json"), { id: "demo", kind: "path", path: "." })
    const target = loadTarget(dir)
    expect(target.id).toBe("demo")
    expect(target.kind).toBe("path")
    expect(target.path).toBe(fs.realpathSync(dir))
  })

  it("rejects an unknown kind", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "target.json"), { id: "demo", kind: "domain", value: "x.test" })
    expect(() => loadTarget(dir)).toThrow(TargetError)
  })

  it("accepts loopback URLs and refuses a non-loopback one without allow-remote", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "target.json"), {
      id: "site",
      kind: "url",
      url: "http://127.0.0.1:3000",
    })
    expect(loadTarget(dir).url).toBe("http://127.0.0.1:3000")
    writeJson(path.join(dir, "target.json"), {
      id: "site",
      kind: "url",
      url: "https://example.com",
    })
    expect(() => loadTarget(dir)).toThrow(/allow-remote/)
    expect(loadTarget(dir, { allowRemote: true }).url).toBe("https://example.com")
  })

  it("treats IPv4 and IPv6 loopback hosts as local and requires allow-remote otherwise", () => {
    for (const host of ["127.0.0.1", "localhost", "[::1]", "[::1]:22", "::1", "127.0.0.1:8080"]) {
      expect(() => assertTargetAllowed({ id: "h", kind: "host", host }, { allowRemote: false })).not.toThrow()
    }
    for (const host of ["127.0.0.0/8", "::1/128"]) {
      expect(() => assertTargetAllowed({ id: "h", kind: "host", host }, { allowRemote: false })).not.toThrow()
    }
    for (const host of ["10.0.0.0/24", "example.test", "10.0.0.5", "2001:db8::1"]) {
      expect(() => assertTargetAllowed({ id: "h", kind: "host", host }, { allowRemote: false })).toThrow(/allow-remote/)
      expect(() => assertTargetAllowed({ id: "h", kind: "host", host }, { allowRemote: true })).not.toThrow()
    }
  })

  it("refuses a non-http(s) URL scheme", () => {
    const dir = tempDir()
    writeJson(path.join(dir, "target.json"), {
      id: "site",
      kind: "url",
      url: "ftp://127.0.0.1/file",
    })
    expect(() => loadTarget(dir, { allowRemote: true })).toThrow(/http\(s\)/)
  })
})
