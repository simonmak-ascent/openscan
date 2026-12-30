#!/usr/bin/env node
// Generate safe example reports from a real offline `--plugin lab` scan.
// Dependency-free; rewrites absolute host paths to repo-relative values, makes the PDF
// ASCII/UTF-8-safe with the same byte length, and validates the PDF xref structure.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const examplesDir = join(root, "docs", "examples")
const OUT = {
  json: join(examplesDir, "lab-report.json"),
  sarif: join(examplesDir, "lab-report.sarif"),
  pdf: join(examplesDir, "lab-report.pdf"),
}
const PDF_MAX_BYTES = 200_000
const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /FLAG\{[^}]*\}/,
]
const ABS_PATH_RE = /(?:^|[\s"'(=:])(?:\/(?:home|tmp|Users|var|opt|root|mnt|workspace|private)\/|[A-Za-z]:[\\/])/

function posix(p) {
  return p.split(sep).join("/")
}

function stripRepoPath(value, reps) {
  let next = value
  for (const [abs, rel] of reps) {
    if (next === abs) next = rel
    else if (next.startsWith(abs + "/") || next.startsWith(abs + "\\")) {
      next = posix(next.slice(abs.length + 1))
    }
  }
  return next
}

function rewriteStrings(value, reps) {
  if (typeof value === "string") return stripRepoPath(value, reps)
  if (Array.isArray(value)) return value.map((item) => rewriteStrings(item, reps))
  if (value !== null && typeof value === "object") {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = rewriteStrings(item, reps)
    return out
  }
  return value
}

function collectStrings(value, out = []) {
  if (typeof value === "string") out.push(value)
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out)
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) collectStrings(item, out)
  return out
}

function pdfAscii(body) {
  // The writer emits "%PDF-1.4\n%<4 non-ASCII bytes>\n". Replace the 4 comment bytes with
  // exactly 4 ASCII bytes, preserving every byte offset and the xref table.
  const marker = "%PDF-1.4\n%"
  const start = body.indexOf(marker)
  if (start === -1) throw new Error("PDF header not found")
  const commentStart = start + marker.length
  const commentEnd = body.indexOf("\n", commentStart)
  const comment = body.slice(commentStart, commentEnd)
  if (comment.length !== 4) throw new Error(`unexpected PDF binary comment length ${comment.length}`)
  return body.slice(0, commentStart) + "----" + body.slice(commentEnd)
}

