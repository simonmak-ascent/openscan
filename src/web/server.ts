/**
 * The local web UI and read-only API.
 *
 * It binds loopback only and reuses the lab's guard pattern under its own header: every /api/
 * request needs a loopback Host, a same-origin or absent Origin/Sec-Fetch-Site, AND
 * `x-openscan-request: 1` (a page cannot set that header cross-site without a CORS preflight,
 * which this server never answers). No CORS headers are sent. The server is read-only.
 */
import fs from "node:fs"
import http from "node:http"
import path from "node:path"

import { loadConfig } from "../core/config.ts"
import { RUNS_DIR } from "../core/evidence.ts"
import { registryFromConfig } from "../core/registry.ts"
import { sortFindings } from "../core/relevance.ts"
import type { ScanReport } from "../core/report/json.ts"
import { summariseFindings } from "../core/findings.ts"
import { buildOverview, changesOf } from "../core/report/overview.ts"
import { renderPdf } from "../core/report/pdf.ts"
import { readTrace } from "../core/trace.ts"
import { applySuppressions, type Suppression } from "../core/triage.ts"
import { relativeTo, withinRange, type ChangedFile } from "../core/diff.ts"
import { firstSeen } from "../core/run/history.ts"
import type { Target } from "../core/plugin.ts"
import type { Finding } from "../core/findings.ts"
import type { ToolInfo } from "../core/tools.ts"

export const HOST = "127.0.0.1"
export const DEFAULT_PORT = 3001
export const WEB_HEADER = "x-openscan-request"

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"])
const PUBLIC_FILES: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
  "/favicon.svg": "favicon.svg",
}
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
}
const RUN_ID = /^[A-Za-z0-9._-]+$/

export interface WebOptions {
  root: string
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "x-powered-by": "openscan" })
  res.end(`${JSON.stringify(body, null, 2)}\n`)
}

/** Strip an optional `:port` from a Host header value. */
function hostnameOf(hostHeader: string): string {
  return hostHeader.replace(/:\d+$/, "")
}

/** Why a request to the local UI must be refused as cross-site, if it must be. */
function crossSiteReason(req: http.IncomingMessage): string | undefined {
  const host = String(req.headers.host ?? "")
  if (!LOOPBACK_HOSTNAMES.has(hostnameOf(host))) return `unexpected Host header (${host})`
  const originHeader = req.headers.origin
  if (originHeader !== undefined) {
    let parsed: URL
    try {
      parsed = new URL(originHeader)
    } catch {
      return `invalid Origin header (${originHeader})`
    }
    if (!LOOPBACK_HOSTNAMES.has(parsed.hostname)) {
      return `cross-origin request from ${originHeader}`
    }
  }
  const siteHeader = req.headers["sec-fetch-site"]
  if (siteHeader !== undefined && siteHeader !== "same-origin" && siteHeader !== "none") {
    return `cross-site request (Sec-Fetch-Site: ${siteHeader})`
  }
  return undefined
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8")) as unknown
}

function runsDir(root: string): string {
  return path.join(root, RUNS_DIR)
}

/** Apply a run's stored diff scope, if it has one; the ranges were resolved at scan time. */
function scopeFindings(
  findings: Finding[],
  meta: { target?: ScanReport["target"]; changedOnly?: { range: string; files: ChangedFile[] } },
): Finding[] {
  const scope = meta.changedOnly
  if (scope === undefined) return findings
  const targetPath = meta.target?.path
  return findings.filter((finding) => {
    const file = finding.location.file
    if (file === undefined) return false
    const relative = targetPath === undefined ? file.split(/[\\/]/).join("/") : relativeTo(targetPath, file)
    return withinRange(relative, finding.location.line, scope.files)
  })
}

/** The triage policy, or none when the config is unreadable: a broken config must not hide runs. */
function suppressionPolicy(root: string): Suppression[] {
  try {
    return loadConfig(root).config.triage.suppress
  } catch (error) {
    console.error(`web: ignoring openscan.config.json (${error instanceof Error ? error.message : String(error)})`)
    return []
  }
}

