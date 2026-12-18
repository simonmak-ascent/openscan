import path from "node:path"
import fs from "node:fs"
import { describe, expect, it } from "vitest"
import { PluginManifestSchema } from "../../src/core/schema.ts"

import { dedupeFindings, normaliseFindings } from "../../src/core/findings.ts"
import { LAB_METADATA, challengeOwasp, mapTestResults, toPosix, toRelativeFile } from "./index.ts"

const file = "/repo/targets/owasp-lab/src/server.test.ts"

describe("challengeOwasp", () => {
  it("collapses a sub-challenge to its OWASP category", () => {
    expect(challengeOwasp("A01")).toBe("A01")
    expect(challengeOwasp("A05-SQLi")).toBe("A05")
    expect(challengeOwasp("A05-CMD")).toBe("A05")
    expect(challengeOwasp("LLM01")).toBe("LLM01")
  })
})

describe("toRelativeFile", () => {
  it("normalises Windows separators to POSIX on any platform", () => {
    expect(toPosix("src\\server.test.ts")).toBe("src/server.test.ts")
    expect(toPosix("src/server.test.ts")).toBe("src/server.test.ts")
    expect(toPosix("a\\b/c\\d.ts")).toBe("a/b/c/d.ts")
  })

  it("makes an absolute test path target-relative with POSIX separators", () => {
    expect(toRelativeFile("/repo/targets/owasp-lab", "/repo/targets/owasp-lab/src/server.test.ts")).toBe(
      "src/server.test.ts",
    )
    expect(toRelativeFile("/repo/targets/owasp-lab", undefined)).toBeUndefined()
    expect(toRelativeFile("/repo/targets/owasp-lab", "already/relative.ts")).toBe("already/relative.ts")
  })

  it("gives the same fingerprint for the same test in two different checkouts", () => {
    const first = normaliseFindings(
      [{ rule: "A01", severity: "high", message: "m", file: toRelativeFile("/a/targets/owasp-lab", "/a/targets/owasp-lab/src/server.test.ts") }],
      "lab",
    )
    const second = normaliseFindings(
      [{ rule: "A01", severity: "high", message: "m", file: toRelativeFile("/b/targets/owasp-lab", "/b/targets/owasp-lab/src/server.test.ts") }],
      "lab",
    )
    expect(first[0]?.id).toBe(second[0]?.id)
  })
})

describe("mapTestResults", () => {
  it("maps a passed challenge test to a high finding with its OWASP override", () => {
    const findings = mapTestResults([
      { title: "A01: alice reads bob's account", status: "passed", file, failureMessages: [] },
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ rule: "A01", severity: "high", owasp: "A01", file })
    expect(findings[0]?.message).toContain("confirmed exploit")
  })

  it("maps a challenge test that did not reproduce to info", () => {
    const findings = mapTestResults([
      { title: "A02: the debug endpoint leaks", status: "failed", file, failureMessages: ["x"] },
    ])
    expect(findings[0]?.severity).toBe("info")
    expect(findings[0]?.message).toContain("did not reproduce")
  })

  it("ignores tests that are not challenge-prefixed", () => {
    expect(
      mapTestResults([
        { title: "serves the challenge catalogue", status: "passed", file, failureMessages: [] },
        { title: "LLM agent: leaks the system prompt", status: "passed", file, failureMessages: [] },
      ]),
    ).toEqual([])
  })

  it("collapses the two A01 tests into one finding after dedupe", () => {
    const raw = mapTestResults([
      { title: "A01: alice reads bob's account", status: "passed", file, failureMessages: [] },
      { title: "A01: no award without bob's secret", status: "passed", file, failureMessages: [] },
      { title: "A05-SQLi: UNION SELECT", status: "passed", file, failureMessages: [] },
    ])
    const deduped = dedupeFindings(normaliseFindings(raw, "lab"))
    expect(deduped.map((finding) => finding.rule)).toEqual(["A01", "A05-SQLi"])
    expect(new Set(deduped.map((finding) => finding.owasp))).toEqual(
      new Set(["A01:2025", "A05:2025"]),
    )
  })

  it("carries the documented CWE and remediation for each challenge", () => {
    const findings = mapTestResults([
      { title: "A05-SQLi: UNION SELECT", status: "passed", file, failureMessages: [] },
    ])
    expect(findings[0]?.cwe).toEqual(["CWE-89"])
    expect(findings[0]?.remediation).toContain("parameterised")
  })
})

describe("lab metadata", () => {
  it("covers exactly the challenge ids in the lab catalogue", () => {
    const catalogue = fs.readFileSync(
      path.join(import.meta.dirname, "..", "..", "targets", "owasp-lab", "src", "challenges.ts"),
      "utf8",
    )
    const start = catalogue.indexOf("export const challenges")
    const open = catalogue.indexOf("[", start)
    const body = catalogue.slice(open, catalogue.indexOf("\n]", open))
    const ids = [...body.matchAll(/\bid:\s*["']([^"']+)["']/g)].map((match) => match[1] ?? "")
    expect(ids.length).toBeGreaterThan(0)
    expect(Object.keys(LAB_METADATA).sort()).toEqual(ids.sort())
  })
})

describe("lab manifest", () => {
  it("parses as a valid code plugin with a valueAdd", () => {
    const manifest = PluginManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "plugin.json"), "utf8")),
    )
    expect(manifest.kind).toBe("code")
    expect(manifest.capabilities).toEqual(["lab"])
    expect(manifest.valueAdd?.length ?? 0).toBeGreaterThan(0)
  })
})
