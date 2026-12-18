/**
 * The OpenScan report layout: cover, contents, executive summary, OWASP table, findings,
 * ASVS coverage and the tool inventory, rendered by the deterministic writer in pdf-writer.ts.
 */
import { GLOSSARY, RELEVANCE_KEYS } from "../glossary.ts"
import type { Finding } from "../findings.ts"
import { OWASP_2025, type OwaspId } from "../owasp.ts"
import type { TraceEvent } from "../trace.ts"
import type { ToolInfo } from "../tools.ts"
import { prioritySignals } from "../relevance.ts"
import type { Overview } from "./overview.ts"
import type { ScanReport } from "./json.ts"
import {
  COLUMNS,
  FONT_SIZE,
  LINE_HEIGHT,
  MARGIN,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  type PdfPageSpec,
  type PdfTextLine,
  line,
  paginate,
  renderPages,
  tocOffset,
  tocPages,
  wrapText,
  findingIndexLines,
} from "./pdf-writer.ts"

export {
  COLUMNS,
  FONT_SIZE,
  LINE_HEIGHT,
  MARGIN,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  escapePdfText,
  paginate,
  renderPages,
  wrapText,
} from "./pdf-writer.ts"
export type { PdfPageSpec, PdfTextLine } from "./pdf-writer.ts"

const TOOLS_PER_PAGE = 20

export interface PdfReportInput {
  report: ScanReport
  overview: Overview
  tools: ToolInfo[]
  trace?: TraceEvent[]
}

// --- the report layout ---------------------------------------------------------------------

/** The date is taken from the run id (UTC), never from the wall clock. */
export function runDate(runId: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(runId)
  if (match === null) return "unknown date"
  const [, year, month, day, hour, minute] = match
  return `${year}-${month}-${day} ${hour}:${minute} UTC`
}

/**
 * What the run could not check, from the trace: unavailable plugins, timeouts, truncation and
 * parse limits. Deterministic order, deduplicated, `none` when the run was clean.
 */
export function collectNotChecked(trace: TraceEvent[]): string[] {
  const notes = new Set<string>()
  for (const event of trace) {
    const plugin = event.plugin ?? "run"
    if (event.event === "plugin-unavailable") {
      notes.add(`${plugin}: tool unavailable (${String(event.data.hint ?? "no install hint")})`)
    }
    if (event.event === "exec") {
      if (event.data.timedOut === true) notes.add(`${plugin}: timed out`)
      if (event.data.truncated === true) notes.add(`${plugin}: output truncated`)
    }
    if (event.event === "parse" && event.data.limit !== undefined) {
      notes.add(`${plugin}: parse limit ${String(event.data.limit)}`)
    }
    if (event.event === "preflight" && event.data.state === "skipped") {
      notes.add(`${plugin}: skipped (${String(event.data.reason ?? "not run")})`)
    }
  }
  return [...notes].sort()
}

function findingBlock(finding: Finding, tool: ToolInfo | undefined, number: number): PdfTextLine[] {
  const signals = prioritySignals(finding)
  const lines: PdfTextLine[] = [
    line(`Finding ${number}: ${finding.title}`, { font: "bold", size: 12 }),
    line(`${GLOSSARY[finding.severity].plain} · ${finding.severity} · ${finding.owasp ?? "unmapped"}`, {
      gapBefore: 4,
    }),
    ...(signals !== undefined
      ? wrapText(`Priority signals: ${signals}`).map((text) => line(text))
      : []),
    ...wrapText(
      `What this means: ${GLOSSARY[finding.severity].meaning} ${finding.message}`,
    ).map((text) => line(text)),
    ...wrapText(`Next step: ${finding.remediation ?? GLOSSARY[finding.severity].nextStep}`).map(
      (text) => line(text),
    ),
    ...wrapText(
      `Where: ${
        finding.location.file !== undefined
          ? `${finding.location.file}${finding.location.line !== undefined ? `:${finding.location.line}` : ""}`
          : (finding.location.url ?? "no location reported")
      }`,
    ).map((text) => line(text)),
  ]
  if (tool !== undefined) {
    lines.push(
      line(`Found by: ${tool.name}${tool.version !== undefined ? ` ${tool.version}` : ""}`, {
        link: tool.homepage,
      }),
    )
    if (tool.homepage !== undefined) lines.push(line(tool.homepage, { link: tool.homepage }))
  } else {
    lines.push(line(`Found by: ${finding.plugin}`))
  }
  if (finding.cwe.length > 0) lines.push(line(`CWE: ${finding.cwe.join(", ")}`))
  if (finding.firstSeen !== undefined) lines.push(line(`First seen: ${finding.firstSeen.slice(0, 10)}`))
  if (finding.evidence.length > 0) lines.push(line(`Evidence: ${finding.evidence.join(", ")}`))
  return lines
}

