import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import type { Target } from "../core/plugin.ts"
import { authorizeScan, templateUrlOf } from "./scope-guard.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function recordFile(hosts: Record<string, unknown>[]): { root: string; file: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-scope-guard-"))
  scratch.push(root)
  const file = path.join(root, "scope.json")
  fs.writeFileSync(
    file,
    JSON.stringify({
      schemaVersion: 1,
      owner: "ascent-partners",
      engagement: "2026-Q4",
      hosts,
      expiresAt: "2030-01-01T00:00:00Z",
    }),
  )
  return { root, file }
}

const url = (value: string): Target => ({ id: "t", kind: "url", url: value })
const now = new Date("2026-12-20T00:00:00Z")

describe("scope guard", () => {
  it("does nothing without --authorization", () => {
    expect(authorizeScan({ authorizationFile: undefined, root: "/tmp", target: url("https://example.com/") })).toEqual({})
  })

  it("refuses a bare flag and a path target", () => {
    expect(authorizeScan({ authorizationFile: "true", root: "/tmp", target: url("https://example.com/") }).error).toBe(
      "--authorization needs a file",
    )
    const pathTarget: Target = { id: "t", kind: "path", path: "/tmp" }
    expect(authorizeScan({ authorizationFile: "scope.json", root: "/tmp", target: pathTarget }).error).toBe(
      "--authorization does not apply to a path target",
    )
  })

  it("loads the record and decides the target", () => {
    const { root, file } = recordFile([{ host: "example.com", ports: [443], pathPrefixes: ["/app"] }])
    const allowed = authorizeScan({ authorizationFile: file, root, target: url("https://example.com/app/x"), now })
    expect(allowed.error).toBeUndefined()
    expect(allowed.authorization?.record.owner).toBe("ascent-partners")
    expect(allowed.authorizationNow).toEqual(now)

    const denied = authorizeScan({ authorizationFile: file, root, target: url("https://example.com/other"), now })
    expect(denied.error).toMatch(/^authorization: /)
    expect(denied.authorization).toBeUndefined()
  })

  it("decides the attack template URL as well, with markers replaced by x", () => {
    const { root, file } = recordFile([{ host: "example.com", ports: [443], pathPrefixes: ["/app"] }])
    const allowed = authorizeScan({
      authorizationFile: file,
      root,
      target: url("https://example.com/app/x"),
      attackTemplateUrl: "https://example.com/app/probe?q=§a§",
      now,
    })
    expect(allowed.error).toBeUndefined()

    const denied = authorizeScan({
      authorizationFile: file,
      root,
      target: url("https://example.com/app/x"),
      attackTemplateUrl: "https://example.com/admin/probe?q=§a§",
      now,
    })
    expect(denied.error).toContain("attack template out of scope")
  })

  it("turns markers into x for the template URL and leaves other text alone", () => {
    expect(templateUrlOf("https://example.com/p?u=§user§&p=§pass§")).toBe(
      "https://example.com/p?u=x&p=x",
    )
    expect(templateUrlOf("https://example.com/p")).toBe("https://example.com/p")
  })
})
