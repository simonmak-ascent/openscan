#!/usr/bin/env node
// Static-serve smoke check for the OpenScan GitHub Pages landing page (docs/).
// Emulates GitHub Pages' /openscan/ base path with no dependencies beyond node:http/node:fs.

import { createServer } from "node:http"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, normalize, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const docsDir = join(root, "docs")
const assetsDir = join(docsDir, "assets")
const indexHtml = join(docsDir, "index.html")

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
}

function sendFile(res, file) {
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
    res.end("not found")
    return
  }
  res.writeHead(200, { "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" })
  res.end(readFileSync(file))
}

const server = createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname)
  if (pathname === "/") {
    res.writeHead(308, { location: "/openscan/" })
    res.end()
    return
  }
  if (pathname === "/openscan" || pathname === "/openscan/") {
    sendFile(res, indexHtml)
    return
  }
  if (pathname.startsWith("/openscan/assets/")) {
    const rel = normalize(pathname.slice("/openscan/assets/".length))
    const file = join(assetsDir, rel)
    if (!file.startsWith(assetsDir + sep)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
      res.end("not found")
      return
    }
    sendFile(res, file)
    return
  }
  if (pathname.startsWith("/openscan/")) {
    // GitHub Pages' Jekyll build renders docs/<name>.md at <name>.html.
    const rel = pathname.slice("/openscan/".length)
    if (rel.endsWith(".html")) {
      const mdFile = join(docsDir, rel.replace(/\.html$/, ".md"))
      if (mdFile.startsWith(docsDir + sep) && existsSync(mdFile)) {
        res.writeHead(200, { "content-type": CONTENT_TYPES[".html"] })
        res.end(`<!doctype html><html lang="en"><body><h1>${rel}</h1></body></html>`)
        return
      }
    }
  }
  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
  res.end("not found")
})

const failures = []
const fail = (message) => failures.push(message)

try {
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("server has no TCP address")
  const base = `http://127.0.0.1:${address.port}`

  const rootResponse = await fetch(`${base}/`, { redirect: "manual" })
  if (rootResponse.status < 300 || rootResponse.status >= 400) fail(`/ returned ${rootResponse.status}`)
  if (rootResponse.headers.get("location") !== "/openscan/") {
    fail(`/ redirect location is ${rootResponse.headers.get("location")}`)
  }

  const pageResponse = await fetch(`${base}/openscan/`)
  if (pageResponse.status !== 200) fail(`/openscan/ returned ${pageResponse.status}`)
  const contentType = pageResponse.headers.get("content-type") ?? ""
  if (!contentType.startsWith("text/html")) fail(`/openscan/ content-type is ${contentType}`)
  const page = await pageResponse.text()
  const h1Count = (page.match(/<h1\b/gi) ?? []).length
  if (h1Count !== 1) fail(`/openscan/ has ${h1Count} <h1> elements, expected 1`)

  const localRefs = new Set()
  for (const match of page.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gi)) {
    const raw = match[1] ?? ""
    if (raw === "" || raw.startsWith("#")) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    localRefs.add(raw)
  }
  for (const ref of localRefs) {
    const response = await fetch(`${base}/openscan/${ref}`)
    if (response.status !== 200) {
      fail(`local reference ${ref} returned ${response.status}`)
      continue
    }
    const type = response.headers.get("content-type") ?? ""
    if (ref.endsWith(".css") && !type.startsWith("text/css")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".html") && !type.startsWith("text/html")) fail(`${ref} content-type is ${type}`)
    await response.text()
  }

  if (localRefs.size === 0) fail("no local references found in docs/index.html")
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
} finally {
  await new Promise((resolve) => server.close(resolve))
}

if (failures.length > 0) {
  for (const message of failures) console.error(`docs-site smoke: FAIL - ${message}`)
  process.exit(1)
}
console.log("docs-site smoke: ok")
