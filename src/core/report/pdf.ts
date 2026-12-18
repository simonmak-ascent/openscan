/**
 * A deterministic, zero-dependency PDF 1.4 writer and the OpenScan report layout.
 *
 * Deliberately minimal: base-14 Courier (0.6 em per glyph) at 9 pt gives 92 columns inside the
 * A4 text width, so wrapping needs no font metrics; content streams stay uncompressed so a test
 * can read the text back; no creation date is written, and every input is sorted, so the same run
 * renders byte-identical output. Strings escape `(`, `)` and `\`, and encode bytes as octal.
 */
import { GLOSSARY, RELEVANCE_KEYS } from "../glossary.ts"
import type { Finding } from "../findings.ts"
import { OWASP_2025, type OwaspId } from "../owasp.ts"
import { prioritySignals } from "../relevance.ts"
import type { TraceEvent } from "../trace.ts"
import type { ToolInfo } from "../tools.ts"
import type { Overview } from "./overview.ts"
import type { ScanReport } from "./json.ts"

export const PAGE_WIDTH = 595
export const PAGE_HEIGHT = 842
export const MARGIN = 36
export const COLUMNS = 92
export const FONT_SIZE = 9
export const LINE_HEIGHT = 11
const LINES_PER_PAGE = Math.floor((PAGE_HEIGHT - 2 * MARGIN) / LINE_HEIGHT)
const TOOLS_PER_PAGE = 20

export interface PdfTextLine {
  text: string
  font?: "regular" | "bold"
  size?: number
  gapBefore?: number
  /** When set, the line becomes a clickable URI annotation. */
  link?: string
}

export interface PdfPageSpec {
  lines: PdfTextLine[]
}

export interface PdfReportInput {
  report: ScanReport
  overview: Overview
  tools: ToolInfo[]
  trace?: TraceEvent[]
}

// --- text ----------------------------------------------------------------------------------

/** WinAnsi-safe escaping: the three PDF metacharacters, and octal for anything non-printable. */
export function escapePdfText(text: string): string {
  let out = ""
  for (const char of text) {
    const code = char.codePointAt(0) ?? 63
    if (char === "(" || char === ")" || char === "\\") out += `\\${char}`
    else if (code < 32 || code > 126) out += code <= 255 ? `\\${code.toString(8).padStart(3, "0")}` : "?"
    else out += char
  }
  return out
}

/** Word-wrap to `columns`, hard-splitting a word that cannot fit. */
export function wrapText(text: string, columns = COLUMNS): string[] {
  const lines: string[] = []
  let current = ""
  for (const word of text.split(/\s+/)) {
    if (word === "") continue
    if (current === "") {
      current = word
    } else if (current.length + 1 + word.length <= columns) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word
    }
    while (current.length > columns) {
      lines.push(current.slice(0, columns))
      current = current.slice(columns)
    }
  }
  if (current !== "") lines.push(current)
  return lines.length > 0 ? lines : [""]
}

function line(text: string, options: Omit<PdfTextLine, "text"> = {}): PdfTextLine {
  return { text, ...options }
}

/** Split a long line list into pages by height; a page never overflows the MediaBox. */
export function paginate(lines: PdfTextLine[]): PdfPageSpec[] {
  const pages: PdfPageSpec[] = []
  let current: PdfTextLine[] = []
  let height = 0
  for (const item of lines) {
    const size = item.size ?? FONT_SIZE
    const itemHeight = (item.gapBefore ?? 0) + size * 1.2
    if (current.length > 0 && (height + itemHeight > PAGE_HEIGHT - 2 * MARGIN || current.length >= LINES_PER_PAGE)) {
      pages.push({ lines: current })
      current = []
      height = 0
    }
    current.push(item)
    height += itemHeight
  }
  if (current.length > 0) pages.push({ lines: current })
  return pages
}

// --- the writer ----------------------------------------------------------------------------

interface RenderedPage {
  content: string
  links: { uri: string; y: number; width: number }[]
}

function renderPage(page: PdfPageSpec): RenderedPage {
  const operations: string[] = []
  const links: RenderedPage["links"] = []
  let y = PAGE_HEIGHT - MARGIN
  for (const item of page.lines) {
    const size = item.size ?? FONT_SIZE
    y -= (item.gapBefore ?? 0) + size * 1.2
    const font = item.font === "bold" ? "/F2" : "/F1"
    operations.push(
      `BT ${font} ${size} Tf ${MARGIN} ${y.toFixed(2)} Td (${escapePdfText(item.text)}) Tj ET`,
    )
    if (item.link !== undefined) {
      links.push({ uri: item.link, y, width: item.text.length * size * 0.6 })
    }
  }
  return { content: operations.join("\n"), links }
}

export function renderPages(pages: PdfPageSpec[]): Uint8Array {
  const objects: string[] = []
  const add = (body: string): number => {
    objects.push(body)
    return objects.length
  }
  const catalogId = add("")
  const pagesId = add("")
  const fontRegular = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
  )
  const fontBold = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
  )

  const kids: number[] = []
  for (const page of pages) {
    const rendered = renderPage(page)
    const contentId = add(
      `<< /Length ${Buffer.byteLength(rendered.content, "latin1")} >>\nstream\n${rendered.content}\nendstream`,
    )
    const annots = rendered.links.map((link) =>
      add(
        `<< /Type /Annot /Subtype /Link /Rect [${MARGIN} ${(link.y - 2).toFixed(2)} ${(MARGIN + link.width).toFixed(2)} ${(link.y + 10).toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfText(link.uri)}) >> >>`,
      ),
    )
    const pageId = add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R${
        annots.length > 0 ? ` /Annots [${annots.map((id) => `${id} 0 R`).join(" ")}]` : ""
      } >>`,
    )
    kids.push(pageId)
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${kids.length} >>`

  let body = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"
  const offsets: number[] = []
  for (const [index, object] of objects.entries()) {
    offsets.push(body.length)
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xrefOffset = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return new Uint8Array(Buffer.from(body, "latin1"))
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

function findingBlock(finding: Finding, tool: ToolInfo | undefined): PdfTextLine[] {
  const signals = prioritySignals(finding)
  const lines: PdfTextLine[] = [
    line(finding.title, { font: "bold", size: 12 }),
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
  if (finding.evidence.length > 0) lines.push(line(`Evidence: ${finding.evidence.join(", ")}`))
  return lines
}

export function buildPdfPages(input: PdfReportInput): PdfPageSpec[] {
  const { report, overview, tools } = input
  const toolById = new Map(tools.map((tool) => [tool.id, tool]))
  const pages: PdfPageSpec[] = []

  pages.push({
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

  for (const finding of report.findings) pages.push(...paginate(findingBlock(finding, toolById.get(finding.plugin))))

  if (report.asvsCoverage !== undefined) {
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
  return pages
}

export function renderPdf(input: PdfReportInput): Uint8Array {
  return renderPages(buildPdfPages(input))
}

/** Exported for docs: the order the PDF's "do this first" list inherits. */
export const PDF_RELEVANCE_KEYS = RELEVANCE_KEYS
