import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { PluginManifest } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { assertJsonDepth } from "../parsers/index.ts"
import { runScan, withTargetSeparator } from "../runner.ts"
import { preflightPathTarget } from "./preflight.ts"
import { loadScope } from "../scope.ts"
import { readTrace } from "../trace.ts"
import { cleanup, fixture, manifest, options, sarifWithOneResult, tempDir } from "./test-helpers.ts"

afterEach(cleanup)

describe("runner hardening · preflight", () => {


















  it("refuses a symlink that escapes the target root", () => {
    const root = tempDir()
    const outside = tempDir()
    fs.writeFileSync(path.join(outside, "secret.txt"), "x")
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "escape.txt"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "escape.txt"))
    fs.writeFileSync(path.join(root, "inside.txt"), "y")
    fs.symlinkSync(path.join(root, "inside.txt"), path.join(root, "inside-link.txt"))
    expect(() => preflightPathTarget(root)).not.toThrow()
  })
  it("rejects a hostile target name", () => {
    const hostile = path.join(tempDir(), "-rf")
    fs.mkdirSync(hostile)
    expect(() => preflightPathTarget(hostile)).toThrow(/hostile target name/)
  })
  it("refuses an escaping symlink inside node_modules and only allows the ancestor workspace store", () => {
    const workspace = tempDir()
    fs.writeFileSync(path.join(workspace, "pnpm-workspace.yaml"), "packages:\n  - targets/*\n")
    const root = path.join(workspace, "targets", "demo")
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true })
    const outside = tempDir()
    fs.writeFileSync(path.join(outside, "secret.txt"), "s")
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "node_modules", "evil"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "node_modules", "evil"))
    // An unrelated node_modules outside the workspace is still an escape.
    const externalStore = path.join(outside, "node_modules", "pkg")
    fs.mkdirSync(externalStore, { recursive: true })
    fs.symlinkSync(externalStore, path.join(root, "node_modules", "pkg"))
    expect(() => preflightPathTarget(root)).toThrow(/symlink escapes/)
    fs.rmSync(path.join(root, "node_modules", "pkg"))
    const workspaceStore = path.join(workspace, "node_modules", ".pnpm", "pkg", "node_modules", "pkg")
    fs.mkdirSync(workspaceStore, { recursive: true })
    fs.symlinkSync(workspaceStore, path.join(root, "node_modules", "pkg"))
    expect(() => preflightPathTarget(root)).not.toThrow()
  })
  it("fails closed when the target-owned walk exceeds its limit", () => {
    const root = tempDir()
    for (const name of ["a", "b", "c"]) fs.writeFileSync(path.join(root, name), "x")
    expect(() => preflightPathTarget(root, 2)).toThrow(/too large to preflight/)
  })
  it("accepts a regular file as a path target", async () => {
    const root = tempDir()
    const file = path.join(root, "Cargo.lock")
    fs.writeFileSync(file, "version = 3\n")
    const sarifEcho = `process.stdout.write(JSON.stringify({version:'2.1.0',runs:[{tool:{driver:{name:'x',rules:[]}},results:[{ruleId:'r',level:'note',message:{text:process.argv[1]}}]}]}))`
    const plugin = fixture(
      root,
      manifest("file-tool", {
        command: { argv: ["node", "-e", sarifEcho, "{target}"], parser: "sarif" },
      }),
    )
    const opts = options(root, [plugin])
    opts.target = { id: "file", kind: "path", path: file }
    const result = await runScan(opts)
    expect(result.findings[0]?.message).toBe(file)
  })
})