function rewritePdf(raw, reps) {
  let body = raw.toString("latin1")
  body = pdfAscii(body)
  for (const [abs, rel] of reps) {
    const prefix = abs.endsWith("/") || abs.endsWith("\\") ? abs : `${abs}/`
    body = body.replaceAll(prefix, rel).replaceAll(abs, rel)
  }
  // The changes line depends on the authoring machine's run history; pin it to the no-baseline
  // wording, matching the JSON example where `summary.changes` is dropped.
  body = body.replace(
    /\(\d+ new \\267 \d+ known \\\(already present in the previous run\\\)\)/g,
    "(No baseline comparison available for this target.)",
  )
  body = body.replace(/\(First seen: \d{4}-\d{2}-\d{2}\)/g, "(First seen: YYYY-MM-DD)")
  // Rebuild objects, updating stream lengths and xref offsets after the shorter relative paths.
  const headerMatch = /^(%PDF-\d\.\d\r?\n%[^\n]*\n)/.exec(body)
  if (!headerMatch) throw new Error("PDF header is malformed")
  const header = headerMatch[1]
  const xrefAt = body.lastIndexOf("\nxref\n")
  if (xrefAt === -1) throw new Error("PDF xref table is missing")
  const objectArea = body.slice(header.length, xrefAt + 1)
  const objects = []
  const objRe = /(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g
  let match
  let consumed = 0
  while ((match = objRe.exec(objectArea)) !== null) {
    if (match.index !== consumed) throw new Error("PDF object order is not contiguous")
    consumed = objRe.lastIndex
    let objectBody = match[2] ?? ""
    const streamMatch = /^<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream$/.exec(objectBody)
    if (streamMatch) {
      const content = streamMatch[2] ?? ""
      const length = Buffer.byteLength(content, "latin1")
      objectBody = `<< /Length ${length} >>\nstream\n${content}\nendstream`
    }
    objects.push(objectBody)
  }
  if (consumed !== objectArea.length) throw new Error("PDF object area has trailing bytes")
  const rootMatch = /\/Root (\d+) 0 R/.exec(body)
  if (!rootMatch) throw new Error("PDF trailer has no /Root")
  let out = header
  const offsets = []
  for (const [i, objectBody] of objects.entries()) {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${objectBody}\nendobj\n`
  }
  const xrefOffset = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${rootMatch[1]} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(out, "latin1")
}

export function validatePdf(bytes) {
  const findings = []
  if (bytes.length > PDF_MAX_BYTES) findings.push(`pdf exceeds ${PDF_MAX_BYTES} bytes`)
  for (const byte of bytes) {
    if (byte > 0x7f) {
      findings.push("pdf contains non-ASCII/non-UTF-8 byte")
      break
    }
  }
  const body = bytes.toString("latin1")
  if (!body.startsWith("%PDF-")) findings.push("pdf does not start with %PDF-")
  if (/\(Where: \/[A-Za-z]/.test(body)) findings.push("pdf finding location path is absolute")
  if (SECRET_PATTERNS.some((re) => re.test(body))) findings.push("pdf contains a secret-like or lab-flag value")
  if (ABS_PATH_RE.test(body)) findings.push("pdf contains an absolute host path")
  if (/(?:^|[/\\])(?:\.openscan|evidence)(?:[/\\]|$)/.test(body)) findings.push("pdf contains a raw .openscan or evidence path")
  const startMatch = /startxref\n(\d+)\n%%EOF\n$/.exec(body)
  if (!startMatch) {
    findings.push("pdf startxref/%%EOF is missing")
    return findings
  }
  const xrefAt = Number(startMatch[1])
  if (body.slice(xrefAt, xrefAt + 5) !== "xref\n") {
    findings.push("pdf startxref does not point to the xref table")
    return findings
  }
  const trailerMatch = /trailer\n<< \/Size (\d+) \/Root (\d+) 0 R >>\nstartxref\n/.exec(body.slice(xrefAt))
  if (!trailerMatch) {
    findings.push("pdf trailer is malformed")
    return findings
  }
  const size = Number(trailerMatch[1])
  const lines = body.slice(xrefAt + 5).split("\n")
  const countMatch = /^0 (\d+)$/.exec(lines[0] ?? "")
  if (!countMatch) {
    findings.push("pdf xref subsection header is malformed")
    return findings
  }
  const count = Number(countMatch[1])
  if (count !== size) findings.push("pdf xref count does not match trailer /Size")
  const entries = lines.slice(2, 2 + count - 1)
  for (let i = 0; i < entries.length; i += 1) {
    const m = /^(\d{10}) 00000 n $/.exec(entries[i] ?? "")
    if (!m) {
      findings.push(`pdf xref entry ${i + 1} is malformed`)
      continue
    }
    const offset = Number(m[1])
    if (!body.startsWith(`${i + 1} 0 obj\n`, offset)) {
      findings.push(`pdf xref offset for object ${i + 1} does not match`)
    }
  }
  if (findings.length === 0) {
    const objectCount = (body.match(/\n\d+ 0 obj\n/g) ?? []).length
    if (objectCount !== count - 1) findings.push("pdf object count does not match xref")
    for (const m of body.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
      const declared = Number(m[1])
      const actual = Buffer.byteLength(m[2] ?? "", "latin1")
      if (declared !== actual) findings.push("pdf stream /Length does not match its content")
    }
  }
  return findings
}

function validateJson(path) {
  const findings = []
  const text = readFileSync(path, "utf8")
  if (SECRET_PATTERNS.some((re) => re.test(text))) findings.push("json contains a secret-like or lab-flag value")
  if (ABS_PATH_RE.test(text)) findings.push("json contains an absolute host path")
  if (/(?:^|[/\\])(?:\.openscan|evidence)(?:[/\\]|$)/.test(text)) findings.push("json contains a raw .openscan or evidence path")
  const parsed = JSON.parse(text)
  if (!Array.isArray(parsed.findings)) findings.push("json findings[] is missing")
  if (parsed.summary === null || typeof parsed.summary !== "object") findings.push("json summary is missing")
  if (parsed.target?.path !== "targets/owasp-lab") findings.push("json target.path is not the repo-relative target")
  for (const finding of parsed.findings ?? []) {
    const file = finding?.location?.file
    if (typeof file === "string" && (file.startsWith("/") || /^[A-Za-z]:[\\/]/.test(file))) {
      findings.push(`json finding location is absolute: ${file}`)
    }
  }
  return findings
}

function validateSarif(path) {
  const findings = []
  const text = readFileSync(path, "utf8")
  if (SECRET_PATTERNS.some((re) => re.test(text))) findings.push("sarif contains a secret-like or lab-flag value")
  if (ABS_PATH_RE.test(text)) findings.push("sarif contains an absolute host path")
  if (/(?:^|[/\\])(?:\.openscan|evidence)(?:[/\\]|$)/.test(text)) findings.push("sarif contains a raw .openscan or evidence path")
  const parsed = JSON.parse(text)
  if (parsed.version !== "2.1.0") findings.push("sarif version is not 2.1.0")
  if (!Array.isArray(parsed.runs) || parsed.runs.length === 0) findings.push("sarif runs[] is missing")
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const driverVersion = parsed.runs?.[0]?.tool?.driver?.version
  if (driverVersion !== pkg.version) {
    findings.push(`sarif OpenScan driver version ${String(driverVersion)} does not match package.json ${pkg.version}`)
  }
  for (const run of parsed.runs ?? []) {
    for (const result of run.results ?? []) {
      for (const loc of result.locations ?? []) {
        const uri = loc?.physicalLocation?.artifactLocation?.uri
        if (typeof uri === "string" && (uri.startsWith("/") || /^[A-Za-z]:[\\/]/.test(uri))) {
          findings.push(`sarif artifact location is absolute: ${uri}`)
        }
      }
    }
  }
  return findings
}

function checkExisting() {
  const findings = []
  for (const [kind, path] of Object.entries(OUT)) {
    if (!existsSync(path)) {
      findings.push(`${posix(relative(root, path))}: missing`)
      continue
    }
    if (kind === "json") findings.push(...validateJson(path))
    if (kind === "sarif") findings.push(...validateSarif(path))
    if (kind === "pdf") findings.push(...validatePdf(readFileSync(path)))
  }
  if (findings.length > 0) {
    for (const finding of findings) console.error(`example reports: ${finding}`)
    console.error(`example reports: FAIL (${findings.length} finding(s))`)
    process.exit(1)
  }
  console.log("example reports: ok (3 files checked)")
}

function runScan(format, output) {
  const result = spawnSync(
    process.execPath,
    ["src/cli.ts", "scan", "--target", "targets/owasp-lab", "--plugin", "lab", "--format", format, "--output", output],
    { cwd: root, encoding: "utf8", timeout: 240_000 },
  )
  if (result.status !== 0) {
    throw new Error(`scan --format ${format} failed (exit ${String(result.status)}): ${result.stderr?.slice(-500) ?? ""}`)
  }
}

function generate() {
  const repoReal = join(root)
  const reps = [
    [repoReal, ""],
    [root, ""],
  ]
    .filter(([abs]) => abs.length > 0)
    .sort((a, b) => b[0].length - a[0].length)
  const tmp = mkdtempSync(join(tmpdir(), "openscan-examples-"))
  try {
    const raw = {
      json: join(tmp, "lab-report.json"),
      sarif: join(tmp, "lab-report.sarif"),
      pdf: join(tmp, "lab-report.pdf"),
    }
    runScan("json", raw.json)
    runScan("sarif", raw.sarif)
    runScan("pdf", raw.pdf)
    const clean = {
      json: join(tmp, "clean.json"),
      sarif: join(tmp, "clean.sarif"),
      pdf: join(tmp, "clean.pdf"),
    }
    const jsonObj = rewriteStrings(JSON.parse(readFileSync(raw.json, "utf8")), reps)
    // Baseline comparison depends on the authoring machine's run history; drop it so the
    // committed example is deterministic everywhere.
    for (const finding of jsonObj.findings ?? []) {
      delete finding.newSinceBaseline
      delete finding.firstSeen
    }
    if (jsonObj.summary !== undefined) delete jsonObj.summary.changes
    writeFileSync(clean.json, `${JSON.stringify(jsonObj, null, 2)}\n`, "utf8")
    const sarifObj = rewriteStrings(JSON.parse(readFileSync(raw.sarif, "utf8")), reps)
    for (const run of sarifObj.runs ?? []) {
      for (const result of run.results ?? []) delete result.baselineState
    }
    writeFileSync(clean.sarif, `${JSON.stringify(sarifObj, null, 2)}\n`, "utf8")
    writeFileSync(clean.pdf, rewritePdf(readFileSync(raw.pdf), reps))
    // Validate in temp before writing docs/examples; fail loudly rather than leave bad output.
    const findings = [
      ...validateJson(clean.json),
      ...validateSarif(clean.sarif),
      ...validatePdf(readFileSync(clean.pdf)),
    ]
    if (findings.length > 0) {
      for (const finding of findings) console.error(`example reports: ${finding}`)
      console.error(`example reports: FAIL (${findings.length} finding(s))`)
      process.exitCode = 1
      return
    }
    mkdirSync(examplesDir, { recursive: true })
    writeFileSync(OUT.json, readFileSync(clean.json))
    writeFileSync(OUT.sarif, readFileSync(clean.sarif))
    writeFileSync(OUT.pdf, readFileSync(clean.pdf))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  console.log("example reports: generated 3 files in docs/examples")
}

const args = new Set(process.argv.slice(2))
if (args.has("--check")) checkExisting()
else generate()
