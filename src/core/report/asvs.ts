/**
 * OWASP ASVS 5.0.0 Level 1/2 coverage report.
 *
 * Statuses are deliberately conservative:
 *   reported            — at least one finding is mapped to this requirement;
 *   checked-no-finding  — a capability that can cover this chapter was enabled and ran with
 *                          outcome `ok` or `findings`, and this requirement is in the derived
 *                          CWE crosswalk, and no finding mapped to it;
 *   not-covered         — everything else (including manual/process requirements and tools that
 *                          were disabled, unavailable, errored, timed out or failed to parse).
 * No row ever means "passed" or "compliant".
 */
import { loadAsvsRequirements, loadCrosswalk, type AsvsLevel } from "../asvs.ts"
import type { Capability } from "../plugin.ts"
import type { ScanReport } from "../model/report.ts"

export type AsvsCoverageStatus = "reported" | "checked-no-finding" | "not-covered"

export interface AsvsRequirementCoverage {
  id: string
  chapterId: string
  chapterName: string
  sectionId: string
  level: AsvsLevel
  status: AsvsCoverageStatus
  findings: number
}

export interface AsvsLevelTotals {
  reported: number
  checkedNoFinding: number
  notCovered: number
}

export interface AsvsChapterTotals {
  chapterId: string
  chapterName: string
  l1: AsvsLevelTotals
  l2: AsvsLevelTotals
}

export interface AsvsCoverage {
  standard: "OWASP ASVS 5.0.0"
  derivedMapping: boolean
  semantics: string
  requirements: AsvsRequirementCoverage[]
  chapters: AsvsChapterTotals[]
}

/** Capability → ASVS chapter ids a tool class can raise findings against. */
export const CAPABILITY_CHAPTERS: Record<Capability, string[]> = {
  sast: ["V1", "V2", "V3", "V4", "V5", "V11", "V13", "V15"],
  secrets: ["V6", "V13", "V14"],
  dependencies: ["V13", "V14", "V15"],
  container: ["V13", "V14"],
  iac: ["V13"],
  dast: ["V1", "V3", "V4", "V5", "V12", "V13", "V14", "V16"],
  binary: ["V12", "V14", "V15"],
  mobile: ["V1", "V5", "V11", "V12", "V14"],
  lab: [],
}

export interface CoveragePlugin {
  capabilities: Capability[]
  outcome?: string
}

const OUTCOMES_THAT_COUNT = new Set(["ok", "findings"])

function chapterOrder(id: string): number {
  const match = /^V(\d+)$/.exec(id)
  return match === null ? Number.MAX_SAFE_INTEGER : Number(match[1])
}

export function buildAsvsCoverage(report: ScanReport, plugins: CoveragePlugin[]): AsvsCoverage {
  const requirements = loadAsvsRequirements().filter((requirement) => requirement.level <= 2)
  const crosswalk = loadCrosswalk()
  const checkableIds = new Set(Object.values(crosswalk.cwe).flat())

  const coveredChapters = new Set<string>()
  for (const plugin of plugins) {
    if (!OUTCOMES_THAT_COUNT.has(plugin.outcome ?? "")) continue
    for (const capability of plugin.capabilities) {
      for (const chapter of CAPABILITY_CHAPTERS[capability] ?? []) coveredChapters.add(chapter)
    }
  }

  const findingsById = new Map<string, number>()
  for (const finding of report.findings) {
    for (const id of finding.asvs ?? []) {
      findingsById.set(id, (findingsById.get(id) ?? 0) + 1)
    }
  }

  const rows: AsvsRequirementCoverage[] = requirements.map((requirement) => {
    const findings = findingsById.get(requirement.id) ?? 0
    let status: AsvsCoverageStatus
    if (findings > 0) status = "reported"
    else if (checkableIds.has(requirement.id) && coveredChapters.has(requirement.chapterId)) {
      status = "checked-no-finding"
    } else status = "not-covered"
    return {
      id: requirement.id,
      chapterId: requirement.chapterId,
      chapterName: requirement.chapterName,
      sectionId: requirement.sectionId,
      level: requirement.level,
      status,
      findings,
    }
  })

  const chapterMap = new Map<string, AsvsChapterTotals>()
  for (const row of rows) {
    let entry = chapterMap.get(row.chapterId)
    if (entry === undefined) {
      entry = {
        chapterId: row.chapterId,
        chapterName: row.chapterName,
        l1: { reported: 0, checkedNoFinding: 0, notCovered: 0 },
        l2: { reported: 0, checkedNoFinding: 0, notCovered: 0 },
      }
      chapterMap.set(row.chapterId, entry)
    }
    const totals = row.level === 1 ? entry.l1 : entry.l2
    if (row.status === "reported") totals.reported += 1
    else if (row.status === "checked-no-finding") totals.checkedNoFinding += 1
    else totals.notCovered += 1
  }

  const chapters = [...chapterMap.values()].sort(
    (a, b) => chapterOrder(a.chapterId) - chapterOrder(b.chapterId),
  )

  return {
    standard: "OWASP ASVS 5.0.0",
    derivedMapping: true,
    semantics:
      "reported = at least one finding mapped to this requirement; checked-no-finding = a capable tool ran successfully with no mapped finding; not-covered = no capable tool ran (manual verification required). This is not a compliance or approval statement.",
    requirements: rows,
    chapters,
  }
}
