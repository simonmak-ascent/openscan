/**
 * Nikto reports → web findings, from the JSON and the XML format.
 *
 * The plugin asks for XML: nikto's JSON writer is intermittent (it has produced 0-byte reports
 * against a live target) and nikto before 2.6 cannot write JSON at all, while XML exists in every
 * version and wraps item fields in CDATA before 2.6. The JSON reader is kept because `nikto-json`
 * is a published parser id that third-party manifests may name.
 *
 * Nikto's JSON shape changed across releases (2.6.0 was breaking), so the JSON reader is tolerant:
 * it accepts an array of entries or a host object carrying `vulnerabilities`, and reads the id,
 * message, URI and OSVDB fields by their documented names. The XML reader is bounded and never
 * resolves the DTD or expands an entity: only the predefined and numeric references are decoded,
 * and text inside CDATA is taken literally. Nikto reports no severity, so a finding is `medium`
 * unless the message names a level.
 */
import { ParseError } from "./index.ts"
import type { RawFinding, Severity } from "../plugin.ts"

interface NiktoEntry {
  id?: string
  osvdbid?: string
  msg?: string
  message?: string
  uri?: string
  url?: string
  method?: string
}

const LEVEL_WORDS: [RegExp, Severity][] = [
  [/\bCVE-\d{4}-\d+\b/i, "high"],
  [/\b(remote code execution|command execution|sql injection|os command|xss|cross-site scripting)\b/i, "high"],
  [/\bcritical\b/i, "critical"],
  [/\bhigh\b/i, "high"],
  [/\bmedium\b/i, "medium"],
  [/\blow\b/i, "low"],
  [/\binfo\b/i, "info"],
]

const MAX_MESSAGE = 200
const MAX_ID = 100
const MAX_URI = 2048

/** Byte cap on an XML report: the same 10 MiB the runner caps tool output at. */
export const MAX_XML_BYTES = 10 * 1024 * 1024
/** Item cap on an XML report, so a hostile document cannot make the parser do unbounded work. */
export const MAX_XML_ITEMS = 10_000

function severityOf(message: string): Severity {
  for (const [pattern, severity] of LEVEL_WORDS) if (pattern.test(message)) return severity
  return "medium"
}

function entriesOf(doc: unknown): NiktoEntry[] {
  if (Array.isArray(doc)) {
    const rows: NiktoEntry[] = []
    for (const item of doc) {
      if (item !== null && typeof item === "object" && Array.isArray((item as { vulnerabilities?: unknown }).vulnerabilities)) {
        rows.push(...((item as { vulnerabilities: NiktoEntry[] }).vulnerabilities))
      } else if (item !== null && typeof item === "object") {
        rows.push(item as NiktoEntry)
      }
    }
    return rows
  }
  if (doc !== null && typeof doc === "object") {
    const vulnerabilities = (doc as { vulnerabilities?: unknown }).vulnerabilities
    if (Array.isArray(vulnerabilities)) return vulnerabilities as NiktoEntry[]
  }
  throw new ParseError("nikto-json: no vulnerability entries in the report")
}

function toRawFindings(entries: NiktoEntry[]): RawFinding[] {
  return entries.map((entry) => {
    const message = (entry.msg ?? entry.message ?? "Nikto finding").slice(0, MAX_MESSAGE)
    const location = entry.uri ?? entry.url
    return {
      rule: entry.id ?? entry.osvdbid ?? "nikto",
      title: "Nikto finding",
      severity: severityOf(message),
      message,
      ...(location !== undefined ? { url: location } : {}),
    }
  })
}

export function parseNikto(text: string): RawFinding[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    throw new ParseError("nikto-json: output is not JSON")
  }
  return toRawFindings(entriesOf(doc))
}

interface CdataSpan {
  start: number
  end: number
}

/**
 * One left-to-right lexer over the raw report: XML comments become spaces (same length, so
 * offsets survive) and CDATA spans are recorded as half-open [start, end) offsets. Whichever
 * construct starts first wins, so a `<![CDATA[` inside a comment and a `<!--` inside CDATA are
 * both literal text. Linear in the document length.
 */
function scanMarkup(text: string): { body: string; spans: CdataSpan[] } {
  const parts: string[] = []
  const spans: CdataSpan[] = []
  let at = 0
  // Cached so an absent marker is not re-searched from `at` on every iteration.
  let comment = text.indexOf("<!--", at)
  let cdata = text.indexOf("<![CDATA[", at)
  for (;;) {
    if (cdata !== -1 && (comment === -1 || cdata < comment)) {
      const close = text.indexOf("]]>", cdata + 9)
      const end = close === -1 ? text.length : close + 3
      spans.push({ start: cdata, end })
      parts.push(text.slice(at, end))
      at = end
      cdata = text.indexOf("<![CDATA[", at)
      if (comment !== -1 && comment < at) comment = text.indexOf("<!--", at)
      continue
    }
    if (comment === -1) {
      parts.push(text.slice(at))
      return { body: parts.join(""), spans }
    }
    const close = text.indexOf("-->", comment + 4)
    const end = close === -1 ? text.length : close + 3
    parts.push(text.slice(at, comment), " ".repeat(end - comment))
    at = end
    comment = text.indexOf("<!--", at)
    if (cdata !== -1 && cdata < at) cdata = text.indexOf("<![CDATA[", at)
  }
}

