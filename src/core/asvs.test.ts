import { describe, expect, it } from "vitest"

import {
  ASVS_VERSION,
  asvsForCwe,
  asvsForRule,
  canonicalId,
  loadAsvsRequirements,
  loadCrosswalk,
  loadRuleOverrides,
  parseAsvsCsv,
} from "./asvs.ts"

describe("ASVS 5.0.0 CSV", () => {
  const requirements = loadAsvsRequirements()

  it("loads 345 requirements across V1–V17 with L1 70 / L2 183 / L3 92", () => {
    expect(requirements).toHaveLength(345)
    expect(requirements.filter((r) => r.level === 1)).toHaveLength(70)
    expect(requirements.filter((r) => r.level === 2)).toHaveLength(183)
    expect(requirements.filter((r) => r.level === 3)).toHaveLength(92)
    const chapters = new Set(requirements.map((r) => r.chapterId))
    expect(chapters.size).toBe(17)
    expect(chapters.has("V1")).toBe(true)
    expect(chapters.has("V17")).toBe(true)
  })

  it("emits canonical ids v5.0.0-<n> (leading V stripped) and deterministic output", () => {
    expect(ASVS_VERSION).toBe("v5.0.0")
    expect(canonicalId("V1.1.1")).toBe("v5.0.0-1.1.1")
    expect(requirements.every((r) => /^v5\.0\.0-\d+\.\d+\.\d+$/.test(r.id))).toBe(true)
    expect(requirements.some((r) => r.id === "v5.0.0-1.1.1")).toBe(true)
    expect(requirements.map((r) => r.id)).toEqual(
      loadAsvsRequirements().map((r) => r.id),
    )
  })

  it("parses quoted fields", () => {
    const csv = [
      "chapter_id,chapter_name,section_id,section_name,req_id,req_description,L",
      'V1,Encoding,V1.1,Arch,"V1.1.1","Verify ""quoted"", comma, and newline",1',
    ].join("\n")
    const parsed = parseAsvsCsv(csv)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.id).toBe("v5.0.0-1.1.1")
    expect(parsed[0]?.description).toContain('"quoted", comma')
    expect(parsed[0]?.level).toBe(1)
  })
})

describe("derived CWE → ASVS crosswalk", () => {
  const crosswalk = loadCrosswalk()
  const valid = new Set(loadAsvsRequirements().map((r) => r.id))

  it("is marked derived with provenance, skipped 8 and non-empty sorted CWE-<n> keys", () => {
    expect(crosswalk.derived).toBe(true)
    expect(crosswalk.sources.length).toBeGreaterThanOrEqual(2)
    expect(crosswalk.sources.every((url) => url.includes("5.0/mappings"))).toBe(true)
    expect(crosswalk.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(crosswalk.skipped).toBe(8)
    const keys = Object.keys(crosswalk.cwe)
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.every((key) => /^CWE-\d+$/.test(key))).toBe(true)
    for (const [key, ids] of Object.entries(crosswalk.cwe)) {
      expect(Array.isArray(ids), key).toBe(true)
      expect(ids.length, key).toBeGreaterThan(0)
      expect([...ids].sort(), key).toEqual(ids)
      expect(ids.every((id) => valid.has(id)), key).toBe(true)
    }
  })

  it("maps CWE-89 and CWE-798 to canonical ASVS ids", () => {
    expect(asvsForCwe("CWE-89")).toEqual(["v5.0.0-1.2.4"])
    expect(asvsForCwe("CWE-798").length).toBeGreaterThan(1)
    expect(asvsForCwe("CWE-99999")).toEqual([])
  })

  it("carries a small rule override map whose ids are valid", () => {
    const overrides = loadRuleOverrides()
    expect(overrides.derived).toBe(true)
    expect(Object.keys(overrides.rules).length).toBeGreaterThan(0)
    for (const [key, ids] of Object.entries(overrides.rules)) {
      expect(ids.every((id) => valid.has(id)), key).toBe(true)
    }
    expect(asvsForRule("bandit:B608")).toEqual(["v5.0.0-1.2.4"])
    expect(asvsForRule("unknown:rule")).toEqual([])
  })
})
