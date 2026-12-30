import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { preflightPathTarget, runScan, withTargetSeparator } from "../runner.ts"
import { loadScope } from "../scope.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("runner hardening · parse", () => {


















  it("caps JSON nesting depth", () => {
    expect(() => assertJsonDepth("[".repeat(100) + "]".repeat(100))).toThrow(/depth cap/)
    expect(() => assertJsonDepth("[1,2,3]")).not.toThrow()
  })
  it("never copies raw tool output into a parse-error finding or the trace", async () => {
    const root = tempDir()
    const secret = "AKIA-RAW-SECRET-IN-OUTPUT"
    const plugin = fixture(
      root,
      manifest("bad-json-tool", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"broken": "${secret}"')`],
          parser: "trivy-json",
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings[0]?.rule).toBe("plugin-parse-error")
    expect(JSON.stringify(result.findings)).not.toContain(secret)
    expect(JSON.stringify(readTrace(result.paths.tracePath))).not.toContain(secret)
  })
  it("partial: keeps parsed findings from stdout captured before a timeout", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-sarif", {
        command: {
          argv: [
            "node",
            "-e",
            `process.stdout.write(${JSON.stringify(sarifWithOneResult)}); setInterval(() => {}, 1000)`,
          ],
          parser: "sarif",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.plugins[0]?.outcome).toBe("timeout")
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("plugin-timeout")
    expect(rules).toContain("r1")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ partial: true, reason: "command-timeout" })
    const evidence = fs.readFileSync(
      path.join(result.paths.dir, "partial-sarif", "stdout.log"),
      "utf8",
    )
    expect(evidence).toContain('"ruleId":"r1"')
  })
  it("partial: retries on complete JSONL lines when the last line is half written", async () => {
    const root = tempDir()
    const complete = JSON.stringify({ "template-id": "tpl", info: { severity: "medium", name: "T" } })
    const payload = `${complete}\n{"template-id":"half"`
    const plugin = fixture(
      root,
      manifest("partial-jsonl", {
        command: {
          argv: [
            "node",
            "-e",
            `process.stdout.write(${JSON.stringify(payload)}); setInterval(() => {}, 1000)`,
          ],
          parser: "nuclei-jsonl",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("plugin-timeout")
    expect(rules).toContain("tpl")
  })
  it("partial: a buffer with no newline keeps only the timeout finding", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-none", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"broken":'); setInterval(() => {}, 1000)`],
          parser: "trivy-json",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
  })
  it("partial: invalid complete lines keep only the timeout finding", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("partial-garbage", {
        command: {
          argv: ["node", "-e", `process.stdout.write('not-json\\n'); setInterval(() => {}, 1000)`],
          parser: "trivy-json",
          timeoutMs: 400,
        },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.rule).toBe("plugin-timeout")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ partial: true, reason: "command-timeout" })
  })
  it("output-cap: a truncated JSONL tail is dropped and complete lines still parse", async () => {
    const root = tempDir()
    const complete = JSON.stringify({ "template-id": "tpl-cap", info: { severity: "medium", name: "T" } })
    const payload = `${complete}\n{"template-id":"cut`
    const plugin = fixture(
      root,
      manifest("cap-jsonl", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(payload)})`],
          parser: "nuclei-jsonl",
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.maxStdoutBytes = complete.length + 5
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("findings")
    const rules = result.findings.map((finding) => finding.rule)
    expect(rules).toContain("tpl-cap")
    expect(rules).not.toContain("plugin-parse-error")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data).toMatchObject({ findings: 1, limit: "output-cap" })
  })
  it("output-cap: a truncated document that still fails records the limit", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("cap-bad", {
        command: {
          argv: ["node", "-e", `process.stdout.write('{"broken":' + "x".repeat(200))`],
          parser: "trivy-json",
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.maxStdoutBytes = 40
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("parse-error")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data.limit).toBe("output-cap")
  })
  it("output-cap: a parse-timeout limit wins over output-cap when both apply", async () => {
    const root = tempDir()
    const complete = JSON.stringify({ "template-id": "tpl-cap", info: { severity: "medium", name: "T" } })
    const payload = `${complete}\n{"template-id":"cut`
    const plugin = fixture(
      root,
      manifest("cap-parse-slow", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(payload)})`],
          parser: "nuclei-jsonl",
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.settings.maxStdoutBytes = complete.length + 5
    opts.parseTimeoutMs = -1
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("parse-error")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data.limit).toBe("timeout")
  })
  it("reports a parse-timeout limit in the trace", async () => {
    const root = tempDir()
    const plugin = fixture(
      root,
      manifest("parse-slow", {
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(sarifWithOneResult)})`],
          parser: "sarif",
        },
      }),
    )
    const opts = options(root, [plugin])
    opts.parseTimeoutMs = -1
    const result = await runScan(opts)
    expect(result.plugins[0]?.outcome).toBe("parse-error")
    const parse = readTrace(result.paths.tracePath).find((event) => event.event === "parse")
    expect(parse?.data.limit).toBe("timeout")
  })
})
