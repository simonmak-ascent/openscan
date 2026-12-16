import { describe, expect, it } from "vitest"

import { parseOutput } from "./index.ts"
import { parseHttpx } from "./httpx.ts"

const fixture = [
  `[INF] current httpx version v1.13.1`,
  JSON.stringify({ input: "https://www.example.test", url: "https://www.example.test/", status_code: 200, title: "Welcome", webserver: "nginx", tech: ["Next.js", "React"] }),
  JSON.stringify({ url: "https://api.example.test/", status_code: 401, title: "", tech: [] }),
].join("\n")

describe("parseHttpx", () => {
  it("emits one info finding per JSON line and skips banner lines", () => {
    const findings = parseOutput("httpx-jsonl", fixture, { plugin: "httpx", evidence: [] })
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ rule: "httpx", severity: "info", url: "https://www.example.test/" })
    expect(findings[0]?.message).toContain("HTTP 200")
    expect(findings[0]?.message).toContain("Welcome")
    expect(findings[0]?.message).toContain("tech Next.js, React")
    expect(findings[1]?.message).toContain("HTTP 401")
  })

  it("copies no header or cookie value", () => {
    const text = JSON.stringify({
      url: "https://x.test/",
      status_code: 200,
      header: { "set-cookie": "sessionid=SECRETVALUE" },
    })
    expect(JSON.stringify(parseHttpx(text))).not.toContain("SECRETVALUE")
  })

  it("throws when a non-empty document yields no parsed line", () => {
    expect(() => parseHttpx("not json\n")).toThrow(/no JSON object/)
    expect(parseHttpx("")).toEqual([])
  })
})
