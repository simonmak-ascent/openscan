/**
 * The redacted projection: the only finding data that may leave the machine.
 *
 * Raw evidence, stdout/stderr logs, work files and source excerpts are never read. Fields are
 * whitelisted, secrets are scrubbed, control characters removed and every string capped.
 */
import { severityRank, type Finding } from "../findings.ts"
import { AI_LIMITS } from "./schema.ts"

export interface ProjectedFinding {
  id: string
  plugin: string
  rule: string
  title: string
  severity: Finding["severity"]
  message: string
  location: Finding["location"]
  owasp?: string
  cwe: string[]
  remediation?: string
  confidence?: number
}

const PRIVATE_KEY_BLOCK =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----|$)/g
const TOKEN_PATTERNS: RegExp[] = [
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /sk_live_[0-9a-zA-Z]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /Bearer\s+[A-Za-z0-9._~+/-]{16,}=*/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
]
// The keyword may sit inside an identifier: DB_PASSWORD=, AWS_SECRET_ACCESS_KEY=, MY_API_KEY=.
const SECRET_WORD_SOURCE =
  "(?:password|passwd|passphrase|(?<![A-Za-z])pwd\\b|(?<![A-Za-z])pass\\b|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|(?:signing|encryption|master)[_-]?key|credential|cookie|authorization)"