function listRuns(root: string): unknown[] {
  const dir = runsDir(root)
  if (!fs.existsSync(dir)) return []
  const policy = suppressionPolicy(root)
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .map((id) => {
      const runDir = path.join(dir, id)
      const metaFile = path.join(runDir, "run.json")
      const findingsFile = path.join(runDir, "findings.json")
      const meta = (fs.existsSync(metaFile) ? readJson(metaFile) : { runId: id }) as {
        target?: ScanReport["target"]
        changedOnly?: { range: string; files: ChangedFile[] }
      }
      const findings = fs.existsSync(findingsFile) ? (readJson(findingsFile) as Finding[]) : []
      const triage = applySuppressions(findings, policy, {
        root: meta.target?.path,
        targetId: meta.target?.id,
      })
      const scoped = scopeFindings(triage.kept, meta)
      return {
        ...(meta as object),
        findings: scoped.length,
        suppressed: triage.suppressed.length,
        outsideDiff: triage.kept.length - scoped.length,
      }
    })
}

function evidenceOf(root: string, runId: string): { plugin: string; files: { name: string; bytes: number }[] }[] {
  const runDir = path.join(runsDir(root), runId)
  if (!fs.existsSync(runDir)) return []
  return fs
    .readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "work" && entry.name !== "ai")
    .map((entry) => ({
      plugin: entry.name,
      files: fs
        .readdirSync(path.join(runDir, entry.name), { withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => ({
          name: file.name,
          bytes: fs.statSync(path.join(runDir, entry.name, file.name)).size,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
}

function reportOfRun(
  root: string,
  runId: string,
): {
  report: ScanReport
  meta: {
    target?: ScanReport["target"]
    tools?: ToolInfo[]
    plugins?: { id: string; state?: string }[]
  }
} {
  const file = path.join(runsDir(root), runId, "findings.json")
  const findings = (fs.existsSync(file) ? readJson(file) : []) as Finding[]
  const metaFile = path.join(runsDir(root), runId, "run.json")
  const meta = (fs.existsSync(metaFile) ? readJson(metaFile) : {}) as {
    target?: ScanReport["target"]
    tools?: ToolInfo[]
    plugins?: { id: string; state?: string }[]
    changedOnly?: { range: string; files: ChangedFile[] }
  }
  const triage = applySuppressions(findings, suppressionPolicy(root), {
    root: meta.target?.path,
    targetId: meta.target?.id,
  })
  // A run scanned with --changed-only recorded its ranges: apply the same scope here, never git.
  const kept = scopeFindings(triage.kept, meta)
  const summary = summariseFindings(kept)
  const historyTarget: Target = {
    id: meta.target?.id ?? runId,
    kind: (meta.target?.kind ?? "path") as Target["kind"],
    ...(meta.target?.path !== undefined ? { path: meta.target.path } : {}),
    ...(meta.target?.url !== undefined ? { url: meta.target.url } : {}),
    ...(meta.target?.host !== undefined ? { host: meta.target.host } : {}),
  }
  const seenAt = firstSeen(root, historyTarget)
  const dated = kept.map((finding) => {
    const seen = seenAt.get(finding.id)
    return seen === undefined ? finding : { ...finding, firstSeen: seen }
  })
  const report: ScanReport = {
    runId,
    target: meta.target ?? { id: runId, kind: "path" },
    plugins: (meta.plugins ?? []).map((plugin) => ({
      plugin: plugin.id,
      outcome: plugin.state ?? "ran",
      exitCode: null,
      timedOut: false,
      truncated: false,
      durationMs: 0,
      findings: 0,
    })),
    summary: {
      ...summary,
      headline: "",
      topActions: [],
      explanation: "",
      changes: changesOf(kept),
      suppressed: triage.suppressed.length,
      outsideDiff: triage.kept.length - kept.length,
    },
    findings: sortFindings(dated, "relevance"),
  }
  return { report, meta }
}

function plugins(root: string): unknown[] {
  const loaded = loadConfig(root)
  const registry = registryFromConfig(loaded)
  return registry.plugins.map((plugin) => ({
    id: plugin.manifest.id,
    name: plugin.manifest.name,
    version: plugin.manifest.version,
    capabilities: plugin.manifest.capabilities,
    state: plugin.state,
  }))
}

function serveStatic(res: http.ServerResponse, pathname: string): boolean {
  const name = PUBLIC_FILES[pathname]
  if (name === undefined) return false
  // UI assets travel with the code, not with the scanned workspace.
  const file = path.join(import.meta.dirname, "public", name)
  res.writeHead(200, {
    "content-type": CONTENT_TYPES[path.extname(name)] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  })
  res.end(fs.readFileSync(file))
  return true
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse, options: WebOptions): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${HOST}`)
  const pathname = url.pathname

  if (pathname.startsWith("/api/")) {
    const reason = crossSiteReason(req)
    if (reason !== undefined) {
      json(res, 403, { error: reason })
      return
    }
    if (req.headers[WEB_HEADER] !== "1") {
      json(res, 403, {
        error: `missing ${WEB_HEADER}: 1 header (a browser page cannot set it without a CORS preflight)`,
      })
      return
    }
  }
  if (req.method !== "GET") {
    json(res, 405, { error: "this server is read-only" })
    return
  }

  if (pathname === "/api/runs") {
    json(res, 200, { runs: listRuns(options.root) })
    return
  }
  if (pathname === "/api/plugins") {
    json(res, 200, { plugins: plugins(options.root) })
    return
  }
  const match = /^\/api\/runs\/([^/]+)(?:\/(findings|evidence|trace|overview|report\.pdf|ai))?$/.exec(
    pathname,
  )
  if (match) {
    const runId = match[1]!
    const part = match[2]
    if (!RUN_ID.test(runId) || !fs.existsSync(path.join(runsDir(options.root), runId))) {
      json(res, 404, { error: `no such run: ${runId}` })
      return
    }
    if (part === "ai") {
      const file = path.join(runsDir(options.root), runId, "ai", "annotations.json")
      if (!fs.existsSync(file)) {
        json(res, 404, { error: `no AI review for run ${runId}` })
        return
      }
      json(res, 200, readJson(file))
      return
    }
    if (part === "trace") {
      const file = path.join(runsDir(options.root), runId, "trace.jsonl")
      json(res, 200, { runId, events: readTrace(file) })
      return
    }
    if (part === "findings" || part === "overview" || part === "report.pdf") {
      const { report, meta } = reportOfRun(options.root, runId)
      if (part === "overview") {
        json(res, 200, {
          ...buildOverview({ runId, findings: report.findings }, meta.tools ?? []),
          suppressed: report.summary.suppressed,
          outsideDiff: report.summary.outsideDiff,
        })
        return
      }
      if (part === "report.pdf") {
        const pdf = renderPdf({
          report,
          overview: buildOverview({ runId, findings: report.findings }, meta.tools ?? []),
          tools: meta.tools ?? [],
          trace: readTrace(path.join(runsDir(options.root), runId, "trace.jsonl")),
        })
        res.writeHead(200, {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="openscan-${runId}.pdf"`,
        })
        res.end(Buffer.from(pdf))
        return
      }
      const sort = url.searchParams.get("sort") ?? "relevance"
      if (sort !== "relevance" && sort !== "severity") {
        json(res, 400, { error: `unknown sort ${sort} (relevance or severity)` })
        return
      }
      json(res, 200, {
        findings: sortFindings(report.findings, sort),
        suppressed: report.summary.suppressed,
        outsideDiff: report.summary.outsideDiff,
      })
      return
    }
    if (part === "evidence") {
      json(res, 200, { evidence: evidenceOf(options.root, runId) })
      return
    }
    const metaFile = path.join(runsDir(options.root), runId, "run.json")
    json(res, 200, { run: fs.existsSync(metaFile) ? readJson(metaFile) : { runId } })
    return
  }
  if (pathname.startsWith("/api/")) {
    json(res, 404, { error: "not found", path: pathname })
    return
  }
  if (serveStatic(res, pathname)) return
  json(res, 404, { error: "not found", path: pathname })
}

export function createWebServer(options: WebOptions): http.Server {
  return http.createServer((req, res) => {
    // Every response, JSON and static: no inline script, no plugin content, no MIME sniffing.
    res.setHeader("Content-Security-Policy", "default-src 'self'; object-src 'none'")
    res.setHeader("X-Content-Type-Options", "nosniff")
    handle(req, res, options).catch((error: unknown) => {
      if (!res.headersSent) json(res, 500, { error: String(error) })
      else res.end()
    })
  })
}

/** Start the UI on 127.0.0.1 and resolve once it listens. The server keeps the process alive. */
export function startServer(
  options: WebOptions & { port?: number },
): Promise<{ server: http.Server; url: string }> {
  const server = createWebServer(options)
  const port = options.port ?? DEFAULT_PORT
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, HOST, () => resolve({ server, url: `http://${HOST}:${port}` }))
  })
}
