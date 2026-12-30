import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { Target } from "../core/plugin.ts"
import type { RegisteredPlugin } from "../core/registry.ts"
import { OpenscanConfigSchema } from "../core/schema.ts"
import { attackPluginArgs, dastPluginArgs, referencePreflight } from "./plugin-args.ts"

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

function writeSpec(root: string, name: string, overrides: Record<string, unknown> = {}): string {
  const spec = {
    schemaVersion: 1,
    name: "probe",
    request: { method: "GET", url: "http://127.0.0.1:8080/probe?q=§a§" },
    payloads: { a: ["1"] },
    mode: "pitchfork",
    ...overrides,
  }
  const file = path.join(root, name)
  fs.writeFileSync(file, JSON.stringify(spec))
  return file
}

const attackTarget = (url = "http://127.0.0.1:8080/x"): Target => ({ id: "t", kind: "url", url })

describe("attack plugin args", () => {
  it("refuses a bare flag, a non-URL target and a run without the attack plugin", () => {
    const root = tempRoot()
    expect(attackPluginArgs({}, [plugin("attack")], root, "true", false, attackTarget()).error).toBe(
      "--attack-spec needs a file",
    )
    const pathTarget: Target = { id: "t", kind: "path", path: root }
    expect(attackPluginArgs({}, [plugin("attack")], root, "spec.json", false, pathTarget).error).toContain(
      "needs a URL target",
    )
    expect(attackPluginArgs({}, [plugin("nuclei")], root, "spec.json", false, attackTarget()).error).toContain(
      "attack plugin enabled",
    )
  })

  it("resolves the flag path against the root, prepends it and returns the template URL", () => {
    const root = tempRoot()
    writeSpec(root, "spec.json")
    const result = attackPluginArgs({ attack: ["extra"] }, [plugin("attack")], root, "spec.json", false, attackTarget())
    expect(result.error).toBeUndefined()
    expect(result.args.attack).toEqual([path.join(root, "spec.json"), "extra"])
    expect(result.templateUrl).toBe("http://127.0.0.1:8080/probe?q=§a§")
  })

  it("validates a config/policy supplied spec too, including its origin", () => {
    const root = tempRoot()
    writeSpec(root, "spec.json")
    const ok = attackPluginArgs({ attack: ["spec.json"] }, [plugin("attack")], root, undefined, false, attackTarget())
    expect(ok.error).toBeUndefined()
    expect(ok.args.attack).toEqual(["spec.json"])
    expect(ok.templateUrl).toBe("http://127.0.0.1:8080/probe?q=§a§")

    writeSpec(root, "other.json", { request: { method: "GET", url: "http://127.0.0.1:1/probe?q=§a§" } })
    const mismatch = attackPluginArgs({ attack: ["other.json"] }, [plugin("attack")], root, undefined, false, attackTarget())
    expect(mismatch.error).toContain("does not match target origin")
  })

  it("requires a spec, loads it and refuses a bad one", () => {
    const root = tempRoot()
    expect(attackPluginArgs({}, [plugin("attack")], root, undefined, false, attackTarget()).error).toContain(
      "needs a spec",
    )
    expect(attackPluginArgs({}, [plugin("attack")], root, "absent.json", false, attackTarget()).error).toContain(
      "not found",
    )
    fs.writeFileSync(path.join(root, "bad.json"), "{not json")
    expect(attackPluginArgs({}, [plugin("attack")], root, "bad.json", false, attackTarget()).error).toContain(
      "not valid JSON",
    )
    expect(attackPluginArgs({}, [plugin("nuclei")], root, undefined, false, attackTarget())).toEqual({ args: {} })
  })

  it("gates payload references on credentialed consent and their availability", () => {
    const root = tempRoot()
    writeSpec(root, "ref.json", {
      request: { method: "GET", url: "http://127.0.0.1:8080/probe", headers: { "x-token": "§a§" } },
      payloads: { a: ["{env:ATTACK_PREFLIGHT_TOKEN}"] },
    })
    delete process.env.ATTACK_PREFLIGHT_TOKEN
    try {
      expect(attackPluginArgs({}, [plugin("attack")], root, "ref.json", false, attackTarget()).error).toContain(
        "--allow-credentialed",
      )
      expect(attackPluginArgs({}, [plugin("attack")], root, "ref.json", true, attackTarget()).error).toContain(
        "{env:ATTACK_PREFLIGHT_TOKEN}",
      )
      process.env.ATTACK_PREFLIGHT_TOKEN = "tok"
      expect(attackPluginArgs({}, [plugin("attack")], root, "ref.json", true, attackTarget()).error).toBeUndefined()
    } finally {
      delete process.env.ATTACK_PREFLIGHT_TOKEN
    }
  })

  it("refuses an origin mismatch and an over-cap plan before any run", () => {
    const root = tempRoot()
    writeSpec(root, "spec.json")
    const mismatch = attackPluginArgs({}, [plugin("attack")], root, "spec.json", false, attackTarget("http://127.0.0.1:9090/x"))
    expect(mismatch.error).toContain("does not match target origin")

    writeSpec(root, "huge.json", {
      request: { method: "GET", url: "http://127.0.0.1:8080/probe?a=§a§&b=§b§" },
      payloads: {
        a: Array.from({ length: 101 }, (_, i) => `a${i}`),
        b: Array.from({ length: 101 }, (_, i) => `b${i}`),
      },
      mode: "cluster-bomb",
    })
    const huge = attackPluginArgs({}, [plugin("attack")], root, "huge.json", false, attackTarget())
    expect(huge.error).toContain("exceeds 10000 requests")
  })
})

describe("attack authz preflight", () => {
  function authzSpec(root: string, headers: Record<string, string>, name = "authz.json"): void {
    fs.writeFileSync(
      path.join(root, name),
      JSON.stringify({
        schemaVersion: 1,
        name: "authz probe",
        request: { method: "GET", url: "http://127.0.0.1:8080/probe?q=§q§", headers: { "x-role": "admin" } },
        payloads: { q: ["1"] },
        mode: "pitchfork",
        match: { status: [200] },
        authz: { headers },
      }),
    )
  }

  it("gates authz header references on credentialed consent and availability", () => {
    const root = tempRoot()
    authzSpec(root, { Authorization: "Bearer {env:AUTHZ_PREFLIGHT_TOKEN}" })
    delete process.env.AUTHZ_PREFLIGHT_TOKEN
    try {
      expect(attackPluginArgs({}, [plugin("attack")], root, "authz.json", false, attackTarget()).error).toContain(
        "--allow-credentialed",
      )
      expect(attackPluginArgs({}, [plugin("attack")], root, "authz.json", true, attackTarget()).error).toContain(
        "{env:AUTHZ_PREFLIGHT_TOKEN}",
      )
      process.env.AUTHZ_PREFLIGHT_TOKEN = "tok"
      expect(attackPluginArgs({}, [plugin("attack")], root, "authz.json", true, attackTarget()).error).toBeUndefined()
    } finally {
      delete process.env.AUTHZ_PREFLIGHT_TOKEN
    }
  })

  it("refuses a malformed authz block at spec load", () => {
    const root = tempRoot()
    authzSpec(root, { Host: "x" })
    const result = attackPluginArgs({}, [plugin("attack")], root, "authz.json", true, attackTarget())
    expect(result.error).toBeTruthy()
  })
})
