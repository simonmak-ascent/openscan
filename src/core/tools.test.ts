import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

import type { RegisteredPlugin } from "./registry.ts"
import { PluginManifestSchema } from "./schema.ts"
import {
  buildToolInventory,
  clearProbeCache,
  parseProbeVersion,
  probeArgs,
  probeCacheStats,
  probeEnv,
  probeVersion,
  resolveToolVersion,
} from "./tools.ts"

function plugin(id: string, extra: Record<string, unknown> = {}): RegisteredPlugin {
  const manifest = PluginManifestSchema.parse({
    schemaVersion: 1,
    id,
    name: `Tool ${id}`,
    version: "1.0.0",
    description: `What ${id} does.`,
    kind: "command",
    capabilities: ["sast"],
    targets: ["path"],
    command: { argv: [id, "{target}"], parser: "sarif" },
    ...extra,
  })
  return { manifest, dir: `/tmp/${id}`, state: "available", missingBinaries: [] }
}

describe("resolveToolVersion", () => {
  it("uses the probe when the binary is present", () => {
    expect(resolveToolVersion("node", "1.0.0", () => "v24.0.0")).toEqual({
      version: "v24.0.0",
      versionSource: "binary",
    })
  })

  it("never probes an absent binary and falls back to the manifest version", () => {
    let calls = 0
    const result = resolveToolVersion("definitely-not-a-binary-xyz", "1.0.0", () => {
      calls += 1
      return "should not happen"
    })
    expect(result).toEqual({ version: "1.0.0", versionSource: "manifest" })
    expect(calls).toBe(0)
  })

  it("falls back when the probe fails", () => {
    expect(resolveToolVersion("node", "1.0.0", () => undefined)).toEqual({
      version: "1.0.0",
      versionSource: "manifest",
    })
    expect(resolveToolVersion(undefined, "1.0.0")).toEqual({
      version: "1.0.0",
      versionSource: "manifest",
    })
  })
})

describe("buildToolInventory", () => {
  it("is sorted by id and carries links, capabilities and valueAdd", () => {
    const inventory = buildToolInventory(
      [
        plugin("z-tool", {
          links: { homepage: "https://z.test", license: "MIT" },
          valueAdd: "adds z",
          install: { hint: "install z", url: "https://z.test/install" },
        }),
        plugin("a-tool"),
      ],
      () => undefined,
    )
    expect(inventory.map((tool) => tool.id)).toEqual(["a-tool", "z-tool"])
    expect(inventory[1]).toMatchObject({
      homepage: "https://z.test",
      license: "MIT",
      valueAdd: "adds z",
      installUrl: "https://z.test/install",
      capabilities: ["sast"],
      versionSource: "manifest",
    })
    // No links → the fields are omitted, never empty strings.
    expect(inventory[0]?.homepage).toBeUndefined()
    expect(inventory[0]?.valueAdd).toBe("What a-tool does.")
  })
})

