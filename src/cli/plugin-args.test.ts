import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { RegisteredPlugin } from "../core/registry.ts"
import { OpenscanConfigSchema } from "../core/schema.ts"
import { dastPluginArgs, referencePreflight } from "./plugin-args.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-plugin-args-"))
  scratch.push(dir)
  return dir
}

function plugin(id: string, state: RegisteredPlugin["state"] = "available"): RegisteredPlugin {
  return {
    manifest: {
      schemaVersion: 1,
      id,
      name: id,
      version: "1.0.0",
      description: "fixture",
      kind: "command",
      capabilities: ["dast"],
      targets: ["url"],
      command: { argv: ["true"], parser: "sarif" },
    },
    dir: "/tmp",
    state,
    missingBinaries: [],
  }
}

function config(raw: unknown) {
  const parsed = OpenscanConfigSchema.safeParse(raw)
  if (!parsed.success) throw parsed.error
  return parsed.data
}

describe("DAST plugin args", () => {
  it("injects a ZAP context and user, with the default user and an explicit -n winning", () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "zap-context.xml"), "<context/>")
    const runnable = [plugin("zap-baseline"), plugin("zap-full")]
    const injected = dastPluginArgs(config({ dast: { zap: { contextFile: "zap-context.xml" } } }), runnable, root, undefined)
    expect(injected.error).toBeUndefined()
    const context = path.join(root, "zap-context.xml")
    expect(injected.args["zap-baseline"]).toEqual(["-n", context, "-U", "openscan"])
    expect(injected.args["zap-full"]).toEqual(["-n", context, "-U", "openscan"])

    const explicit = dastPluginArgs(
      config({ dast: { zap: { contextFile: "zap-context.xml", user: "scan-user" } }, plugins: { args: { "zap-baseline": ["-n", "own.xml"] } } }),
      runnable,
      root,
      undefined,
    )
    expect(explicit.args["zap-baseline"]).toEqual(["-n", "own.xml", "-U", "scan-user"])
    expect(explicit.args["zap-full"]).toEqual(["-n", context, "-U", "scan-user"])
  })

  it("refuses a missing ZAP context file", () => {
    const root = tempRoot()
    const result = dastPluginArgs(config({ dast: { zap: { contextFile: "absent.xml" } } }), [plugin("zap-baseline")], root, undefined)
    expect(result.error).toContain("not found")
  })

  it("puts the API spec first for schemathesis and refuses it otherwise", () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "openapi.json"), "{}")
    const ok = dastPluginArgs(config({}), [plugin("schemathesis")], root, "openapi.json")
    expect(ok.args.schemathesis).toEqual(["openapi.json"])
    const noPlugin = dastPluginArgs(config({}), [plugin("nuclei")], root, "openapi.json")
    expect(noPlugin.error).toContain("schemathesis")
    const noFile = dastPluginArgs(config({}), [plugin("schemathesis")], root, "absent.json")
    expect(noFile.error).toContain("not found")
  })
})

describe("reference preflight", () => {
  it("requires credentialed consent, then a resolvable reference", () => {
    const root = tempRoot()
    delete process.env.OPENSCAN_PREFLIGHT_TOKEN
    try {
      expect(referencePreflight({ demo: ["{env:OPENSCAN_PREFLIGHT_TOKEN}"] }, [plugin("demo")], root, false)).toContain(
        "--allow-credentialed",
      )
      expect(referencePreflight({ demo: ["{env:OPENSCAN_PREFLIGHT_TOKEN}"] }, [plugin("demo")], root, true)).toContain(
        "{env:OPENSCAN_PREFLIGHT_TOKEN}",
      )
      process.env.OPENSCAN_PREFLIGHT_TOKEN = "value"
      expect(referencePreflight({ demo: ["{env:OPENSCAN_PREFLIGHT_TOKEN}"] }, [plugin("demo")], root, true)).toBeUndefined()
    } finally {
      delete process.env.OPENSCAN_PREFLIGHT_TOKEN
    }
  })

  it("skips plugins this run will not execute", () => {
    const root = tempRoot()
    delete process.env.OPENSCAN_PREFLIGHT_TOKEN
    expect(
      referencePreflight({ demo: ["{env:OPENSCAN_PREFLIGHT_TOKEN}"] }, [plugin("demo", "disabled")], root, true),
    ).toBeUndefined()
    expect(referencePreflight({ demo: ["{env:OPENSCAN_PREFLIGHT_TOKEN}"] }, [], root, true)).toBeUndefined()
  })
})
