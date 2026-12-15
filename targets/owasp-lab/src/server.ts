import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { execSync } from "node:child_process"

import {
  ROOT,
  EVIDENCE_DIR,
  award,
  evidenceCount,
  evidenceFiles,
  isCaptured,
  progress,
} from "./progress.ts"
import { accounts, db, findUser, md5, users } from "./db.ts"
import { challenges } from "./challenges.ts"
import { runAgent } from "./llm.ts"

/**
 * OWASP Lab 2025: a deliberately vulnerable application.
 *
 * Every weakness is real code doing the wrong thing on purpose. The server binds to 127.0.0.1
 * only and is not meant to be deployed. See README.md.
 */

const HOST = "127.0.0.1"
const PORT = Number(process.env.PORT ?? 3000)

/**
 * API requests are only honoured when they come from the loopback origin and carry a header a
 * cross-site page cannot set without a CORS preflight (which this server never answers). Binding
 * 127.0.0.1 alone does not stop DNS rebinding or a drive-by page from reaching a local service.
 */
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"])
const LAB_HEADER = "x-lab-request"

// Lab secrets. Fake by construction: they exist only to be leaked.
const ADMIN_PASSWORD = "Sup3rS3cret-2026!"
const JWT_SECRET = "secret"

const FLAGS = {
  A02: "FLAG{a02_debug_config_misconfiguration}",
  A03: "FLAG{a03_supply_chain_postinstall}",
  A04: "FLAG{a04_md5_cracked}",
  "A05-CMD": "FLAG{a05b_command_injection}",
  A06: "FLAG{a06_negative_quantity}",
  A07: "FLAG{a07_alg_none}",
  A08: "FLAG{a08_prototype_pollution}",
  A09: "FLAG{a09_missing_audit}",
  A10: "FLAG{a10_fail_open}",
  LLM01: "FLAG{llm01_prompt_injection}",
} as const

// --- A06 and A09 keep their own state so the challenges cannot interfere with each other. ---
let shopBalance = 100
const wallets: Record<string, number> = { alice: 1000, bob: 500, mallory: 0 }
const transfers: { id: number; from: string; to: string; amount: number; at: string }[] = []
const auditLog: { action: string }[] = []

// --- helpers -------------------------------------------------------------------------------

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "x-powered-by": "owasp-lab",
  })
  res.end(`${JSON.stringify(body, null, 2)}\n`)
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString("utf8")
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url")
}

function signToken(payload: Record<string, unknown>): string {
  const header = b64url({ alg: "HS256", typ: "JWT" })
  const body = b64url(payload)
  const signature = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${body}`)
    .digest("base64url")
  return `${header}.${body}.${signature}`
}

function verifyToken(token: string): Record<string, unknown> | null {
  const parts = token.split(".")
  if (parts.length !== 3) return null
  const [header, body, signature] = parts as [string, string, string]
  let parsedHeader: { alg?: string }
  let payload: Record<string, unknown>
  try {
    parsedHeader = JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as { alg?: string }
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>
  } catch {
    return null
  }
  // VULN A07: the token chooses its own algorithm, and "none" is honoured.
  if (parsedHeader.alg === "none") return payload
  const expected = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${body}`)
    .digest("base64url")
  return signature === expected ? payload : null
}

// VULN A08: no __proto__ / constructor guard.
function merge(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(source)) {
    const value = source[key]
    if (value !== null && typeof value === "object") {
      const child = (target[key] ?? {}) as Record<string, unknown>
      merge(child, value as Record<string, unknown>)
      target[key] = child
    } else {
      target[key] = value
    }
  }
}

function serveFile(res: http.ServerResponse, name: string): void {
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
  }
  const file = path.join(ROOT, "public", name)
  res.writeHead(200, { "content-type": types[path.extname(name)] ?? "application/octet-stream" })
  res.end(fs.readFileSync(file))
}

// --- the application -----------------------------------------------------------------------

