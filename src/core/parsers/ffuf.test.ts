import { describe, expect, it } from "vitest"

import { parseFfufJsonl } from "./ffuf.ts"

// Shape captured from ffuf 2.3.0 `-json -mc all`.
const lines = [
  JSON.stringify({ input: { FFUFHASH: "X", FUZZ: "cGFzc3dvcmQ=" }, position: 1, status: 404, length: 50, words: 8, lines: 5, "content-type": "application/json", redirectlocation: "", url: "http://127.0.0.1:3000/password", duration: 676103, host: "127.0.0.1:3000" }),
  JSON.stringify({ input: { FFUFHASH: "Y", FUZZ: "YWRtaW4=" }, position: 2, status: 403, length: 12, url: "http://127.0.0.1:3000/admin" }),
].join("\n")

describe("parseFfufJsonl", () => {
  it("maps each match to a finding with its status and url", () => {
    const findings = parseFfufJsonl(lines)
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "http-404", severity: "info", url: "http://127.0.0.1:3000/password" })
    expect(findings[1]).toMatchObject({ rule: "http-403", severity: "low", url: "http://127.0.0.1:3000/admin" })
    expect(findings[0]?.message).not.toContain("cGFzc3dvcmQ")
  })

  it("treats empty output as a clean scan and rejects a non-JSON line", () => {
    expect(parseFfufJsonl("")).toEqual([])
    expect(() => parseFfufJsonl("nope")).toThrow(/not JSON/)
  })
})
