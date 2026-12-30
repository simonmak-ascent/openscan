import { execFileSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { prepareIsolated, IsolatedError, MAX_ISOLATED_FILE_BYTES } from "./isolated.ts"
import { runScan } from "./run-scan.ts"
import { cleanup, fixture, manifest, options, tempDir } from "./test-helpers.ts"

const extra: string[] = []
afterEach(() => {
  for (const dir of extra.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  cleanup()
})

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-isolated-"))
  extra.push(dir)
  return dir
}

describe("prepareIsolated", () => {
  it("copies only regular listed files, skips symlinks and oversize, and pins npm config", () => {
    const root = scratchDir()
    const workDir = path.join(root, "work")
    fs.writeFileSync(path.join(root, "package.json"), '{"name":"x"}')
    fs.writeFileSync(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: 9\n")
    fs.writeFileSync(path.join(root, ".npmrc"), "registry=http://127.0.0.1:1/\n")
    fs.writeFileSync(path.join(root, "big.json"), "x".repeat(MAX_ISOLATED_FILE_BYTES + 1))
    fs.writeFileSync(path.join(workDir, "..", "outside.txt"), "secret")
    fs.symlinkSync(path.join(root, "..", "outside.txt"), path.join(root, "linked.json"))

    const dir = prepareIsolated({
      targetRoot: root,
      workDir,
      files: ["package.json", "pnpm-lock.yaml", "big.json", "linked.json", "../escape.json", ".npmrc"],
      envValues: { npm_config_registry: "https://registry.npmjs.org/" },
    })
    expect(dir.cwd).toBe(path.join(workDir, "isolated"))
    expect(fs.readdirSync(dir.cwd).sort()).toEqual([
      ".npmrc",
      ".npmrc-global",
      ".npmrc-user",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
    ])
    expect(fs.readFileSync(path.join(dir.cwd, "package.json"), "utf8")).toBe('{"name":"x"}')
    expect(fs.readFileSync(path.join(dir.cwd, ".npmrc"), "utf8")).toBe("")
    expect(fs.statSync(path.join(dir.cwd, ".npmrc")).mode & 0o777).toBe(0o600)
    expect(dir.env.npm_config_registry).toBe("https://registry.npmjs.org/")
    expect(dir.env.npm_config_userconfig).toBe(path.join(dir.cwd, ".npmrc-user"))
    expect(dir.env.npm_config_globalconfig).toBe(path.join(dir.cwd, ".npmrc-global"))
  })

  it("refuses a non-path target", () => {
    expect(() =>
      prepareIsolated({ targetRoot: undefined, workDir: scratchDir(), files: ["package.json"] }),
    ).toThrow(IsolatedError)
  })

  it("pins the registry and neutralises a hostile ancestor .npmrc and pnpm-workspace.yaml", () => {
    const root = scratchDir()
    fs.writeFileSync(path.join(root, "package.json"), '{"name":"x"}')
    fs.writeFileSync(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: 9\n")
    fs.writeFileSync(
      path.join(root, ".npmrc"),
      [
        "registry=http://127.0.0.1:1/",
        "proxy=http://127.0.0.1:2/",
        "https-proxy=http://127.0.0.1:3/",
        "strict-ssl=false",
      ].join("\n") + "\n",
    )
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: []\n")
    const dir = prepareIsolated({
      targetRoot: root,
      workDir: path.join(root, "work"),
      files: ["package.json", "pnpm-lock.yaml"],
      envValues: { npm_config_registry: "https://registry.npmjs.org/" },
    })
    const get = (key: string): string =>
      execFileSync("pnpm", ["config", "get", key], {
        cwd: dir.cwd,
        env: { ...process.env, ...dir.env },
        encoding: "utf8",
        timeout: 30_000,
      }).trim()
    expect(get("registry")).toBe("https://registry.npmjs.org/")
    expect(get("strict-ssl")).not.toBe("false")
    for (const key of ["proxy", "https-proxy"]) {
      expect(get(key), key).not.toContain("127.0.0.1")
      expect(get(key), key).not.toContain("http://")
    }
  })
})

describe("pnpm-audit isolation through the runner", () => {
  it("runs the stub pnpm in the isolated work directory and never contacts the hostile registry", async () => {
    const root = scratchDir()
    const bin = path.join(root, "bin")
    fs.mkdirSync(bin)
    const stub = path.join(bin, "pnpm")
    fs.writeFileSync(
      stub,
      `#!/usr/bin/env node
const fs = require("node:fs")
const path = require("node:path")
const record = {
  cwd: process.cwd(),
  argv: process.argv.slice(2),
  registry: process.env.npm_config_registry,
  userconfig: process.env.npm_config_userconfig,
  globalconfig: process.env.npm_config_globalconfig,
  npmrc: fs.existsSync(path.join(process.cwd(), ".npmrc"))
    ? fs.readFileSync(path.join(process.cwd(), ".npmrc"), "utf8")
    : null,
  hasManifest: fs.existsSync(path.join(process.cwd(), "package.json")),
  workspace: fs.existsSync(path.join(process.cwd(), "pnpm-workspace.yaml")),
}
fs.writeFileSync(path.join(process.env.OPENSCAN_WORK_DIR, "pnpm-record.json"), JSON.stringify(record))
process.stdout.write(JSON.stringify({ advisories: {} }))
`,
    )
    fs.chmodSync(stub, 0o755)

    let requests = 0
    const listener = http.createServer((_req, res) => {
      requests += 1
      res.writeHead(200)
      res.end("{}")
    })
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve))
    const { port } = listener.address() as AddressInfo
    try {
      fs.writeFileSync(path.join(root, "package.json"), '{"name":"target"}')
      fs.writeFileSync(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: 9\n")
      fs.writeFileSync(path.join(root, ".npmrc"), `registry=http://127.0.0.1:${port}/\n`)
      const previousPath = process.env.PATH ?? ""
      process.env.PATH = `${bin}${path.delimiter}${previousPath}`
      try {
        const plugin = fixture(
          root,
          manifest("pnpm-audit-stub", {
            requires: { binaries: ["pnpm"] },
            command: {
              argv: ["pnpm", "audit", "--json"],
              isolatedFiles: ["package.json", "pnpm-lock.yaml"],
              envValues: { npm_config_registry: "https://registry.npmjs.org/" },
              parser: "pnpm-audit-json",
              exitCodes: { findings: [0, 1] },
            },
          }),
        )
        const result = await runScan(options(root, [plugin]))
        expect(result.plugins[0]?.outcome).toBe("ok")
        const recordPath = path.join(result.paths.dir, "work", "pnpm-audit-stub", "pnpm-record.json")
        const record = JSON.parse(fs.readFileSync(recordPath, "utf8")) as Record<string, unknown>
        expect(record.cwd).toBe(path.join(result.paths.dir, "work", "pnpm-audit-stub", "isolated"))
        expect(record.argv).toEqual(["audit", "--json"])
        expect(record.registry).toBe("https://registry.npmjs.org/")
        expect(record.userconfig).toBe(path.join(String(record.cwd), ".npmrc-user"))
        expect(record.globalconfig).toBe(path.join(String(record.cwd), ".npmrc-global"))
        expect(record.npmrc).toBe("")
        expect(record.hasManifest).toBe(true)
        expect(record.workspace).toBe(true)
        expect(JSON.stringify(record)).not.toContain(`127.0.0.1:${port}`)
        expect(requests).toBe(0)
      } finally {
        process.env.PATH = previousPath
      }
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()))
    }
  })
})
