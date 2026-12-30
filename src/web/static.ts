/** Static UI assets: a fixed map from URL path to a file that travels with the code. */
import fs from "node:fs"
import type http from "node:http"
import path from "node:path"

export const PUBLIC_FILES: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
  "/favicon.svg": "favicon.svg",
}

export const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
}

/** Serve one public file; HEAD sends headers only. Returns false for a path not in the map. */
export function serveStatic(res: http.ServerResponse, pathname: string, method: "GET" | "HEAD"): boolean {
  const name = PUBLIC_FILES[pathname]
  if (name === undefined) return false
  // UI assets travel with the code, not with the scanned workspace.
  const file = path.join(import.meta.dirname, "public", name)
  res.writeHead(200, {
    "content-type": CONTENT_TYPES[path.extname(name)] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  })
  if (method === "HEAD") res.end()
  else res.end(fs.readFileSync(file))
  return true
}
