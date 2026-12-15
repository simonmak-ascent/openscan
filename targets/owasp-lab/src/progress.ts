import fs from "node:fs"
import path from "node:path"

/** Repository root, independent of the process working directory. */
export const ROOT = path.resolve(import.meta.dirname, "..")

/** Where every exploit leaves its proof. Gitignored: evidence is generated, never committed. */
export const EVIDENCE_DIR = path.join(ROOT, "evidence")

export interface Capture {
  id: string
  flag: string
  detail: string
  at: string
}

const captures = new Map<string, Capture>()

/**
 * Record an exploit and write its proof to `evidence/<id>.json`.
 * Idempotent: the first capture wins, later ones are ignored.
 */
export function award(id: string, flag: string, detail: string): Capture {
  const existing = captures.get(id)
  if (existing) return existing
  const capture: Capture = { id, flag, detail, at: new Date().toISOString() }
  captures.set(id, capture)
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  fs.writeFileSync(path.join(EVIDENCE_DIR, `${id}.json`), `${JSON.stringify(capture, null, 2)}\n`)
  return capture
}

export function progress(): Capture[] {
  return [...captures.values()]
}

export function isCaptured(id: string): boolean {
  return captures.has(id)
}

export interface EvidenceFile {
  name: string
  bytes: number
  content: string
}

export function evidenceFiles(): EvidenceFile[] {
  if (!fs.existsSync(EVIDENCE_DIR)) return []
  return fs
    .readdirSync(EVIDENCE_DIR)
    .sort()
    .flatMap((name) => {
      const file = path.join(EVIDENCE_DIR, name)
      try {
        const stat = fs.statSync(file)
        if (!stat.isFile()) return []
        return [{ name, bytes: stat.size, content: fs.readFileSync(file, "utf8").slice(0, 500) }]
      } catch {
        return []
      }
    })
}

export function evidenceCount(): number {
  return fs.existsSync(EVIDENCE_DIR) ? fs.readdirSync(EVIDENCE_DIR).length : 0
}

/** Tests share one process; this keeps a suite isolated from an earlier one. */
export function resetForTests(): void {
  captures.clear()
}
