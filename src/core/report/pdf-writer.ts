/**
 * The deterministic, zero-dependency PDF 1.4 writer.
 *
 * Base-14 Courier (0.6 em per glyph) at 9 pt gives 92 columns inside the A4 text width, so
 * wrapping needs no font metrics; content streams stay uncompressed so a test can read the text
 * back; no creation date is written, and every input is sorted, so the same input renders
 * byte-identical output. Strings escape `(`, `)` and `\`, and encode bytes as octal.
 */

export const PAGE_WIDTH = 595
export const PAGE_HEIGHT = 842
export const MARGIN = 36
export const COLUMNS = 92
export const FONT_SIZE = 9
export const LINE_HEIGHT = 11
export const LINES_PER_PAGE = Math.floor((PAGE_HEIGHT - 2 * MARGIN) / LINE_HEIGHT)
/** Base-14 Courier is monospaced at 0.6 em per glyph. */
const GLYPH_WIDTH = 0.6

export interface PdfTextLine {
  text: string
  font?: "regular" | "bold"
  size?: number
  gapBefore?: number
  /** When set, the line becomes a clickable URI annotation. */
  link?: string
  /** When set, the line links to this 0-based page index instead. */
  pageLink?: number
  /** When set, a filled bar this many glyph widths wide is drawn after the text. */
  bar?: number
}

/** A text line with its optional styling; the layout builds every page from these. */
export function line(text: string, options: Omit<PdfTextLine, "text"> = {}): PdfTextLine {
  return { text, ...options }
}

export interface PdfBookmark {
  title: string
  /** 1 = section, 2 = subsection. Defaults to 1. */
  level?: number
}

export interface PdfPageSpec {
  lines: PdfTextLine[]
  /** Outline entries that start on this page. */
  bookmarks?: PdfBookmark[]
  /** Draw the running header and the "Page X of Y" footer. Defaults to true; the cover says false. */
  chrome?: boolean
}

export interface PdfDocumentInfo {
  title?: string
  author?: string
  subject?: string
  keywords?: string
  creator?: string
  producer?: string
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

interface RenderedLink {
  uri?: string
  page?: number
  y: number
  width: number
}

interface RenderedPage {
  content: string
  links: RenderedLink[]
}

function textOperation(text: string, x: number, y: number, font: string, size: number): string {
  return `BT ${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfText(text)}) Tj ET`
}

function renderPage(page: PdfPageSpec, index: number, total: number): RenderedPage {
  const operations: string[] = []
  const links: RenderedLink[] = []
  let y = PAGE_HEIGHT - MARGIN
  for (const item of page.lines) {
    const size = item.size ?? FONT_SIZE
    y -= (item.gapBefore ?? 0) + size * 1.2
    const font = item.font === "bold" ? "/F2" : "/F1"
    operations.push(textOperation(item.text, MARGIN, y, font, size))
    if (item.bar !== undefined && item.bar > 0) {
      const barX = MARGIN + item.text.length * size * GLYPH_WIDTH + 6
      const barWidth = item.bar * size * GLYPH_WIDTH
      operations.push(`0.25 0.25 0.25 rg ${barX.toFixed(2)} ${y.toFixed(2)} ${barWidth.toFixed(2)} ${size.toFixed(2)} re f 0 g`)
    }
    if (item.link !== undefined) links.push({ uri: item.link, y, width: item.text.length * size * GLYPH_WIDTH })
    if (item.pageLink !== undefined) links.push({ page: item.pageLink, y, width: item.text.length * size * GLYPH_WIDTH })
  }
  if (page.chrome !== false) {
    operations.unshift(textOperation("OpenScan security report", MARGIN, PAGE_HEIGHT - 24, "/F1", 8))
    const footer = `Page ${index + 1} of ${total}`
    const x = (PAGE_WIDTH - footer.length * 8 * GLYPH_WIDTH) / 2
    operations.push(textOperation(footer, x, 20, "/F1", 8))
  }
  return { content: operations.join("\n"), links }
}

interface OutlineNode {
  title: string
  pageId: number
  level: number
  children: OutlineNode[]
}

function infoObject(info: PdfDocumentInfo): string {
  const entries: [string, string | undefined][] = [
    ["Title", info.title],
    ["Author", info.author],
    ["Subject", info.subject],
    ["Keywords", info.keywords],
    ["Creator", info.creator],
    ["Producer", info.producer],
  ]
  const parts = entries
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `/${name} (${escapePdfText(value!)})`)
  return `<< ${parts.join(" ")} >>`
}

