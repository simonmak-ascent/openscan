import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const pluginsDir = path.resolve(import.meta.dirname, "..", "..", "plugins")

/** Every `plugins/<id>/assets/PROVENANCE.md` that pins a `file:` and its `sha256:`. */
function pinnedAssets(): { provenance: string; file: string; sha256: string }[] {
  const pinned: { provenance: string; file: string; sha256: string }[] = []
  for (const id of fs.readdirSync(pluginsDir)) {
    const provenance = path.join(pluginsDir, id, "assets", "PROVENANCE.md")
    if (!fs.existsSync(provenance)) continue
    const text = fs.readFileSync(provenance, "utf8")
    const file = /^- file: (.+)$/m.exec(text)?.[1]?.trim()
    const sha256 = /^- sha256: ([0-9a-f]{64})$/m.exec(text)?.[1]
    expect(file, `${id} PROVENANCE names its file`).toBeDefined()
    expect(sha256, `${id} PROVENANCE pins a sha256`).toBeDefined()
    pinned.push({ provenance, file: file ?? "", sha256: sha256 ?? "" })
  }
  return pinned
}

describe("bundled plugin assets", () => {
  it("pins every vendored asset to its recorded sha256", () => {
    const pinned = pinnedAssets()
    expect(pinned.length).toBeGreaterThan(0)
    for (const entry of pinned) {
      const asset = path.join(path.dirname(entry.provenance), entry.file)
      expect(fs.existsSync(asset), asset).toBe(true)
      const digest = createHash("sha256").update(fs.readFileSync(asset)).digest("hex")
      expect(digest, `${entry.file} matches its PROVENANCE sha256`).toBe(entry.sha256)
    }
  })
})
