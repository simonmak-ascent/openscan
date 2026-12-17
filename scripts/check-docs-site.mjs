#!/usr/bin/env node
// Static-serve smoke check for the OpenScan GitHub Pages landing page (docs/).
// Emulates GitHub Pages' /openscan/ base path with no dependencies beyond node:http/node:fs.

import { createServer } from "node:http"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, extname, join, normalize, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const docsDir = join(root, "docs")
const assetsDir = join(docsDir, "assets")
const indexHtml = join(docsDir, "index.html")

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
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
  if (pathname === "/openscan" || pathname === "/openscan/" || pathname === "/openscan/index.html") {
    sendFile(res, indexHtml)
    return
  }
  if (pathname === "/openscan/llms.txt" || pathname === "/openscan/404.html") {
    sendFile(res, join(docsDir, pathname.slice("/openscan/".length)))
    return
  }
  if (pathname.startsWith("/openscan/guides/")) {
    const guidesDir = join(docsDir, "guides")
    const rel = normalize(pathname.slice("/openscan/guides/".length))
    const file = join(guidesDir, rel)
    if (!file.startsWith(guidesDir + sep)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
      res.end("not found")
      return
    }
    if (rel.endsWith(".pdf")) {
      sendFile(res, file)
      return
    }
    if (rel.endsWith(".html")) {
      const mdFile = join(guidesDir, rel.replace(/\.html$/, ".md"))
      if (mdFile.startsWith(guidesDir + sep) && existsSync(mdFile)) {
        res.writeHead(200, { "content-type": CONTENT_TYPES[".html"] })
        res.end(`<!doctype html><html lang="en"><body><h1>${rel}</h1></body></html>`)
        return
      }
    }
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
    // GitHub Pages' Jekyll build renders docs/<name>.md at <name>.html; unknown paths use 404.html.
    const rel = pathname.slice("/openscan/".length)
    if (rel.endsWith(".html")) {
      const mdFile = join(docsDir, rel.replace(/\.html$/, ".md"))
      if (mdFile.startsWith(docsDir + sep) && existsSync(mdFile)) {
        res.writeHead(200, { "content-type": CONTENT_TYPES[".html"] })
        res.end(`<!doctype html><html lang="en"><body><h1>${rel}</h1></body></html>`)
        return
      }
    }
    const notFound = join(docsDir, "404.html")
    if (existsSync(notFound)) {
      res.writeHead(404, { "content-type": CONTENT_TYPES[".html"] })
      res.end(readFileSync(notFound))
      return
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

  // Layout references: relative only, each resolves under /openscan/.
  const layoutFile = join(docsDir, "_layouts", "default.html")
  const layout = existsSync(layoutFile) ? readFileSync(layoutFile, "utf8") : ""
  if (layout === "") fail("docs/_layouts/default.html is missing")
  const layoutRefs = new Set()
  for (const match of layout.matchAll(/(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const raw = (match[1] ?? match[2] ?? "").replace(/\{\{\s*['"](\/?[^'"]*)['"]\s*\|\s*relative_url\s*\}\}/g, (_m, p) => p.replace(/^\//, ""))
    if (raw === "" || raw.startsWith("#") || /\{\{|\{%/.test(raw)) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (raw.startsWith("/")) {
      fail(`layout reference ${raw} is root-absolute or protocol-relative`)
      continue
    }
    layoutRefs.add(raw.split("#")[0].split("?")[0])
  }
  if (layoutRefs.size === 0) fail("no local references found in docs/_layouts/default.html")
  for (const ref of layoutRefs) {
    if (ref === "") continue
    const response = await fetch(`${base}/openscan/${ref}`)
    if (response.status !== 200) {
      fail(`layout reference ${ref} returned ${response.status}`)
      continue
    }
    const type = response.headers.get("content-type") ?? ""
    if (ref.endsWith(".css") && !type.startsWith("text/css")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".html") && !type.startsWith("text/html")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".js") && !type.startsWith("application/javascript")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".svg") && !type.startsWith("image/svg+xml")) fail(`${ref} content-type is ${type}`)
    await response.text()
  }

  // Guide layout references resolve relative to /openscan/guides/.
  const guideLayoutFile = join(docsDir, "_layouts", "guide.html")
  const guideLayout = existsSync(guideLayoutFile) ? readFileSync(guideLayoutFile, "utf8") : ""
  if (guideLayout === "") fail("docs/_layouts/guide.html is missing")
  for (const tag of guideLayout.match(/<(?:img|source|iframe|link)\b[^>]*>/gi) ?? []) {
    const relMatch = /\brel="([^"]*)"/i.exec(tag)
    const relTokens = relMatch ? relMatch[1].toLowerCase().split(/\s+/) : []
    const assetLink = /^<link\b/i.test(tag)
      ? relTokens.some((token) => ["stylesheet", "preload", "icon", "manifest", "prefetch"].includes(token))
      : true
    if (assetLink && /(?:href|src)\s*=\s*"(?:https?:)?\/\//i.test(tag)) {
      fail(`guide layout has an external asset reference: ${tag.slice(0, 80)}`)
    }
  }
  const guideLayoutRefs = new Set()
  for (const match of guideLayout.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/gi)) {
    const raw = match[1] ?? ""
    if (raw === "" || raw.startsWith("#") || /\{\{|\{%/.test(raw)) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue
    if (raw.startsWith("/")) {
      fail(`guide layout reference ${raw} is root-absolute or protocol-relative`)
      continue
    }
    const target = raw.split("#")[0].split("?")[0]
    if (target === "") continue
    const resolved = target.startsWith("../") ? target.slice(3) : `guides/${target}`
    guideLayoutRefs.add(resolved)
  }
  for (const ref of guideLayoutRefs) {
    const response = await fetch(`${base}/openscan/${ref}`)
    if (response.status !== 200) {
      fail(`guide layout reference ${ref} returned ${response.status}`)
      continue
    }
    const type = response.headers.get("content-type") ?? ""
    if (ref.endsWith(".css") && !type.startsWith("text/css")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".html") && !type.startsWith("text/html")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".js") && !type.startsWith("application/javascript")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".svg") && !type.startsWith("image/svg+xml")) fail(`${ref} content-type is ${type}`)
    if (ref.endsWith(".pdf") && !type.startsWith("application/pdf")) fail(`${ref} content-type is ${type}`)
    await response.text()
  }

  for (const script of ["assets/mermaid.min.js", "assets/diagrams.js"]) {
    const scriptResponse = await fetch(`${base}/openscan/${script}`)
    const scriptType = scriptResponse.headers.get("content-type") ?? ""
    const scriptBody = await scriptResponse.text()
    if (scriptResponse.status !== 200) fail(`/openscan/${script} returned ${scriptResponse.status}`)
    if (!scriptType.startsWith("application/javascript")) fail(`${script} content-type is ${scriptType}`)
    if (scriptBody.trim() === "") fail(`${script} is empty`)
  }

  const docsCssResponse = await fetch(`${base}/openscan/assets/docs.css`)
  const docsCssType = docsCssResponse.headers.get("content-type") ?? ""
  const docsCssBody = await docsCssResponse.text()
  if (docsCssResponse.status !== 200) fail(`/openscan/assets/docs.css returned ${docsCssResponse.status}`)
  if (!docsCssType.startsWith("text/css")) fail(`docs.css content-type is ${docsCssType}`)
  if (docsCssBody.trim() === "") fail("docs.css is empty")

  const docStems = readdirSync(docsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length))
  if (docStems.length === 0) fail("no docs/*.md pages found")
  for (const stem of docStems) {
    const response = await fetch(`${base}/openscan/${stem}.html`)
    if (response.status !== 200) {
      fail(`doc page ${stem}.html returned ${response.status}`)
      continue
    }
    const type = response.headers.get("content-type") ?? ""
    if (!type.startsWith("text/html")) fail(`${stem}.html content-type is ${type}`)
    await response.text()
  }

  const guideDir = join(docsDir, "guides")
  const guideStems = existsSync(guideDir)
    ? readdirSync(guideDir)
        .filter((name) => name.endsWith(".md"))
        .map((name) => name.slice(0, -".md".length))
    : []
  if (guideStems.length === 0) fail("no docs/guides/*.md pages found")
  for (const stem of guideStems) {
    const pageResponse = await fetch(`${base}/openscan/guides/${stem}.html`)
    if (pageResponse.status !== 200) fail(`guide page ${stem}.html returned ${pageResponse.status}`)
    const pageType = pageResponse.headers.get("content-type") ?? ""
    if (!pageType.startsWith("text/html")) fail(`${stem}.html content-type is ${pageType}`)
    await pageResponse.text()
    const pdfResponse = await fetch(`${base}/openscan/guides/${stem}.pdf`)
    const pdfType = pdfResponse.headers.get("content-type") ?? ""
    const pdfBody = await pdfResponse.text()
    if (pdfResponse.status !== 200) fail(`guide pdf ${stem}.pdf returned ${pdfResponse.status}`)
    if (!pdfType.startsWith("application/pdf")) fail(`${stem}.pdf content-type is ${pdfType}`)
    if (pdfBody.trim() === "") fail(`${stem}.pdf is empty`)
  }

  for (const [ref, expectedType] of [
    ["llms.txt", "text/plain"],
    ["assets/favicon.svg", "image/svg+xml"],
    ["404.html", "text/html"],
  ]) {
    const response = await fetch(`${base}/openscan/${ref}`)
    const type = response.headers.get("content-type") ?? ""
    const text = await response.text()
    if (response.status !== 200) fail(`/openscan/${ref} returned ${response.status}`)
    if (!type.startsWith(expectedType)) fail(`${ref} content-type is ${type}`)
    if (text.trim() === "") fail(`${ref} is empty`)
  }

  const bogus = await fetch(`${base}/openscan/definitely-not-a-page`)
  const bogusBody = await bogus.text()
  if (bogus.status !== 404) fail(`bogus path returned ${bogus.status}, expected 404`)
  if (!bogusBody.includes("noindex")) fail("bogus path did not serve the custom 404 page")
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