/**
 * The contents page(s). `offset` is how many contents pages precede the body, so a section's
 * printed page number and its link destination are both `index + offset` (0-based) + 1.
 */
export function buildPdfPages(input: PdfReportInput): PdfPageSpec[] {
  const { report, overview, tools } = input
  const toolById = new Map(tools.map((tool) => [tool.id, tool]))
  const pages: PdfPageSpec[] = []
  const sections: { title: string; index: number; level: number }[] = []
  const startSection = (title: string, level = 1): void => {
    sections.push({ title, index: pages.length, level })
  }

  pages.push({
    chrome: false,
    lines: [
      line("OpenScan security report", { font: "bold", size: 22 }),
      line(`Run ${report.runId}`, { size: 11, gapBefore: 6 }),
      line(`Target ${report.target.id} (${report.target.kind})`, { size: 11 }),
      line(`Date ${runDate(report.runId)}`, { size: 11 }),
      line(`OpenScan ${report.plugins.length} plugin(s) ran`, { size: 11 }),
      line("", { gapBefore: 10 }),
      line("Tool credits", { font: "bold", size: 13, gapBefore: 10 }),
      ...tools.flatMap((tool) => [
        line(`${tool.name} ${tool.version} (${tool.versionSource})${tool.license !== undefined ? ` · ${tool.license}` : ""}`),
        ...(tool.homepage !== undefined ? [line(tool.homepage, { link: tool.homepage })] : []),
      ]),
      line("", { gapBefore: 10 }),
      line(
        "OpenScan invokes locally installed open-source tools and redistributes none of them.",
      ),
    ],
  })

  startSection("Executive summary")
  pages.push(
    ...paginate([
      line("Executive summary", { font: "bold", size: 16 }),
      line(overview.headline, { size: 11, gapBefore: 6 }),
      ...wrapText(overview.explanation).map((text) => line(text)),
      line("Changes since the last run", { font: "bold", size: 12, gapBefore: 10 }),
      ...(report.summary.changes.baseline
        ? [
            line(
              `${report.summary.changes.new} new · ${report.summary.changes.known} known (already present in the previous run)`,
            ),
          ]
        : [line("No baseline comparison available for this target.")]),
      ...(report.summary.suppressed > 0
        ? [line(`${report.summary.suppressed} finding(s) suppressed by the triage policy in openscan.config.json.`)]
        : []),
      ...(report.summary.outsideDiff > 0
        ? [line(`${report.summary.outsideDiff} finding(s) were outside the --changed-only range.`)]
        : []),
      line("Do this first", { font: "bold", size: 12, gapBefore: 10 }),
      ...(overview.topActions.length === 0
        ? [line("Nothing to fix from this run.")]
        : overview.topActions.map((action) => line(`- ${action}`))),
      line("What was not checked", { font: "bold", size: 12, gapBefore: 12 }),
      ...((): string[] => {
        const notChecked = collectNotChecked(input.trace ?? [])
        return notChecked.length === 0 ? ["none"] : notChecked
      })().flatMap((text) => wrapText(text).map((wrapped) => line(wrapped))),
    ]),
  )

  startSection("Findings by severity")
  const severityOrder = ["critical", "high", "medium", "low", "info"] as const
  const severityCounts = report.summary.bySeverity
  const severityMax = Math.max(1, ...severityOrder.map((severity) => severityCounts[severity]))
  pages.push({
    lines: [
      line("Findings by severity", { font: "bold", size: 16 }),
      line(`Total ${report.summary.total} · unmapped ${report.summary.unmapped}`, { gapBefore: 6 }),
      line("", { gapBefore: 10 }),
      ...severityOrder.flatMap((severity) => {
        const count = severityCounts[severity]
        return [
          line(`${severity.padEnd(9)} ${String(count).padStart(3)} `, {
            font: "bold",
            ...(count > 0 ? { bar: (count / severityMax) * 40 } : {}),
          }),
          line(GLOSSARY[severity].plain, { size: 9 }),
        ]
      }),
    ],
  })

  startSection("OWASP Top 10:2025")
  const owaspCounts = new Map<string, number>()
  for (const [id, count] of Object.entries(report.summary.byOwasp)) {
    owaspCounts.set(id.split(":")[0]!, (owaspCounts.get(id.split(":")[0]!) ?? 0) + count)
  }
  pages.push({
    lines: [
      line("OWASP Top 10:2025", { font: "bold", size: 16 }),
      ...(Object.keys(OWASP_2025) as OwaspId[]).map((id) =>
        line(`${id.padEnd(6)} ${String(owaspCounts.get(id) ?? 0).padStart(3)}  ${OWASP_2025[id]}`),
      ),
      line(`${"unmapped".padEnd(6)} ${String(report.summary.unmapped).padStart(3)}  no CWE and no override`),
    ],
  })

  const findingEntries: { number: number; title: string; severity: string; owasp?: string; page: number }[] = []
  if (report.findings.length > 0) startSection(`Findings (${report.findings.length})`)
  for (const finding of report.findings) {
    const number = findingEntries.length + 1
    const label = `Finding ${number}: ${finding.title}`
    findingEntries.push({
      number,
      title: finding.title,
      severity: finding.severity,
      ...(finding.owasp !== undefined ? { owasp: finding.owasp } : {}),
      page: pages.length,
    })
    const block = paginate(findingBlock(finding, toolById.get(finding.plugin), number))
    if (block[0] !== undefined) block[0] = { ...block[0], bookmarks: [{ title: label, level: 2 }] }
    pages.push(...block)
  }

  if (report.asvsCoverage !== undefined) {
    startSection("OWASP ASVS 5.0 Level 1/2 coverage")
    const coverage = report.asvsCoverage
    const sum = (level: 1 | 2) => {
      const totals = { reported: 0, checkedNoFinding: 0, notCovered: 0 }
      for (const row of coverage.requirements) {
        if (row.level !== level) continue
        if (row.status === "reported") totals.reported += 1
        else if (row.status === "checked-no-finding") totals.checkedNoFinding += 1
        else totals.notCovered += 1
      }
      return totals
    }
    const l1 = sum(1)
    const l2 = sum(2)
    pages.push({
      lines: [
        line("OWASP ASVS 5.0 Level 1/2 coverage", { font: "bold", size: 16 }),
        ...(coverage.derivedMapping
          ? [
              line(
                "Mapping derived from the ASVS v5.0.be/5.0.0 mapping files - not an official OWASP 5.0.0 CWE mapping.",
                { gapBefore: 4, size: 9 },
              ),
            ]
          : []),
        ...wrapText(coverage.semantics).map((text) => line(text, { gapBefore: 4 })),
        line("", { gapBefore: 6 }),
        line("Chapter  L1 reported / checked-no-finding / not-covered   L2 reported / checked-no-finding / not-covered"),
        ...coverage.chapters.map((chapter) =>
          line(
            `${chapter.chapterId.padEnd(5)} L1 ${String(chapter.l1.reported).padStart(3)} / ${String(chapter.l1.checkedNoFinding).padStart(3)} / ${String(chapter.l1.notCovered).padStart(3)}   L2 ${String(chapter.l2.reported).padStart(3)} / ${String(chapter.l2.checkedNoFinding).padStart(3)} / ${String(chapter.l2.notCovered).padStart(3)}  ${chapter.chapterName}`,
          ),
        ),
        line(
          `Total: L1 ${l1.reported} reported, ${l1.checkedNoFinding} checked-no-finding, ${l1.notCovered} not-covered; L2 ${l2.reported} reported, ${l2.checkedNoFinding} checked-no-finding, ${l2.notCovered} not-covered.`,
          { gapBefore: 6, size: 9 },
        ),
        line(
          "Not-covered requirements need manual verification; this is not a compliance statement.",
          { size: 9 },
        ),
      ],
    })
  }

  startSection("Scope and method")
  pages.push(
    ...paginate([
      line("Scope and method", { font: "bold", size: 16 }),
      ...wrapText(
        `Target ${report.target.id} (${report.target.kind})${
          report.target.path !== undefined
            ? ` at ${report.target.path}`
            : report.target.url !== undefined
              ? ` at ${report.target.url}`
              : report.target.host !== undefined
                ? ` at ${report.target.host}`
                : ""
        }. This report covers exactly that target with the plugins listed below; nothing outside it was touched.`,
      ).map((text, index) => line(text, index === 0 ? { gapBefore: 6 } : {})),
      line(`Run ${report.runId} · ${runDate(report.runId)}`, { gapBefore: 4 }),
      line("Plugin outcomes", { font: "bold", size: 12, gapBefore: 10 }),
      ...(report.plugins.length === 0
        ? [line("No plugin records in this report.")]
        : report.plugins.flatMap((plugin) =>
            wrapText(
              `${plugin.plugin.padEnd(18)} ${plugin.outcome.padEnd(12)} ${String(plugin.findings).padStart(3)} finding(s) ${
                plugin.timedOut ? "timed out" : `${plugin.durationMs} ms`
              }`,
            ).map((text) => line(text)),
          )),
      line("Limitations", { font: "bold", size: 12, gapBefore: 10 }),
      ...wrapText(
        "A clean result is not proof of absence: a tool sees only what it can parse, and anything listed under what was not checked was not assessed. This is not a compliance statement.",
      ).map((text) => line(text)),
    ]),
  )

  startSection("Tool inventory")
  for (let index = 0; index < Math.max(tools.length, 1); index += TOOLS_PER_PAGE) {
    const slice = tools.slice(index, index + TOOLS_PER_PAGE)
    pages.push({
      lines: [
        line("Tool inventory", { font: "bold", size: 16 }),
        ...slice.flatMap((tool) => [
          line(`${tool.id} · ${tool.name} ${tool.version} (${tool.versionSource})`, { font: "bold", gapBefore: 6 }),
          ...(tool.homepage !== undefined ? [line(tool.homepage, { link: tool.homepage })] : []),
          line(`License: ${tool.license ?? "not declared"} · Capabilities: ${tool.capabilities.join(", ")}`),
          ...wrapText(`Adds: ${tool.valueAdd ?? "nothing beyond the tool's own output"}`).map((text) => line(text)),
        ]),
      ],
    })
  }

  startSection("Glossary")
  pages.push(
    ...paginate([
      line("Glossary", { font: "bold", size: 16 }),
      ...severityOrder.flatMap((severity) => [
        line(`${GLOSSARY[severity].plain} (${severity})`, { font: "bold", gapBefore: 6 }),
        ...wrapText(GLOSSARY[severity].meaning).map((text) => line(text)),
        ...wrapText(`Next step: ${GLOSSARY[severity].nextStep}`).map((text) => line(text)),
      ]),
    ]),
  )

  // The findings index points at pages already laid out, so it is built last (before the TOC,
  // whose own length shifts every page number).
  if (findingEntries.length > 0) {
    sections.push({ title: "Findings index", index: pages.length, level: 1 })
    const offset = tocOffset(sections)
    pages.push(...paginate(findingIndexLines(findingEntries, offset)))
  }
  const offset = tocOffset(sections)
  pages.splice(1, 0, ...tocPages(sections, offset))
  for (const section of sections) {
    const page = pages[section.index + offset]
    if (page !== undefined) {
      page.bookmarks = [{ title: section.title, level: section.level }, ...(page.bookmarks ?? [])]
    }
  }
  return pages
}

export function renderPdf(input: PdfReportInput): Uint8Array {
  const { report } = input
  return renderPages(buildPdfPages(input), {
    title: "OpenScan security report",
    author: "OpenScan",
    subject: `Security scan report for ${report.target.id} (${report.target.kind})`,
    keywords: `security, scan, ${report.target.kind}`,
    creator: "OpenScan",
    producer: "OpenScan",
  })
}

/** Exported for docs: the order the PDF's "do this first" list inherits. */
export const PDF_RELEVANCE_KEYS = RELEVANCE_KEYS
