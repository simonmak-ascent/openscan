/**
 * OWASP ASVS 5.0.0 requirement catalogue and the derived CWE → ASVS crosswalk.
 *
 * Requirement ids are canonical `v5.0.0-<chapter>.<section>.<requirement>` (the CSV `req_id`
 * without its leading `V`). The crosswalk is derived from the ASVS 5.0.be mapping files and is
 * labelled derived — it is not an official OWASP 5.0.0 mapping. Nothing here marks a requirement
 * as passed; tagging only records "reported".
 */
import fs from "node:fs"
import path from "node:path"

export const ASVS_VERSION = "v5.0.0"
export type AsvsLevel = 1 | 2 | 3

export interface AsvsRequirement {
  /** Canonical id, e.g. `v5.0.0-1.1.1`. */
  id: string
  chapterId: string
  chapterName: string
  sectionId: string
  sectionName: string
  description: string
  level: AsvsLevel
}

export interface AsvsCrosswalk {
  derived: true
  sources: string[]
  date: string
  skipped: number
  skippedKeys?: string[]
  cwe: Record<string, string[]>
}

export interface AsvsRuleOverrides {
  derived: boolean
  rules: Record<string, string[]>
}

const DATA_DIR = path.join(import.meta.dirname, "data")
export const ASVS_CSV_PATH = path.join(DATA_DIR, "asvs-5.0.0.csv")
export const ASVS_CWE_PATH = path.join(DATA_DIR, "asvs-5.0.0-cwe.json")
export const ASVS_RULES_PATH = path.join(DATA_DIR, "asvs-5.0.0-rules.json")

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, embedded newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === ",") {
      row.push(field)
      field = ""
    } else if (ch === "\n") {
      row.push(field.replace(/\r$/, ""))
      field = ""
      if (row.some((cell) => cell !== "")) rows.push(row)
      row = []
    } else {
      field += ch
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field.replace(/\r$/, ""))
    if (row.some((cell) => cell !== "")) rows.push(row)
  }
  return rows
}

export function canonicalId(reqId: string): string {
  return `${ASVS_VERSION}-${reqId.replace(/^V/, "")}`
}

export function parseAsvsCsv(text: string): AsvsRequirement[] {
  const rows = parseCsv(text)
  if (rows.length === 0) return []
  const header = rows[0]!.map((cell) => cell.trim())
  const index = (name: string): number => header.indexOf(name)
  const cols = [
    "chapter_id",
    "chapter_name",
    "section_id",
    "section_name",
    "req_id",
    "req_description",
    "L",
  ].map(index)
  if (cols.some((value) => value === -1)) {
    throw new Error("asvs: CSV header is missing a required column")
  }
  const requirements: AsvsRequirement[] = []
  for (const row of rows.slice(1)) {
    const [chapterId, chapterName, sectionId, sectionName, reqId, description, level] = cols.map(
      (c) => row[c] ?? "",
    )
    const numeric = Number(level)
    if (numeric !== 1 && numeric !== 2 && numeric !== 3) continue
    if (reqId === "") continue
    requirements.push({
      id: canonicalId(reqId),
      chapterId: chapterId,
      chapterName: chapterName,
      sectionId: sectionId,
      sectionName: sectionName,
      description: description,
      level: numeric,
    })
  }
  return requirements
}

let cachedRequirements: AsvsRequirement[] | undefined
export function loadAsvsRequirements(text?: string): AsvsRequirement[] {
  if (text !== undefined) return parseAsvsCsv(text)
  if (cachedRequirements === undefined) {
    cachedRequirements = parseAsvsCsv(fs.readFileSync(ASVS_CSV_PATH, "utf8"))
  }
  return cachedRequirements
}

let cachedCrosswalk: AsvsCrosswalk | undefined
export function loadCrosswalk(): AsvsCrosswalk {
  if (cachedCrosswalk === undefined) {
    cachedCrosswalk = JSON.parse(fs.readFileSync(ASVS_CWE_PATH, "utf8")) as AsvsCrosswalk
  }
  return cachedCrosswalk
}

let cachedRules: AsvsRuleOverrides | undefined
export function loadRuleOverrides(): AsvsRuleOverrides {
  if (cachedRules === undefined) {
    cachedRules = JSON.parse(fs.readFileSync(ASVS_RULES_PATH, "utf8")) as AsvsRuleOverrides
  }
  return cachedRules
}

/** Canonical ASVS ids mapped to a CWE from the derived crosswalk (empty when unmapped). */
export function asvsForCwe(cwe: string): string[] {
  const ids = loadCrosswalk().cwe[cwe]
  return Array.isArray(ids) ? [...ids] : []
}

/** Canonical ASVS ids from the small rule override map, keyed `plugin:rule`. */
export function asvsForRule(key: string): string[] {
  const ids = loadRuleOverrides().rules[key]
  return Array.isArray(ids) ? [...ids] : []
}