/** The span containing `position`, by binary search over the ordered spans. */
function spanAt(spans: CdataSpan[], position: number): CdataSpan | undefined {
  let low = 0
  let high = spans.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const span = spans[middle]
    if (span === undefined) return undefined
    if (position < span.start) high = middle - 1
    else if (position >= span.end) low = middle + 1
    else return span
  }
  return undefined
}

/**
 * indexOf, but a hit inside CDATA or at/after `to` is not a hit: server text inside CDATA is
 * opaque, never markup, and the search stays inside the item it was given.
 */
function findOutsideCdata(
  text: string,
  spans: CdataSpan[],
  needle: string,
  from: number,
  to: number = text.length,
): number {
  let at = from
  for (;;) {
    const hit = text.indexOf(needle, at)
    if (hit === -1 || hit >= to) return -1
    const span = spanAt(spans, hit)
    if (span === undefined) return hit
    at = span.end
  }
}

/** Strip tags with a linear scan: `<[^>]*>` backtracks quadratically on a run of bare `<`. */
function stripTags(text: string): string {
  let out = ""
  let at = 0
  for (;;) {
    const open = text.indexOf("<", at)
    if (open === -1) return out + text.slice(at)
    const close = text.indexOf(">", open + 1)
    if (close === -1) return out + text.slice(at)
    out += text.slice(at, open)
    at = close + 1
  }
}

const ENTITY_DECLARATION = /<!ENTITY/gi

/** Whether the document declares an entity anywhere outside CDATA (comments are blanked). */
function declaresEntities(text: string, spans: CdataSpan[]): boolean {
  for (const match of text.matchAll(ENTITY_DECLARATION)) {
    if (spanAt(spans, match.index) === undefined) return true
  }
  return false
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const ENTITY = /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-z]+));/g

/** Decode the predefined and numeric references only; any other `&name;` stays literal. */
function decodeEntities(text: string): string {
  return text.replace(
    ENTITY,
    (whole, decimal: string | undefined, hex: string | undefined, name: string | undefined) => {
      const code =
        decimal !== undefined
          ? Number(decimal)
          : hex !== undefined
            ? Number.parseInt(hex, 16)
            : undefined
      if (code !== undefined) {
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
      }
      return name !== undefined && Object.hasOwn(NAMED_ENTITIES, name)
        ? (NAMED_ENTITIES[name] ?? whole)
        : whole
    },
  )
}

/**
 * The text of the first `<tag>` inside [from, to): CDATA content is literal, anything else has
 * its tags stripped and its entities decoded, and the result is capped.
 */
function fieldText(
  text: string,
  spans: CdataSpan[],
  tag: string,
  from: number,
  to: number,
  cap: number,
): string | undefined {
  const open = findOutsideCdata(text, spans, `<${tag}`, from, to)
  if (open === -1) return undefined
  const openEnd = text.indexOf(">", open)
  if (openEnd === -1 || openEnd >= to) return undefined
  const close = findOutsideCdata(text, spans, `</${tag}`, openEnd + 1, to)
  if (close === -1) return undefined
  const raw = text.slice(openEnd + 1, close)
  const cdata = raw.indexOf("<![CDATA[")
  if (cdata !== -1) {
    const end = raw.indexOf("]]>", cdata + 9)
    return (end === -1 ? raw.slice(cdata + 9) : raw.slice(cdata + 9, end)).slice(0, cap)
  }
  return decodeEntities(stripTags(raw)).slice(0, cap)
}

export function parseNiktoXml(text: string): RawFinding[] {
  if (Buffer.byteLength(text, "utf8") > MAX_XML_BYTES) {
    throw new ParseError("nikto-xml: report exceeds the size cap")
  }
  const { body, spans } = scanMarkup(text)
  if (declaresEntities(body, spans)) {
    throw new ParseError("nikto-xml: entity declarations are not supported")
  }
  if (!body.includes("<niktoscans") && !body.includes("<niktoscan")) {
    throw new ParseError("nikto-xml: not a Nikto XML report")
  }
  const entries: NiktoEntry[] = []
  let at = 0
  for (;;) {
    const open = findOutsideCdata(body, spans, "<item", at)
    if (open === -1) break
    const boundary = body[open + 5]
    if (boundary === undefined) break
    if (!/[\s>/]/.test(boundary)) {
      at = open + 5
      continue
    }
    const openEnd = body.indexOf(">", open)
    if (openEnd === -1) throw new ParseError("nikto-xml: unterminated item")
    if (body[openEnd - 1] === "/") {
      at = openEnd + 1
      continue
    }
    const close = findOutsideCdata(body, spans, "</item", openEnd + 1)
    if (close === -1) throw new ParseError("nikto-xml: unterminated item")
    const closeEnd = body.indexOf(">", close)
    if (closeEnd === -1) throw new ParseError("nikto-xml: unterminated item")
    if (entries.length >= MAX_XML_ITEMS) throw new ParseError("nikto-xml: item cap exceeded")
    const id = /\bid\s*=\s*"([^"]*)"/.exec(body.slice(open, openEnd + 1))?.[1]
    const message = fieldText(body, spans, "description", openEnd + 1, close, MAX_MESSAGE)
    const uri = fieldText(body, spans, "uri", openEnd + 1, close, MAX_URI)
    entries.push({
      ...(id !== undefined ? { id: id.slice(0, MAX_ID) } : {}),
      ...(message !== undefined ? { msg: message } : {}),
      ...(uri !== undefined ? { uri } : {}),
    })
    at = closeEnd + 1
  }
  return toRawFindings(entries)
}
