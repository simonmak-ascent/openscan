import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = path.resolve(import.meta.dirname, "..", "..")

describe("release scripts", () => {
  it("package.json points test:e2e and check:pack at existing files", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>
    }
    expect(pkg.scripts["test:e2e"]).toBe("node src/e2e/release.e2e.ts")
    expect(pkg.scripts["check:pack"]).toBe("node src/release/pack-check.ts")
    expect(pkg.scripts.build).toBe("node scripts/build.mjs")
    for (const rel of ["src/e2e/release.e2e.ts", "src/release/pack-check.ts", "scripts/build.mjs"]) {
      expect(fs.existsSync(path.join(root, rel)), rel).toBe(true)
    }
  })
})
