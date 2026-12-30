import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { ScanSettings } from "../config.ts"
import { runScan } from "../runner.ts"
import {
  DEFAULT_MAX_STDERR_BYTES,
  DEFAULT_MAX_STDOUT_BYTES,
  DEFAULT_TIMEOUT_MS,
  childEnv,
  completeLines,
  effectiveCommandTimeoutMs,
  execCaptured,
} from "./exec.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("execCaptured", () => {
  it("scrubs the environment: a planted token is not visible to the child", async () => {
    process.env.OPENSCAN_TEST_TOKEN = "planted-secret"
    try {
      expect(childEnv()).not.toHaveProperty("OPENSCAN_TEST_TOKEN")
      const result = await execCaptured("node", [
        "-e",
        "process.stdout.write(process.env.OPENSCAN_TEST_TOKEN ?? 'absent')",
      ])
      expect(result.stdout).toBe("absent")
      const passed = await execCaptured(
        "node",
        ["-e", "process.stdout.write(process.env.OPENSCAN_TEST_TOKEN ?? 'absent')"],
        { env: childEnv(["OPENSCAN_TEST_TOKEN"]) },
      )
      expect(passed.stdout).toBe("planted-secret")
    } finally {
      delete process.env.OPENSCAN_TEST_TOKEN
    }
  })

  it("sets the telemetry opt-outs and passes a proxy through only when present", () => {
    const env = childEnv()
    expect(env.DO_NOT_TRACK).toBe("1")
    expect(env.SEMGREP_SEND_METRICS).toBe("off")
    expect(env.HTTP_PROXY).toBeUndefined()
    process.env.HTTP_PROXY = "http://proxy.test:3128"
    try {
      expect(childEnv().HTTP_PROXY).toBe("http://proxy.test:3128")
    } finally {
      delete process.env.HTTP_PROXY
    }
  })

  it("caps output and records truncation", async () => {
    const result = await execCaptured("node", ["-e", "process.stdout.write('x'.repeat(4096))"], {
      maxStdoutBytes: 1024,
    })
    expect(result.stdout.length).toBe(1024)
    expect(result.truncated).toBe(true)
  })

  it("runs a command adapter with no time cap when the manifest sets timeoutMs 0", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("uncapped-tool", {
        command: {
          argv: ["node", "-e", `setTimeout(() => process.stdout.write(${JSON.stringify(sarifWithOneResult)}), 400)`, "{target}"],
          parser: "sarif",
          timeoutMs: 0,
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.commandTimeoutMs = 100
    const result = await runScan(opts)
    expect(result.plugins[0]?.timedOut).toBe(false)
    expect(result.plugins[0]?.outcome).toBe("findings")
  })

  it("kills a child that outlives its timeout", async () => {
    const started = Date.now()
    const result = await execCaptured("node", ["-e", "setInterval(() => {}, 1000)"], {
      timeoutMs: 300,
    })
    expect(result.timedOut).toBe(true)
    expect(Date.now() - started).toBeLessThan(5_000)
  })
})

describe("aborted before spawn", () => {
  it("refuses an already-aborted run without creating evidence or a process", async () => {
    const dir = tempDir()
    const marker = path.join(dir, "evidence.log")
    const controller = new AbortController()
    controller.abort()
    const result = await execCaptured(
      process.execPath,
      ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "spawned")`],
      { signal: controller.signal, stdoutFile: marker },
    )
    expect(result.aborted).toBe(true)
    expect(result.code).toBeNull()
    expect(fs.existsSync(marker)).toBe(false)
  })
})

describe("exec defaults", () => {
  it("pins the caps and timeout", () => {
    expect(DEFAULT_MAX_STDOUT_BYTES).toBe(10 * 1024 * 1024)
    expect(DEFAULT_MAX_STDERR_BYTES).toBe(1024 * 1024)
    expect(DEFAULT_TIMEOUT_MS).toBe(120_000)
  })
})

describe("completeLines", () => {
  it("drops only an unterminated tail", () => {
    expect(completeLines('{"a":1}\n{"b":2')).toBe('{"a":1}\n')
    expect(completeLines('{"a":1}\n{"b":2}\n')).toBe('{"a":1}\n{"b":2}\n')
    expect(completeLines("no-newline-at-all")).toBe("no-newline-at-all")
    expect(completeLines("")).toBe("")
  })
})

describe("effectiveCommandTimeoutMs", () => {
  const settings = (over: Partial<ScanSettings> = {}): ScanSettings => ({
    concurrency: 1,
    commandTimeoutMs: 1_000,
    commandTimeoutMsExplicit: false,
    codeTimeoutMs: 5_000,
    maxStdoutBytes: 1024 * 1024,
    maxStderrBytes: 1024 * 1024,
    keepRuns: 10,
    budgetMs: 0,
    cache: false,
    ...over,
  })

  it("falls back to settings.commandTimeoutMs when the manifest sets no timeout", () => {
    expect(effectiveCommandTimeoutMs(undefined, settings())).toBe(1_000)
    expect(effectiveCommandTimeoutMs(undefined, settings({ commandTimeoutMsExplicit: true, commandTimeoutMs: 2_000 }))).toBe(2_000)
  })

  it("lets the manifest win when the operator set no scan.timeoutMs", () => {
    expect(effectiveCommandTimeoutMs(7_200_000, settings())).toBe(7_200_000)
    expect(effectiveCommandTimeoutMs(0, settings())).toBe(0)
  })

  it("caps a manifest timeout with an explicit operator scan.timeoutMs", () => {
    expect(effectiveCommandTimeoutMs(7_200_000, settings({ commandTimeoutMsExplicit: true }))).toBe(1_000)
    expect(effectiveCommandTimeoutMs(300, settings({ commandTimeoutMsExplicit: true }))).toBe(300)
    expect(effectiveCommandTimeoutMs(0, settings({ commandTimeoutMsExplicit: true }))).toBe(1_000)
  })
})

describe("streamed output", () => {
  it("writes the capped bytes to the file and returns what the buffered path returns", async () => {
    const file = path.join(tempDir(), "nested", "stdout.log")
    const script = ["-e", "process.stdout.write('x'.repeat(4096))"]
    const streamed = await execCaptured("node", script, { maxStdoutBytes: 1024, stdoutFile: file })
    const buffered = await execCaptured("node", script, { maxStdoutBytes: 1024 })
    expect(streamed.stdout).toBe(buffered.stdout)
    expect(streamed.truncated).toBe(true)
    const written = fs.readFileSync(file, "utf8")
    expect(written).toHaveLength(1024)
    expect(written).toBe(buffered.stdout)
  })
})
