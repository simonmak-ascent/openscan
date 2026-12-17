import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const pluginsDir = path.resolve(import.meta.dirname, "..", "..", "plugins")

/** Every `plugins/<id>/assets/PROVENANCE.md` that pins a `file:` and its `sha256:`. */
function pinnedAssets(): { provenance: string; file: string; sha256: string }[] {
  const pinned: { provenance: string; file: string; sha256: string }[] = []
  const provenances = fs.globSync("*/assets/**/PROVENANCE.md", { cwd: pluginsDir })
  for (const relative of provenances) {
    const provenance = path.join(pluginsDir, relative)
    const id = relative.split("/")[0]
    const text = fs.readFileSync(provenance, "utf8")
    const pairs = [...text.matchAll(/^- file: (.+)\r?\n- sha256: ([0-9a-f]{64})$/gm)]
    expect(pairs.length, `${id} PROVENANCE pins at least one file`).toBeGreaterThan(0)
    for (const [, file, sha256] of pairs) {
      pinned.push({ provenance, file: file!.trim(), sha256: sha256! })
    }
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