describe("built-in plugin manifests", () => {
  const pluginsDir = path.resolve(import.meta.dirname, "..", "..", "plugins")
  // `plugins/_lib` is shared code, not a plugin: only directories with a manifest count.
  const dirs = fs
    .readdirSync(pluginsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(pluginsDir, name, "plugin.json")))

  it("all sixty-three built-ins carry an https homepage and a non-empty valueAdd", () => {
    expect(dirs).toHaveLength(63)
    for (const dir of dirs) {
      const manifest = PluginManifestSchema.parse(
        JSON.parse(fs.readFileSync(path.join(pluginsDir, dir, "plugin.json"), "utf8")),
      )
      expect(manifest.links?.homepage, `${dir} homepage`).toMatch(/^https:\/\//)
      expect(manifest.valueAdd?.length ?? 0, `${dir} valueAdd`).toBeGreaterThan(0)
      if (dir !== "lab") {
        expect(manifest.links?.license, `${dir} license`).toBeTruthy()
        expect(manifest.links?.repository, `${dir} repository`).toMatch(/^https:\/\//)
      }
    }
  })

  it("keeps the tool catalogue's pie in step with the manifests and the default-enable list", () => {
    // The pie in docs/tools.md is the one hand-maintained count: derive it here so a new
    // adapter cannot land with stale numbers (the drift this assertion exists to stop).
    const kinds = dirs.map((dir) => {
      const manifest = PluginManifestSchema.parse(
        JSON.parse(fs.readFileSync(path.join(pluginsDir, dir, "plugin.json"), "utf8")),
      )
      return { dir, kind: manifest.kind }
    })
    const command = kinds.filter((entry) => entry.kind === "command").map((entry) => entry.dir)
    const config = JSON.parse(
      fs.readFileSync(path.resolve(pluginsDir, "..", "openscan.config.json"), "utf8"),
    ) as { plugins: { enable: string[] } }
    const enabledCommand = config.plugins.enable.filter((id) => command.includes(id))
    const pie = fs.readFileSync(
      path.resolve(pluginsDir, "..", "docs", "tools.md"),
      "utf8",
    )
    const optIn = Number(/^\s*"opt-in" : (\d+)$/m.exec(pie)?.[1])
    const defaultEnabled = Number(/^\s*"default-enabled" : (\d+)$/m.exec(pie)?.[1])
    const pieTotal = Number(/^\s*title Command adapters: .*\((\d+)\)$/m.exec(pie)?.[1])
    expect(defaultEnabled, "pie default-enabled").toBe(enabledCommand.length)
    expect(optIn, "pie opt-in").toBe(command.length - enabledCommand.length)
    expect(pieTotal, "pie total").toBe(command.length)
  })
})

describe("version probe parsing", () => {
  it("strips ANSI escapes and skips banner or non-version lines", () => {
    expect(parseProbeVersion("\u001b[1mCycloneDX Generator 13.10.1\u001b[0m\n", "")).toBe(
      "CycloneDX Generator 13.10.1",
    )
    expect(parseProbeVersion("\u001b]0;title\u0007tool 2.4.6\n", "")).toBe("tool 2.4.6")
    expect(parseProbeVersion("\u001b]0;title\u001b\\tool 2.4.6\n", "")).toBe("tool 2.4.6")
    expect(
      parseProbeVersion("\n   __   __\n   / /_  ...\n[INF] Current Version: v1.13.1\n", ""),
    ).toBe("[INF] Current Version: v1.13.1")
    expect(parseProbeVersion("usage: tool [options]\n", "")).toBeUndefined()
    expect(parseProbeVersion("", "")).toBeUndefined()
  })

  it("searches stdout before stderr and finds a stderr-only version", () => {
    expect(parseProbeVersion("1.2.3\n", "2.0.0\n")).toBe("1.2.3")
    expect(parseProbeVersion("", "banner\n[INF] Current version: v1.9.0\n")).toBe(
      "[INF] Current version: v1.9.0",
    )
  })

  it("caps the returned line at 120 characters", () => {
    expect(parseProbeVersion(`${"x".repeat(200)} 1.2.3`, "")?.length).toBe(120)
  })
})

describe("version probe argv and environment", () => {
  it("uses the per-binary version flag and defaults to --version", () => {
    expect(probeArgs("ffuf")).toEqual(["-V"])
    expect(probeArgs("kics")).toEqual(["version"])
    expect(probeArgs("kubescape")).toEqual(["version"])
    expect(probeArgs("kube-score")).toEqual(["version"])
    expect(probeArgs("kubeconform")).toEqual(["-v"])
    expect(probeArgs("naabu")).toEqual(["-version"])
    expect(probeArgs("nikto")).toEqual(["-Version"])
    expect(probeArgs("semgrep")).toEqual(["--version"])
  })

  it("runs with the runner allowlist, HOME, the semgrep opt-out and no planted secrets", () => {
    const planted = "OPENSCAN_PROBE_TEST_TOKEN"
    process.env[planted] = "secret"
    try {
      const env = probeEnv()
      expect(env.PATH).toBe(process.env.PATH)
      if (process.env.HOME !== undefined) expect(env.HOME).toBe(process.env.HOME)
      expect(env.DO_NOT_TRACK).toBe("1")
      expect(env.SEMGREP_ENABLE_VERSION_CHECK).toBe("0")
      expect(env[planted]).toBeUndefined()
    } finally {
      delete process.env[planted]
    }
  })
})

describe("version probe spawn", () => {
  it.skipIf(process.platform === "win32")("uses the override flag and searches stderr", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-probe-"))
    const previousPath = process.env.PATH
    try {
      const ffuf = path.join(dir, "ffuf")
      fs.writeFileSync(
        ffuf,
        '#!/bin/sh\nif [ "$1" = "-V" ]; then echo "ffuf version: 2.3.0"; exit 0; fi\necho "flag provided but not defined: -version" >&2\nexit 2\n',
      )
      fs.chmodSync(ffuf, 0o755)
      const bannerTool = path.join(dir, "openscan-banner-tool")
      fs.writeFileSync(
        bannerTool,
        '#!/bin/sh\necho "   __  __ banner" >&2\necho "" >&2\necho "banner tool 9.8.7" >&2\n',
      )
      fs.chmodSync(bannerTool, 0o755)
      process.env.PATH = `${dir}${path.delimiter}${previousPath ?? ""}`
      clearProbeCache()
      expect(probeVersion("ffuf")).toBe("ffuf version: 2.3.0")
      expect(probeVersion("openscan-banner-tool")).toBe("banner tool 9.8.7")
    } finally {
      process.env.PATH = previousPath
      clearProbeCache()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("probe memo", () => {
  it("caches the default probe per binary and counts hits and misses", () => {
    clearProbeCache()
    const plugins = [
      plugin("a", { requires: { binaries: ["node"] } }),
      plugin("b", { requires: { binaries: ["node"] } }),
    ]
    buildToolInventory(plugins)
    buildToolInventory(plugins)
    const stats = probeCacheStats()
    expect(stats.misses).toBe(1)
    expect(stats.hits).toBe(3)
  })
})
