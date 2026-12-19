import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

import type { RunContext } from "../../src/core/plugin.ts"
import { binaryAvailable } from "../../src/core/registry.ts"
import { PluginManifestSchema } from "../../src/core/schema.ts"
import plugin from "./index.ts"

const scratch: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-nikto-"))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const manifest = PluginManifestSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
)

describe("nikto adapter", () => {
  it("is an exclusive DAST code plugin", () => {
    expect(manifest.id).toBe("nikto")
    expect(manifest.kind).toBe("code")
    expect(manifest.exclusive).toBe(true)
  })

  it("runs Nikto into the evidence directory and parses the report", async () => {
    const evidenceDir = tempDir()
    let seen: { command: string; args: string[] } | undefined
    const ctx: RunContext = {
      runId: "t",
      target: { id: "t", kind: "url", url: "http://127.0.0.1:8000/" },
      workDir: tempDir(),
      evidenceDir,
      log: () => {},
      trace: () => {},
      args: [],
      resolvedArgs: [],
      signal: new AbortController().signal,
      exec: async (command, args) => {
        seen = { command, args }
        fs.writeFileSync(
          path.join(evidenceDir, "nikto.xml"),
          `<?xml version="1.0" ?>\n<niktoscans>\n<niktoscan version="2.6.1">\n<scandetails targetip="127.0.0.1" targethostname="localhost" targetport="8000">\n<item id="1" method="GET">\n<description>Missing header</description>\n<uri>/</uri>\n</item>\n</scandetails>\n</niktoscan>\n</niktoscans>\n`,
        )
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false }
      },
    }
    const findings = await plugin.run(ctx)
    expect(seen?.command).toBe("nikto")
    expect(seen?.args.slice(0, 2)).toEqual(["-h", "http://127.0.0.1:8000/"])
    expect(seen?.args).toContain("xml")
    expect(seen?.args[seen.args.indexOf("-o") + 1]).toMatch(/nikto\.xml$/)
    expect(findings[0]).toMatchObject({ rule: "1", severity: "medium", url: "/" })
  })
})

describe("nikto integration (skipped when the binary is absent)", () => {
  it.skipIf(!binaryAvailable("nikto"))("prints its version", () => {
    const result = spawnSync("nikto", ["--version"], { encoding: "utf8", timeout: 20_000 })
    expect(result.error).toBeUndefined()
    expect(`${result.stdout}${result.stderr}`.trim().length).toBeGreaterThan(0)
  })
})
