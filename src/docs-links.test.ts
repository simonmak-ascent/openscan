import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const root = fileURLToPath(new URL("..", import.meta.url))
const docsDir = join(root, "docs")

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}

const allFiles = walk(docsDir)
const files = allFiles.filter((file) => /\.(?:md|html)$/.test(file))
const rel = (file: string): string => relative(docsDir, file).split(sep).join("/")
const relFiles = new Set(allFiles.map(rel))
const markdown = files.filter((file) => file.endsWith(".md"))

/** Custom permalink → source page, from front matter (`permalink: /guides/...`). */
const permalinks = new Map<string, string>()
for (const file of markdown) {
  const match = /^permalink:\s*\/?(\S+)\s*$/m.exec(readFileSync(file, "utf8"))
  if (match?.[1] !== undefined) permalinks.set(match[1], rel(file))
}
const publicPages = markdown.filter((file) => !/^sitemap:\s*false\s*$/m.test(readFileSync(file, "utf8")))

/** Local link targets of one page, as docs-relative paths where they point under docs/. */
function linksOf(file: string): string[] {
  let text = readFileSync(file, "utf8")
  if (file.endsWith(".md")) {
    text = text.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "")
  }
  // A layout renders into the page that uses it: default at the site root, guide one level down.
  const base = file.endsWith(".md") ? dirname(file) : file.endsWith("guide.html") ? join(docsDir, "guides") : docsDir
  const refs = [...text.matchAll(/(?:href|src)="([^"]*)"/g)].map((match) => match[1] ?? "")
  if (file.endsWith(".md")) refs.push(...[...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? ""))
  const targets: string[] = []
  for (const ref of refs) {
    if (ref === "" || ref.startsWith("#") || ref.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(ref)) continue
    if (ref.includes("{{") || ref.includes("{%")) continue
    const target = ref.split("#")[0]?.split("?")[0] ?? ""
    if (target === "") continue
    if (target.startsWith("/openscan/")) targets.push(target.slice("/openscan/".length) || "index.html")
    else if (!target.startsWith("/")) targets.push(relative(docsDir, join(base, target)).split(sep).join("/"))
  }
  return targets
}

function resolves(target: string): boolean {
  if (relFiles.has(target)) return true
  if (target.endsWith(".html") && relFiles.has(target.replace(/\.html$/, ".md"))) return true
  if (permalinks.has(target)) return true
  return existsSync(join(docsDir, target))
}

describe("the docs link graph", () => {
  it("resolves every local link in every page and layout", () => {
    const broken = files.flatMap((file) =>
      linksOf(file)
        .filter((target) => !resolves(target))
        .map((target) => `${rel(file)} -> ${target}`),
    )
    expect(broken).toEqual([])
  })

  it("reaches every public page from the landing page", () => {
    const seen = new Set(["index.html"])
    const queue = ["index.html"]
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      for (const target of linksOf(join(docsDir, next))) {
        const page = target.endsWith(".md")
          ? target
          : target.endsWith(".html") && relFiles.has(target.replace(/\.html$/, ".md"))
            ? target.replace(/\.html$/, ".md")
            : permalinks.get(target)
        if (page !== undefined && !seen.has(page)) {
          seen.add(page)
          queue.push(page)
        }
      }
    }
    expect(publicPages.map(rel).filter((page) => !seen.has(page))).toEqual([])
  })
})
