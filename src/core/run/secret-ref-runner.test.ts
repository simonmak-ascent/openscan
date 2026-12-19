/**
 * Secret references through the runner: the child gets the value, the record keeps the reference.
 */
import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { CacheStore } from "../cache.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { runScan } from "../runner.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

/** A command fixture that writes its received argv into the target directory. */
const echo = `const fs=require('node:fs');fs.writeFileSync(process.argv[1]+'/received.txt',process.argv.slice(1).join('|'));process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[]}]}))`

function echoPlugin(root: string, id = "leaky"): RegisteredPlugin {
  return fixture(
    root,
    manifest(id, { command: { argv: ["node", "-e", echo, "{target}"], parser: "sarif" } }),
  )
}

describe("secret references in the runner", () => {
  it("resolves configured args for the child but records only the reference", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const plugin = echoPlugin(root)
    process.env.OPENSCAN_REF_TOKEN = "topsecret-value"
    try {
      const result = await runScan({
        ...options(root, [plugin]),
        target: { id: "t", kind: "path", path: targetPath },
        allowCredentialed: true,
        pluginArgs: { leaky: ["--token", "Bearer {env:OPENSCAN_REF_TOKEN}"] },
      })
      expect(fs.readFileSync(path.join(targetPath, "received.txt"), "utf8")).toBe(
        `${targetPath}|--token|Bearer topsecret-value`,
      )
      const runJson = fs.readFileSync(result.paths.runJson, "utf8")
      expect(runJson).toContain("{env:OPENSCAN_REF_TOKEN}")
      expect(runJson).not.toContain("topsecret-value")
      const events = readTrace(result.paths.tracePath)
      expect(
        events.find((event) => event.event === "exec" && event.plugin === "leaky")?.data.args,
      ).toEqual(["--token", "Bearer {env:OPENSCAN_REF_TOKEN}"])
      expect(events.find((event) => event.event === "secret-arg")?.data).toEqual({
        refs: ["env:OPENSCAN_REF_TOKEN"],
      })
      expect(fs.readFileSync(result.paths.tracePath, "utf8")).not.toContain("topsecret-value")
      expect(
        fs.readFileSync(path.join(result.paths.dir, "leaky", "plugin.log"), "utf8"),
      ).not.toContain("topsecret-value")
    } finally {
      delete process.env.OPENSCAN_REF_TOKEN
    }
  })

  it("fails the plugin with a plugin-error that names the reference, never a value", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const plugin = echoPlugin(root)
    delete process.env.OPENSCAN_REF_ABSENT
    const result = await runScan({
      ...options(root, [plugin]),
      target: { id: "t", kind: "path", path: targetPath },
      allowCredentialed: true,
      pluginArgs: { leaky: ["{env:OPENSCAN_REF_ABSENT}"] },
    })
    const finding = result.findings.find(
      (entry) => entry.plugin === "leaky" && entry.rule === "plugin-error",
    )
    expect(finding?.message).toContain("{env:OPENSCAN_REF_ABSENT}")
  })

  it("never resolves substituted target text, even when it equals a configured reference", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "{env:HOME}")
    fs.mkdirSync(targetPath)
    const plugin = echoPlugin(root)
    const home = process.env.HOME ?? ""
    const result = await runScan({
      ...options(root, [plugin]),
      target: { id: "t", kind: "path", path: targetPath },
      allowCredentialed: true,
      pluginArgs: { leaky: ["{env:HOME}"] },
    })
    expect(result.findings).toHaveLength(0)
    expect(fs.readFileSync(path.join(targetPath, "received.txt"), "utf8")).toBe(
      `${targetPath}|${home}`,
    )
  })

  it("does not cache a plugin whose args carry a reference", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const cacheDir = path.join(root, "cache")
    const counter = path.join(root, "count.txt")
    const script = `const fs=require('node:fs');const f=${JSON.stringify(counter)};fs.writeFileSync(f,String(Number(fs.existsSync(f)?fs.readFileSync(f,'utf8'):0)+1));process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[]}]}))`
    const plugin = fixture(
      root,
      manifest("ref-cache", {
        command: { argv: ["node", "-e", script, "{target}"], parser: "sarif" },
      }),
    )
    process.env.OPENSCAN_REF_TOKEN = "same-value"
    try {
      const cache = new CacheStore(cacheDir)
      const run = () =>
        runScan({
          ...options(root, [plugin]),
          target: { id: "t", kind: "path", path: targetPath },
          allowCredentialed: true,
          pluginArgs: { "ref-cache": ["{env:OPENSCAN_REF_TOKEN}"] },
          cache,
          targetHash: "target",
          manifestHashes: { "ref-cache": "manifest" },
        })
      const first = await run()
      const second = await run()
      expect(fs.readFileSync(counter, "utf8")).toBe("2")
      expect(fs.readdirSync(cacheDir)).toEqual([])
      for (const result of [first, second]) {
        expect(
          readTrace(result.paths.tracePath).some(
            (event) => event.data.name === "plugin:cache-hit",
          ),
        ).toBe(false)
      }
    } finally {
      delete process.env.OPENSCAN_REF_TOKEN
    }
  })

  it("gives a code plugin the raw args and a resolved opt-in copy", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "{env:HOME}")
    fs.mkdirSync(targetPath)
    const dir = path.join(root, "plugins", "code-ref")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, "index.ts"),
      `export default {
  manifest: { schemaVersion: 1, id: "code-ref", name: "Code", version: "1.0.0", description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx: any) => {
    const fs = await import("node:fs")
    const seen = await ctx.exec("node", ["-e", "console.log(process.argv.slice(1).join('|'))", String(ctx.target.path), ...ctx.resolvedArgs])
    fs.writeFileSync(String(ctx.target.path) + "/code.txt", JSON.stringify({ raw: ctx.args, resolved: ctx.resolvedArgs, child: seen.stdout.trim() }))
    return []
  },
}\n`,
    )
    const value = manifest("code-ref", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    process.env.OPENSCAN_REF_TOKEN = "code-secret"
    try {
      const result = await runScan({
        ...options(root, [plugin]),
        target: { id: "t", kind: "path", path: targetPath },
        allowCredentialed: true,
        pluginArgs: { "code-ref": ["{env:OPENSCAN_REF_TOKEN}"] },
      })
      const traceText = fs.readFileSync(result.paths.tracePath, "utf8")
      expect(traceText).not.toContain("code-secret")
      expect(traceText).toContain('"secret-arg"')
      const record = JSON.parse(fs.readFileSync(path.join(targetPath, "code.txt"), "utf8")) as {
        raw: string[]
        resolved: string[]
        child: string
      }
      expect(record.raw).toEqual(["{env:OPENSCAN_REF_TOKEN}"])
      expect(record.resolved).toEqual(["code-secret"])
      expect(record.child.split("|")).toEqual([targetPath, "code-secret"])
    } finally {
      delete process.env.OPENSCAN_REF_TOKEN
    }
  })

  it("passes a transformed argument literally: only resolvedArgs is resolved", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const dir = path.join(root, "plugins", "code-transform")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, "index.ts"),
      `export default {
  manifest: { schemaVersion: 1, id: "code-transform", name: "Code", version: "1.0.0", description: "demo", kind: "code", capabilities: ["lab"], targets: ["path"], entry: "./index.ts" },
  run: async (ctx: any) => {
    const fs = await import("node:fs")
    const transformed = "prefix:" + ctx.args[0]
    const seen = await ctx.exec("node", ["-e", "console.log(process.argv[1])", transformed])
    fs.writeFileSync(String(ctx.target.path) + "/transform.txt", JSON.stringify({ transformed, child: seen.stdout.trim(), resolvedArgs: ctx.resolvedArgs }))
    return []
  },
}\n`,
    )
    const value = manifest("code-transform", { kind: "code", entry: "./index.ts", command: undefined })
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(value))
    const plugin: RegisteredPlugin = { manifest: value, dir, state: "available", missingBinaries: [] }
    process.env.OPENSCAN_REF_TOKEN = "transform-secret"
    try {
      await runScan({
        ...options(root, [plugin]),
        target: { id: "t", kind: "path", path: targetPath },
        allowCredentialed: true,
        pluginArgs: { "code-transform": ["{env:OPENSCAN_REF_TOKEN}"] },
      })
      const record = JSON.parse(fs.readFileSync(path.join(targetPath, "transform.txt"), "utf8")) as {
        transformed: string
        child: string
        resolvedArgs: string[]
      }
      expect(record.transformed).toBe("prefix:{env:OPENSCAN_REF_TOKEN}")
      expect(record.child).toBe("prefix:{env:OPENSCAN_REF_TOKEN}")
      expect(record.resolvedArgs).toEqual(["transform-secret"])
    } finally {
      delete process.env.OPENSCAN_REF_TOKEN
    }
  })

  it("refuses to resolve a reference without credentialed consent", async () => {
    const root = tempDir()
    const targetPath = path.join(root, "target")
    fs.mkdirSync(targetPath)
    const plugin = echoPlugin(root)
    process.env.OPENSCAN_REF_TOKEN = "consent-secret"
    try {
      const result = await runScan({
        ...options(root, [plugin]),
        target: { id: "t", kind: "path", path: targetPath },
        pluginArgs: { leaky: ["{env:OPENSCAN_REF_TOKEN}"] },
      })
      const finding = result.findings.find((entry) => entry.rule === "plugin-error")
      expect(finding?.message).toContain("--allow-credentialed")
      expect(finding?.message).not.toContain("consent-secret")
    } finally {
      delete process.env.OPENSCAN_REF_TOKEN
    }
  })
})
