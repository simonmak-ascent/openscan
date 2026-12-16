import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = path.resolve(import.meta.dirname, "..", "..")

describe("release scripts", () => {
  it("package.json points test:e2e, check:pack, test:container and check:versions at existing files", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>
      files: string[]
    }
    expect(pkg.scripts["test:e2e"]).toBe("node src/e2e/release.e2e.ts")
    expect(pkg.scripts["check:pack"]).toBe("node src/release/pack-check.ts")
    expect(pkg.scripts.build).toBe("node scripts/build.mjs")
    expect(pkg.scripts["test:container"]).toBe("bash scripts/container-smoke.sh")
    expect(pkg.scripts["check:versions"]).toBe("node scripts/check-versions.mjs")
    expect(pkg.scripts["check:marketing"]).toBe("node scripts/check-marketing-claims.mjs")
    expect(pkg.files).toContain("container/versions.json")
    for (const rel of [
      "src/e2e/release.e2e.ts",
      "src/release/pack-check.ts",
      "scripts/build.mjs",
      "scripts/check-versions.mjs",
      "scripts/check-marketing-claims.mjs",
      "scripts/generate-example-reports.mjs",
      "scripts/container-smoke.sh",
      "container/versions.json",
      "docker/zap-x.sh",
      "docker/zap-baseline.py",
      "docker/zap_common.py",
      "docker/smoke-target/app.py",
      "docker/smoke-target/app.js",
      "docker/smoke-target/target.json",
      "docker/smoke-config.json",
    ]) {
      expect(fs.existsSync(path.join(root, rel)), rel).toBe(true)
    }
  })

  it("the CI workflow runs the gates without secrets or pull_request_target", () => {
    const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8")
    for (const command of [
      "pnpm install --frozen-lockfile",
      "pnpm typecheck",
      "pnpm test",
      "pnpm --filter owasp-lab test",
      "pnpm test:e2e",
      "pnpm run check:pack",
      "pnpm run check:versions",
      "workflow_dispatch",
    ]) {
      expect(workflow, command).toContain(command)
    }
    expect(workflow).not.toMatch(/pull_request_target/)
    expect(workflow).not.toMatch(/secrets\./)
    expect(workflow).toContain("permissions: read-all")
  })

  it("install.sh is a safe one-command installer for the scoped package", () => {
    const file = path.join(root, "install.sh")
    const script = fs.readFileSync(file, "utf8")
    expect(fs.statSync(file).mode & 0o111).not.toBe(0)
    expect(script.startsWith("#!/bin/sh")).toBe(true)
    expect(script).toContain("set -eu")
    const body = script.split("\n").filter((line) => !line.trim().startsWith("#")).join("\n")
    expect(body).not.toMatch(/\b(curl|wget)\b/)
    expect(script).toContain("@simonmak-ascent/openscan")
    expect(script).toContain("24")
    expect(script).toContain("doctor")
    expect(script).not.toMatch(/\beval\b/)
  })

  it("the release checklist names both ZAP code plugins", () => {
    const checklist = fs.readFileSync(path.join(root, "docs", "release.md"), "utf8")
    expect(checklist).toContain("zap-baseline")
    expect(checklist).toContain("zap-full")
  })
})
