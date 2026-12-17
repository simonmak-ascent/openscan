import { describe, expect, it } from "vitest"

import { parseGobusterText } from "./gobuster.ts"

// Shape of gobuster 3.8.2 `dir` result lines (the banner is on stderr and never parsed).
const output = [
  "admin                (Status: 301) [Size: 0]",
  "debug                (Status: 403) [Size: 105]",
  "boom                 (Status: 500)",
  "",
].join("\n")

describe("parseGobusterText", () => {
  it("maps each discovered path with its status", () => {
    const findings = parseGobusterText(output)
    expect(findings).toHaveLength(3)
    expect(findings[0]).toMatchObject({ rule: "http-301", severity: "info", file: "admin" })
    expect(findings[1]).toMatchObject({ rule: "http-403", severity: "low", file: "debug" })
    expect(findings[2]?.message).toContain("500")
  })

  it("ignores banner lines and returns nothing for empty output", () => {
    expect(parseGobusterText("[+] Url: http://x\n===============================================================")).toEqual([])
    expect(parseGobusterText("")).toEqual([])
  })
})
