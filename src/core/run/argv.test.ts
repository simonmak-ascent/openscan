import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { preflightPathTarget, runScan, withTargetSeparator } from "../runner.ts"
import { loadScope } from "../scope.ts"
import { readTrace } from "../trace.ts"
import { PLACEHOLDERS, substitutePlaceholders } from "./argv.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("argv", () => {
  it("declares the placeholder vocabulary once", () => {
    expect(PLACEHOLDERS).toEqual(["target", "host", "workDir", "evidenceDir", "pluginDir"])
  })

  it("inserts -- before a standalone target and never twice", () => {
    expect(withTargetSeparator(["tool", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--dir={target}"])).toEqual(["tool", "--dir={target}"])
  })

  it("substitutes in one pass and never re-expands", () => {
    const context = { target: { id: "t", kind: "path" as const, path: "/tmp/{workDir}" }, workDir: "/work", evidenceDir: "/ev", pluginDir: "/p" }
    expect(substitutePlaceholders("{target}", context)).toBe("/tmp/{workDir}")
    expect(substitutePlaceholders("{workDir}/{pluginDir}", context)).toBe("/work//p")
  })

  it("turns a known placeholder with no value into the empty string, and leaves an unknown name", () => {
    const context = { target: { id: "t", kind: "path" as const, path: "/x" }, workDir: "/w", evidenceDir: "/e", pluginDir: "/p" }
    expect(substitutePlaceholders("{host}", context)).toBe("")
    expect(substitutePlaceholders("{nope}", context)).toBe("{nope}")
  })
})

describe("runner hardening · argv", () => {
  it("inserts -- before a standalone target and never twice", () => {
    expect(withTargetSeparator(["tool", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--", "{target}"])).toEqual(["tool", "--", "{target}"])
    expect(withTargetSeparator(["tool", "--src={target}"])).toEqual(["tool", "--src={target}"])
  })
  it("never re-expands placeholders inside an attacker-controlled target path", async () => {
    const root = tempDir()
    const tricky = path.join(root, "a{workDir}b")
    fs.mkdirSync(tricky)
    const sarifEcho = `const a=process.argv.slice(1);process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:a.join('|')}}]}]}))`
    const plugin = fixture(
      root,
      manifest("echo-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{target}"], parser: "sarif" },
      }),
    )
    const opts = options(root, [plugin])
    opts.target = { id: "tricky", kind: "path", path: tricky }
    const result = await runScan(opts)
    expect(result.findings[0]?.message).toBe(tricky)
  })
  it("substitutes {pluginDir} with the adapter's own directory once", async () => {
    const root = tempDir()
    const sarifEcho = `process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:process.argv[1]}}]}]}))`
    const plugin = fixture(
      root,
      manifest("dir-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{pluginDir}"], parser: "sarif" },
      }),
    )
    const result = await runScan(options(root, [plugin]))
    expect(result.findings[0]?.message).toBe(path.join(root, "plugins", "dir-tool"))
  })
})