export function renderPages(pages: PdfPageSpec[], info?: PdfDocumentInfo): Uint8Array {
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

  // Page objects are reserved first: an internal link (the table of contents) points forward.
  const pageIds = pages.map(() => add(""))
  const rendered = pages.map((page, index) => renderPage(page, index, pages.length))

  pages.forEach((_page, index) => {
    const page = rendered[index]!
    const pageId = pageIds[index]!
    const contentId = add(
      `<< /Length ${Buffer.byteLength(page.content, "latin1")} >>\nstream\n${page.content}\nendstream`,
    )
    const annots = page.links.map((link) =>
      add(
        link.page !== undefined
          ? `<< /Type /Annot /Subtype /Link /Rect [${MARGIN} ${(link.y - 2).toFixed(2)} ${(MARGIN + link.width).toFixed(2)} ${(link.y + 10).toFixed(2)}] /Border [0 0 0] /Dest [${pageIds[link.page] ?? pageId} 0 R /Fit] >>`
          : `<< /Type /Annot /Subtype /Link /Rect [${MARGIN} ${(link.y - 2).toFixed(2)} ${(MARGIN + link.width).toFixed(2)} ${(link.y + 10).toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfText(link.uri ?? "")}) >> >>`,
      ),
    )
    objects[pageId - 1] =
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R${
        annots.length > 0 ? ` /Annots [${annots.map((id) => `${id} 0 R`).join(" ")}]` : ""
      } >>`
  })

  // The outline: bookmarks nest by level, in document order.
  const bookmarks = pages.flatMap((page, index) =>
    (page.bookmarks ?? []).map((bookmark) => ({
      title: bookmark.title,
      level: bookmark.level ?? 1,
      pageId: pageIds[index]!,
    })),
  )
  let outlineId: number | undefined
  if (bookmarks.length > 0) {
    const roots: OutlineNode[] = []
    const stack: OutlineNode[] = []
    for (const bookmark of bookmarks) {
      const node: OutlineNode = { ...bookmark, children: [] }
      while (stack.length > 0 && stack[stack.length - 1]!.level >= node.level) stack.pop()
      const parent = stack[stack.length - 1]
      if (parent === undefined) roots.push(node)
      else parent.children.push(node)
      stack.push(node)
    }
    outlineId = add("")
    const emit = (nodes: OutlineNode[], parentId: number): { first: number; last: number } => {
      const ids = nodes.map(() => add(""))
      nodes.forEach((node, index) => {
        const children = node.children.length === 0 ? undefined : emit(node.children, ids[index]!)
        const parts = [
          `/Title (${escapePdfText(node.title)})`,
          `/Parent ${parentId} 0 R`,
          `/Dest [${node.pageId} 0 R /Fit]`,
          ...(index > 0 ? [`/Prev ${ids[index - 1]} 0 R`] : []),
          ...(index < nodes.length - 1 ? [`/Next ${ids[index + 1]} 0 R`] : []),
          ...(children === undefined
            ? []
            : [`/First ${children.first} 0 R`, `/Last ${children.last} 0 R`, `/Count ${node.children.length}`]),
        ]
        objects[ids[index]! - 1] = `<< ${parts.join(" ")} >>`
      })
      return { first: ids[0]!, last: ids[ids.length - 1]! }
    }
    const top = emit(roots, outlineId)
    objects[outlineId - 1] =
      `<< /Type /Outlines /First ${top.first} 0 R /Last ${top.last} 0 R /Count ${bookmarks.length} >>`
  }
  const infoId = info === undefined ? undefined : add(infoObject(info))

  objects[catalogId - 1] =
    `<< /Type /Catalog /Pages ${pagesId} 0 R${outlineId === undefined ? "" : ` /Outlines ${outlineId} 0 R`} >>`
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`

  let body = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"
  const offsets: number[] = []
  for (const [index, object] of objects.entries()) {
    offsets.push(body.length)
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xrefOffset = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R${infoId === undefined ? "" : ` /Info ${infoId} 0 R`} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return new Uint8Array(Buffer.from(body, "latin1"))
}

// --- report navigation ---------------------------------------------------------------------

export function tocPages(sections: { title: string; index: number }[], offset: number): PdfPageSpec[] {
  const lines: PdfTextLine[] = [line("Contents", { font: "bold", size: 16 })]
  for (const section of sections) {
    const number = String(section.index + offset + 1)
    const dots = ".".repeat(Math.max(1, COLUMNS - section.title.length - number.length - 2))
    lines.push(line(`${section.title} ${dots} ${number}`, { pageLink: section.index + offset, gapBefore: 6 }))
  }
  const pages = paginate(lines)
  if (pages[0] !== undefined) pages[0] = { ...pages[0], bookmarks: [{ title: "Contents" }] }
  return pages
}

/** The number of contents pages, which is also the offset every body page number gains. */
export function tocOffset(sections: { title: string; index: number }[]): number {
  let offset = 1
  for (;;) {
    const length = tocPages(sections, offset).length
    if (length === offset) return offset
    offset = length
  }
}

/** The findings index: one line per finding, numbered, linked to its page. */
export function findingIndexLines(
  entries: { number: number; title: string; severity: string; owasp?: string; page: number }[],
  offset: number,
): PdfTextLine[] {
  const lines: PdfTextLine[] = [line("Findings index", { font: "bold", size: 16 })]
  for (const entry of entries) {
    const page = String(entry.page + offset + 1)
    const head = `${String(entry.number).padStart(3)} ${entry.severity.padEnd(8)} ${(entry.owasp ?? "unmapped").padEnd(9)} `
    // head + title + " " + dots + " " + page is at most COLUMNS, with at least one dot.
    const fixed = head.length + page.length + 2
    const room = Math.max(8, COLUMNS - fixed - 1)
    const title = entry.title.length > room ? entry.title.slice(0, room) : entry.title
    const dots = ".".repeat(Math.max(1, COLUMNS - fixed - title.length))
    lines.push(line(`${head}${title} ${dots} ${page}`, { pageLink: entry.page + offset }))
  }
  return lines
}

