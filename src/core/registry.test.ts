import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { loadConfig } from "./config.ts"
import {
  RegistryError,
  binaryAvailable,
  buildRegistry,
  discoverManifests,
  registryFromConfig,
  resolvePluginDirs,
} from "./registry.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-registry-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function commandManifest(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.0.0",
    description: `Fixture ${id}.`,
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    command: { argv: [id, "{target}"], parser: "sarif" },
    ...extra,
  }
}

function pluginDir(root: string, dirName: string, manifest: Record<string, unknown>): string {
  const dir = path.join(root, dirName)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(manifest))
  return dir
}

describe("discoverManifests", () => {
  it("finds every plugin.json under each directory, in stable order", () => {
    const root = tempDir()
    pluginDir(root, "b-tool", commandManifest("b-tool"))
    pluginDir(root, "a-tool", commandManifest("a-tool"))
    fs.mkdirSync(path.join(root, "not-a-plugin"))
    const found = discoverManifests([root, path.join(root, "missing")])
    expect(found.map((item) => item.manifest.id)).toEqual(["a-tool", "b-tool"])
  })
})

describe("buildRegistry", () => {
  it("marks enabled plugins with present binaries available", () => {
    const root = tempDir()
    pluginDir(root, "node-tool", commandManifest("node-tool", { requires: { binaries: ["node"] } }))
    const registry = buildRegistry({ dirs: [root], enable: ["node-tool"], disable: [] })
    expect(registry.runnable().map((plugin) => plugin.manifest.id)).toEqual(["node-tool"])
    expect(registry.byId("node-tool")?.missingBinaries).toEqual([])
  })

  it("marks a missing binary unavailable and names it", () => {
    const root = tempDir()
    pluginDir(
      root,
      "ghost-tool",
      commandManifest("ghost-tool", { requires: { binaries: ["definitely-not-a-binary-xyz"] } }),
    )
    const registry = buildRegistry({ dirs: [root], enable: ["ghost-tool"], disable: [] })
    const plugin = registry.byId("ghost-tool")
    expect(plugin?.state).toBe("unavailable")
    expect(plugin?.missingBinaries).toEqual(["definitely-not-a-binary-xyz"])
    expect(registry.runnable()).toEqual([])
  })

  it("never enables a plugin that is absent from enable or named in disable", () => {
    const root = tempDir()
    pluginDir(root, "tool-a", commandManifest("tool-a"))
    pluginDir(root, "tool-b", commandManifest("tool-b"))
    expect(buildRegistry({ dirs: [root], enable: [], disable: [] }).byId("tool-a")?.state).toBe(
      "disabled",
    )
    expect(
      buildRegistry({ dirs: [root], enable: ["tool-a"], disable: ["tool-a"] }).byId("tool-a")?.state,
    ).toBe("disabled")
  })

  it("refuses a duplicate id unless plugins.override names the winner", () => {
    const first = tempDir()
    const second = tempDir()
    pluginDir(first, "same", commandManifest("same"))
    const winner = pluginDir(second, "same", commandManifest("same"))
    expect(() => buildRegistry({ dirs: [first, second], enable: [], disable: [] })).toThrow(
      RegistryError,
    )
    const registry = buildRegistry({
      dirs: [first, second],
      enable: [],
      disable: [],
      override: { same: winner },
    })
    expect(registry.byId("same")?.dir).toBe(winner)
  })

  it("refuses an unknown schemaVersion, naming the plugin and the supported version", () => {
    const root = tempDir()
    pluginDir(root, "future", commandManifest("future", { schemaVersion: 2 }))
    expect(() => buildRegistry({ dirs: [root], enable: [], disable: [] })).toThrow(
      /future.*schemaVersion 2.*supports exactly 1/s,
    )
  })

  it("marks a code plugin whose entry is missing unavailable", () => {
    const root = tempDir()
    pluginDir(root, "code-tool", {
      schemaVersion: 1,
      id: "code-tool",
      name: "Code tool",
      version: "1.0.0",
      description: "Code fixture.",
      kind: "code",
      capabilities: ["lab"],
      targets: ["path"],
      entry: "./index.ts",
    })
    const plugin = buildRegistry({ dirs: [root], enable: ["code-tool"], disable: [] }).byId(
      "code-tool",
    )
    expect(plugin?.state).toBe("unavailable")
    expect(plugin?.missingEntry).toMatch(/index\.ts$/)
  })
})

describe("resolvePluginDirs", () => {
  it("treats the compiled dist/plugins and its source sibling as the same bundled plugins", () => {
    const base = path.join(os.tmpdir(), "ws")
    expect(resolvePluginDirs([path.join(base, "plugins")], path.join(base, "dist", "plugins"))).toEqual([
      path.join(base, "plugins"),
    ])
    expect(resolvePluginDirs([path.join(base, "plugins")], path.join(base, "plugins"))).toEqual([
      path.join(base, "plugins"),
    ])
    expect(
      resolvePluginDirs([path.join(base, "proj", "plugins")], path.join(base, "dist", "plugins")),
    ).toEqual([path.join(base, "dist", "plugins"), path.join(base, "proj", "plugins")])
  })
})

describe("registryFromConfig", () => {
  it("keeps the bundled plugins when a project has its own plugins directory", () => {
    const root = tempDir()
    pluginDir(root, "my-plugin", commandManifest("my-plugin"))
    const loaded = loadConfig(root)
    loaded.config.plugins.enable = ["semgrep", "my-plugin"]
    const registry = registryFromConfig(loaded)
    expect(registry.byId("semgrep")).toBeDefined()
    expect(registry.byId("my-plugin")?.state).not.toBe("disabled")
  })
})

describe("binaryAvailable", () => {
  it("finds node on PATH and nothing for a bogus name", () => {
    expect(binaryAvailable("node")).toBe(true)
    expect(binaryAvailable("definitely-not-a-binary-xyz")).toBe(false)
  })
})

describe("built-in manifests", () => {
  it("declare the secrets capability whenever their command scans for secrets", () => {
    const dir = path.join(import.meta.dirname, "..", "..", "plugins")
    const offenders: string[] = []
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name, "plugin.json")
      if (!fs.existsSync(file)) continue
      const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as {
        id: string
        capabilities: string[]
        command?: { argv: string[] }
      }
      const argv = (manifest.command?.argv ?? []).join(" ")
      if (/secret/i.test(argv) && !manifest.capabilities.includes("secrets")) offenders.push(manifest.id)
    }
    expect(offenders).toEqual([])
  })
})