const SECRET_WORD = new RegExp(SECRET_WORD_SOURCE, "gi")
const SECRET_AT_EOL = new RegExp(`${SECRET_WORD_SOURCE}[^A-Za-z0-9]*$`, "i")
// After a keyword: the rest of the key, quotes and spaces, then `:`/`=` or a value. Bounded so the
// scan stays linear (the keyword is found by a plain global scan, not nested quantifiers).
// After a keyword: the rest of the key then `:`/`=`, or one whitespace-separated value. The
// whitespace branch cannot cross whitespace, so prose after a keyword is not treated as a key.
// Both windows are bounded (512) so the scan stays linear.
// The suffix scan is bounded: a longer key is redacted fail-closed, so a match costs O(IDENT_WINDOW).
const IDENT_WINDOW = 512
const IDENT_TAIL = /[A-Za-z0-9_.\-\]\)\['"`}*]/

/**
 * End of the key-and-separator on this line, or null when no keyword carries a separator.
 *
 * The keyword is first extended to the end of its enclosing token (identifier suffix, closing
 * quote or bracket), so `| "password" | value |` and `secret_key | value` are seen whole. Then a
 * `:`/`=`, adjacent punctuation, or a value-shaped token decides where the value starts.
 */
function keyCut(line: string): number | null {
  SECRET_WORD.lastIndex = 0
  for (let match = SECRET_WORD.exec(line); match !== null; match = SECRET_WORD.exec(line)) {
    const flag = /(?:^|[\s"'[(])--?[A-Za-z0-9_-]*$/.test(line.slice(0, match.index))
    let end = match.index + match[0].length
    let extended = 0
    while (end < line.length && extended < IDENT_WINDOW && IDENT_TAIL.test(line[end]!)) {
      end += 1
      extended += 1
    }
    // A key too long to scan is fail-closed: redact from here rather than guess.
    if (extended === IDENT_WINDOW) return end
    const rest = line.slice(end)
    const sep = /^[\s"'`]*?[:=]/.exec(rest)
    if (sep !== null) return end + sep[0].length
    const punct = (
      flag ? /^\s*(?:[,;]|->|!=|[<>|])\s*/ : /^(?:\s*[,;](?=\S)|\s*(?:->|!=|[<>|])\s*)/
    ).exec(rest)
    if (punct !== null) return end + punct[0].length
    const value = (flag ? /^\s+\S/ : /^\s+(?:"[^"]*"|'[^']*'|(?=[^\s]*\d)[^\s]+)/).exec(rest)
    // `value` only proved a value-shaped token exists: cut before it, after the whitespace.
    if (value !== null) return end + value[0].search(/\S/)
  }
  return null
}

// Connection-string credentials: scheme://user:password@host (empty user and @ in the password too).
// The scheme is bounded: an unbounded prefix is quadratic on a long run that never reaches `://`.
const URL_USERINFO = /([a-z][a-z0-9+.-]{0,31}:\/\/)([^/\s:]*):([^/\s]*)@/gi
// Keep newline and tab; drop every other C0 control (CR included, so CRLF becomes LF) and DEL.
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g

/** Normalise line endings and drop C0 controls (newline and tab kept) and DEL. */
export function stripControl(text: string): string {
  return text.replace(CONTROL, "")
}

/**
 * Fail closed after a secret-bearing key: the rest of that line is redacted, and everything after
 * it is redacted to the end of the field. Over-redacting a finding message is safe; guessing where
 * a value ends is not (every shape tried so far: brackets, quotes, block scalars, dedents).
 */
function redactKeyBlocks(text: string): string {
  const out: string[] = []
  let block = false
  for (const line of text.split("\n")) {
    const indent = line.length - line.trimStart().length
    if (block) {
      out.push(line.trim() === "" ? "" : `${line.slice(0, indent)}[REDACTED]`)
      continue
    }
    const cut = keyCut(line)
    if (cut === null) {
      // A secret keyword at end of line, or a YAML explicit key (`? password`), names a value below.
      SECRET_WORD.lastIndex = 0
      if (SECRET_AT_EOL.test(line) || (/^\s*\?/.test(line) && SECRET_WORD.test(line))) block = true
      out.push(line)
      continue
    }
    out.push(`${line.slice(0, cut)}[REDACTED]`)
    // Fail closed: whatever followed the key may continue on later lines.
    block = true
  }
  return out.join("\n")
}

/**
 * Scrub secret-shaped values and control characters. Deterministic.
 *
 * Matching runs on a normalised view: controls dropped (a NUL between a key and its `=` must not
 * defeat a pattern and then be removed) and escaped quotes unescaped (so `\"password\"` is a key).
 */
export function redactSecrets(text: string): string {
  // Unescape every backslash run before a quote: a doubly escaped `{\\"password\\": ...}` is a key too.
  let out = stripControl(text).replace(/\\+(["'])/g, "$1")
  out = out.replace(PRIVATE_KEY_BLOCK, "[REDACTED]")
  for (const pattern of TOKEN_PATTERNS) out = out.replace(pattern, "[REDACTED]")
  out = out.replace(URL_USERINFO, "$1$2:[REDACTED]@")
  return redactKeyBlocks(out)
}

function cap(text: string, max: number): string {
  // Only `max` characters are ever sent, so redact a bounded head. That keeps every pattern
  // linear-time on arbitrarily long tool-supplied fields without narrowing what a key may look like.
  const head = text.length > max * 4 ? text.slice(0, max * 4) : text
  const clean = redactSecrets(head)
  return clean.length > max ? clean.slice(0, max) : clean
}

/** Whitelisted, redacted, capped. The returned object's keys are the whole egress contract. */
export function projectFinding(finding: Finding): ProjectedFinding {
  const projected: ProjectedFinding = {
    id: cap(finding.id, 128),
    plugin: cap(finding.plugin, 64),
    rule: cap(finding.rule, AI_LIMITS.titleChars),
    title: cap(finding.title, AI_LIMITS.titleChars),
    severity: finding.severity,
    message: cap(finding.message, AI_LIMITS.messageChars),
    location: {
      ...(finding.location.file === undefined ? {} : { file: cap(finding.location.file, AI_LIMITS.titleChars) }),
      ...(finding.location.line === undefined ? {} : { line: finding.location.line }),
      ...(finding.location.column === undefined ? {} : { column: finding.location.column }),
      ...(finding.location.url === undefined ? {} : { url: cap(finding.location.url, AI_LIMITS.messageChars) }),
    },
    cwe: finding.cwe.slice(0, 20).map((entry) => cap(entry, 50)),
  }
  if (finding.owasp !== undefined) projected.owasp = cap(finding.owasp, 50)
  if (finding.remediation !== undefined) {
    projected.remediation = cap(finding.remediation, AI_LIMITS.remediationChars)
  }
  if (finding.confidence !== undefined) projected.confidence = finding.confidence
  return projected
}

/** Most severe first, ties by id, so the same input always yields the same request. */
export function selectFindings(
  findings: Finding[],
  max: number,
): { selected: Finding[]; omitted: number } {
  const sorted = [...findings].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.id.localeCompare(b.id),
  )
  return { selected: sorted.slice(0, max), omitted: Math.max(0, sorted.length - max) }
}
