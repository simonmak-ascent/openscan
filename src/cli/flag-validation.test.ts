import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { main } from "../cli.ts"
import { parseArgs } from "../core/args.ts"
import { scan } from "./scan-command.ts"
import { cleanupWorkspaces, workspace } from "./test-helpers.ts"

afterEach(() => {
  cleanupWorkspaces()
  vi.restoreAllMocks()
})

function silence(): void {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
}

describe("scan flag validation before the run", () => {
  it("exits 1 for a bad sort, fail-on or fail-on-new without creating a run", async () => {
    for (const flags of [
      ["--sort", "weird"],
      ["--fail-on", "huge"],
      ["--fail-on-new", "huge"],
    ]) {
      const { root, targetDir } = workspace()
      silence()
      const code = await scan(parseArgs(["--target", targetDir, "--plugin", "demo", ...flags]), root)
      expect(code, flags.join(" ")).toBe(1)
      expect(fs.existsSync(path.join(root, ".openscan", "runs"))).toBe(false)
    }
  })
})

describe("retest refuses structural flags", () => {
  it("rejects --plugin, --preset and --target with an explicit message", async () => {
    const { root } = workspace()
    for (const [flag, value] of [
      ["--plugin", "demo"],
      ["--preset", "owasp-l1"],
      ["--target", "/tmp/somewhere"],
    ]) {
      const err: string[] = []
      const log = vi.spyOn(console, "log").mockImplementation(() => {})
      const error = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
        err.push(parts.map(String).join(" "))
      })
      try {
        const code = await main(["retest", "20261231T000000Z-abcdef", flag, value], root)
        expect(code, flag).toBe(1)
        expect(err.join("\n"), flag).toContain(
          `${flag} is fixed by the recorded run; retest keeps the run's plugins and target`,
        )
      } finally {
        log.mockRestore()
        error.mockRestore()
      }
    }
  })
})