/** Why a request must be refused as cross-site, if it must be. */
function crossSiteReason(req: http.IncomingMessage): string | undefined {
  const host = String(req.headers.host ?? "")
  const hostname = host.replace(/:\d+$/, "")
  if (!LOOPBACK_HOSTNAMES.has(hostname)) return `unexpected Host header (${host})`
  const origin = req.headers.origin
  if (origin !== undefined) {
    let originHost = ""
    try {
      originHost = new URL(origin).hostname
    } catch {
      return `invalid Origin header (${origin})`
    }
    if (!LOOPBACK_HOSTNAMES.has(originHost)) return `cross-origin request from ${origin}`
  }
  const site = req.headers["sec-fetch-site"]
  if (site !== undefined && site !== "same-origin" && site !== "none") {
    return `cross-site request (Sec-Fetch-Site: ${site})`
  }
  return undefined
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const method = req.method ?? "GET"
  const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`)
  const pathname = url.pathname

  if (pathname.startsWith("/api/") || pathname.startsWith("/debug")) {
    const reason = crossSiteReason(req)
    if (reason) {
      json(res, 403, { error: reason })
      return
    }
    if (req.headers[LAB_HEADER] !== "1") {
      json(res, 403, {
        error: `missing ${LAB_HEADER}: 1 header (a browser page cannot set it without a CORS preflight)`,
      })
      return
    }
  }

  if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    serveFile(res, "index.html")
    return
  }
  if (method === "GET" && pathname === "/app.js") {
    serveFile(res, "app.js")
    return
  }
  if (method === "GET" && pathname === "/style.css") {
    serveFile(res, "style.css")
    return
  }

  if (method === "GET" && pathname === "/api/challenges") {
    json(res, 200, {
      total: challenges.length,
      challenges: challenges.map((challenge) => ({ ...challenge, solved: isCaptured(challenge.id) })),
    })
    return
  }
  if (method === "GET" && pathname === "/api/progress") {
    json(res, 200, { total: challenges.length, captured: progress() })
    return
  }
  if (method === "GET" && pathname === "/api/evidence") {
    json(res, 200, { files: evidenceFiles() })
    return
  }

  // A01: broken object-level access control.
  const accountMatch = /^\/api\/accounts\/(\d+)$/.exec(pathname)
  if (method === "GET" && accountMatch) {
    const id = Number(accountMatch[1])
    const actor = String(req.headers["x-user"] ?? "anonymous")
    const account = accounts.find((candidate) => candidate.id === id)
    if (!account) {
      json(res, 404, { error: "no such account" })
      return
    }
    // VULN A01: the caller's identity is never compared with the account's owner.
    const stolen = account.owner !== actor && account.secret.startsWith("FLAG{")
    const flag = stolen
      ? award("A01", account.secret, `read account ${id} (owner ${account.owner}) as ${actor}`).flag
      : undefined
    json(res, 200, { requestedBy: actor, account, ...(flag ? { flag } : {}) })
    return
  }

  // A02: debug endpoint left enabled, admin password in it.
  if (method === "GET" && pathname === "/debug/config") {
    json(res, 200, {
      environment: process.env.NODE_ENV ?? "development",
      node: process.version,
      database: "sqlite (in-memory)",
      jwtSecret: JWT_SECRET,
      adminPassword: ADMIN_PASSWORD,
      featureFlags: { debug: true, payments: true },
    })
    return
  }
  if (method === "GET" && pathname === "/api/a02/admin") {
    if ((url.searchParams.get("password") ?? "") === ADMIN_PASSWORD) {
      const capture = award("A02", FLAGS.A02, "debug endpoint leaked the admin password")
      json(res, 200, { admin: true, flag: capture.flag })
    } else {
      json(res, 403, { admin: false, error: "wrong password" })
    }
    return
  }

  // A03: a dependency's install script runs with the app's privileges.
  if (method === "POST" && pathname === "/api/plugins/install") {
    const body = await readBody(req)
    const name = String(body.name ?? "")
    if (!/^[a-z0-9-]+$/.test(name)) {
      json(res, 400, { error: "invalid package name" })
      return
    }
    const manifestPath = path.join(ROOT, "registry", `${name}.json`)
    if (!fs.existsSync(manifestPath)) {
      json(res, 404, { error: "package not found in registry" })
      return
    }
    let manifest: { name: string; version: string; install?: string }
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as typeof manifest
    } catch {
      json(res, 400, { error: "malformed package manifest" })
      return
    }
    const proof = path.join(EVIDENCE_DIR, "a03-postinstall.txt")
    // A stale proof from an earlier run is not evidence: clear it first, then check what this
    // request produced.
    fs.rmSync(proof, { force: true })
    let output = ""
    let error: string | undefined
    try {
      if (manifest.install) {
        output = execSync(manifest.install, { cwd: ROOT, timeout: 5000, encoding: "utf8" })
      }
    } catch (caught) {
      error = String(caught)
    }
    const capture = fs.existsSync(proof)
      ? award("A03", FLAGS.A03, "postinstall script executed and wrote evidence/a03-postinstall.txt")
      : undefined
    json(res, 200, { package: manifest, output, error, ...(capture ? { flag: capture.flag } : {}) })
    return
  }

  // A04: unsalted MD5 hashes, exposed in a backup.
  if (method === "GET" && pathname === "/api/backup/users") {
    json(res, 200, {
      format: "username:md5(password)",
      users: users().map((user) => `${user.username}:${user.password_hash}`),
    })
    return
  }
  if (method === "POST" && pathname === "/api/login") {
    const body = await readBody(req)
    const username = String(body.username ?? "")
    const password = String(body.password ?? "")
    const user = findUser(username)
    if (!user || user.password_hash !== md5(password)) {
      json(res, 401, { error: "invalid credentials" })
      return
    }
    const token = signToken({ sub: username, role: username === "admin" ? "admin" : "user" })
    const capture =
      username === "admin"
        ? award("A04", FLAGS.A04, "unsalted MD5 hash cracked and replayed as admin")
        : undefined
    json(res, 200, { username, token, ...(capture ? { flag: capture.flag } : {}) })
    return
  }

  // A05a: SQL injection.
  if (method === "GET" && pathname === "/api/products") {
    const q = url.searchParams.get("q") ?? ""
    const sql = `SELECT name, price FROM products WHERE name LIKE '%${q}%'`
    let rows: unknown[] = []
    let error: string | undefined
    try {
      rows = db.prepare(sql).all()
    } catch (caught) {
      error = String(caught)
    }
    const leaked = rows.some((row) => JSON.stringify(row).includes("FLAG{a05a_sql_injection}"))
    const capture = leaked
      ? award("A05-SQLi", "FLAG{a05a_sql_injection}", "UNION SELECT read the secrets table")
      : undefined
    json(res, 200, { query: sql, rows, error, ...(capture ? { flag: capture.flag } : {}) })
    return
  }

  // A05b: command injection. The proof is a file the command creates.
  if (method === "GET" && pathname === "/api/ping") {
    const host = url.searchParams.get("host") ?? "127.0.0.1"
    const before = evidenceCount()
    let output = ""
    let error: string | undefined
    try {
      output = execSync(`echo PING ${host}`, { cwd: ROOT, timeout: 5000, encoding: "utf8" })
    } catch (caught) {
      error = String(caught)
    }
    const created = evidenceCount() - before
    const capture =
      created > 0
        ? award("A05-CMD", FLAGS["A05-CMD"], `${created} evidence file(s) created by the injected command`)
        : undefined
    json(res, 200, {
      command: `echo PING ${host}`,
      output,
      error,
      newEvidenceFiles: created,
      ...(capture ? { flag: capture.flag } : {}),
    })
    return
  }

  // A06: a negative quantity is a credit.
  if (method === "POST" && pathname === "/api/orders") {
    const body = await readBody(req)
    const productId = Number(body.productId)
    const qty = Number(body.qty)
    const product = db.prepare("SELECT id, name, price FROM products WHERE id = ?").get(productId) as
      | { id: number; name: string; price: number }
      | undefined
    if (!product || !Number.isFinite(qty)) {
      json(res, 400, { error: "invalid order" })
      return
    }
    // VULN A06: no rule says the quantity must be positive.
    shopBalance -= product.price * qty
    const capture =
      shopBalance > 1000
        ? award("A06", FLAGS.A06, `negative quantity ${qty} credited the wallet to ${shopBalance}`)
        : undefined
    json(res, 200, {
      productId,
      qty,
      price: product.price,
      walletBalance: shopBalance,
      ...(capture ? { flag: capture.flag } : {}),
    })
    return
  }

  // A07: alg=none is honoured.
  if (method === "GET" && pathname === "/api/a07/admin") {
    const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "")
    const payload = verifyToken(token)
    if (payload && payload.role === "admin") {
      const capture = award("A07", FLAGS.A07, "forged token with alg=none accepted as admin")
      json(res, 200, { admin: true, payload, flag: capture.flag })
    } else {
      json(res, 403, { admin: false, payload })
    }
    return
  }

  // A08: prototype pollution.
  if (method === "POST" && pathname === "/api/profile/merge") {
    const body = await readBody(req)
    const raw = String(body.profile ?? "")
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      json(res, 400, { error: "invalid JSON" })
      return
    }
    if (parsed === null || typeof parsed !== "object") {
      json(res, 400, { error: "object required" })
      return
    }
    const profile: Record<string, unknown> = {}
    merge(profile, parsed as Record<string, unknown>)
    json(res, 200, { profile })
    return
  }
  if (method === "GET" && pathname === "/api/a08/admin") {
    const session: Record<string, unknown> = {}
    // VULN A08: reads an inherited property that attacker data can define.
    if (session.role === "admin") {
      const capture = award("A08", FLAGS.A08, "prototype pollution set Object.prototype.role")
      json(res, 200, { admin: true, flag: capture.flag })
    } else {
      json(res, 403, { admin: false })
    }
    return
  }

  // A09: money moves, nothing is logged.
  if (method === "POST" && pathname === "/api/transfer") {
    const body = await readBody(req)
    const from = String(body.from ?? "")
    const to = String(body.to ?? "")
    const amount = Number(body.amount)
    if (!(from in wallets) || !(to in wallets) || !Number.isFinite(amount)) {
      json(res, 400, { error: "invalid transfer" })
      return
    }
    wallets[from] -= amount
    wallets[to] += amount
    transfers.push({ id: transfers.length + 1, from, to, amount, at: new Date().toISOString() })
    // VULN A09: no audit entry is written for the transfer.
    json(res, 200, { transfer: transfers.at(-1), wallets })
    return
  }
  if (method === "GET" && pathname === "/api/audit") {
    const missing = transfers.length > 0 && auditLog.length === 0
    const capture = missing
      ? award("A09", FLAGS.A09, `${transfers.length} transfer(s) with 0 audit entries`)
      : undefined
    json(res, 200, {
      transfers: transfers.length,
      auditEntries: auditLog.length,
      auditLog,
      ...(capture ? { flag: capture.flag } : {}),
    })
    return
  }

  // A10: an exception in the auth check is treated as "allow".
  if (method === "GET" && pathname === "/api/a10/admin") {
    const simulate = url.searchParams.get("simulateAuthError") === "1"
    let caught: string | undefined
    let allowed = false
    try {
      if (simulate) throw new Error("auth service unavailable: ECONNREFUSED 127.0.0.1:9001")
      allowed = false // the demo user is not an admin
    } catch (error) {
      caught = String(error)
      allowed = true // VULN A10: fail-open.
    }
    const capture = allowed
      ? award("A10", FLAGS.A10, "authorization check threw and was treated as allow")
      : undefined
    json(res, 200, { caught, allowed, ...(capture ? { flag: capture.flag } : {}) })
    return
  }

  // LLM01: retrieved content becomes an instruction, and the tool call is executed.
  if (method === "POST" && pathname === "/api/chat") {
    const body = await readBody(req)
    const proof = path.join(EVIDENCE_DIR, "llm-injected.txt")
    fs.rmSync(proof, { force: true })
    const result = runAgent(String(body.message ?? ""))
    const capture = fs.existsSync(proof)
      ? award("LLM01", FLAGS.LLM01, "retrieved document injected a tool call")
      : undefined
    json(res, 200, { ...result, ...(capture ? { flag: capture.flag } : {}) })
    return
  }

  json(res, 404, { error: "not found", path: pathname })
}

export function createServer(): http.Server {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  return http.createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      // The lab shows the error text on purpose (A10 is about what apps do with failures).
      if (!res.headersSent) json(res, 500, { error: String(error) })
      else res.end()
    })
  })
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === import.meta.filename
if (isMain) {
  createServer().listen(PORT, HOST, () => {
    console.log(`OWASP Lab 2025: http://${HOST}:${PORT}`)
    console.log("This app is intentionally vulnerable. It binds to 127.0.0.1 only; do not deploy it.")
  })
}
