#!/usr/bin/env node
// check-versions — single source of truth checks for container dependency versions.
// Node built-ins only. Modes: --dockerfile [path], --docs [path], --package [path],
// --installed [--package path], --self-test. No flags = dockerfile + docs + package defaults.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const VERSIONS_PATH = path.join(ROOT, "container", "versions.json")

function loadVersions(file = VERSIONS_PATH) {
  return JSON.parse(fs.readFileSync(file, "utf8"))
}

function parseArgs(argv) {
  const modes = []
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith("--")) continue
    const name = arg.slice(2)
    modes.push(name)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith("--")) {
      opts[name] = next
      i += 1
    }
  }
  return { modes, opts }
}

function checkDockerfile(versions, file) {
  const failures = []
  const text = fs.readFileSync(file, "utf8")
  // Every declaration counts: a stale duplicate ARG must not be hidden by a correct later one.
  const args = new Map()
  for (const match of text.matchAll(/^\s*ARG\s+([A-Z0-9_]+)_VERSION=(\S+)/gm)) {
    const name = match[1]
    const values = args.get(name) ?? []
    values.push(match[2])
    args.set(name, values)
  }
  const expectedArgs = new Map()
  for (const dep of versions.dependencies) {
    if (dep.dockerArg !== undefined) expectedArgs.set(dep.dockerArg, dep)
  }
  for (const [name, dep] of expectedArgs) {
    const values = args.get(name)
    if (values === undefined) failures.push(`${file}: missing ARG ${name}_VERSION for ${dep.id}`)
    else {
      for (const value of values) {
        if (value !== dep.version) {
          failures.push(`${file}: ARG ${name}_VERSION=${value} != ${dep.version} (${dep.id})`)
        }
      }
    }
  }
  for (const [name, values] of args) {
    if (!expectedArgs.has(name)) {
      failures.push(`${file}: ARG ${name}_VERSION=${values[0]} maps to no dependency`)
    }
  }
  // The OCI version label's default ARG must equal the release version too.
  const openscan = versions.dependencies.find((dep) => dep.id === "openscan")
  const ociVersions = [...text.matchAll(/^\s*ARG\s+VERSION=(\S+)/gm)].map((match) => match[1])
  if (openscan !== undefined) {
    if (ociVersions.length === 0) failures.push(`${file}: missing ARG VERSION for the OCI version label`)
    // Every declaration counts, like the *_VERSION args above.
    for (const value of ociVersions) {
      if (value !== openscan.version) {
        failures.push(`${file}: ARG VERSION=${value} != ${openscan.version} (openscan)`)
      }
    }
  }
  const base = versions.image.base
  if (base !== undefined) {
    const digest = versions.image.digest
    const froms = [...text.matchAll(/^\s*FROM\s+(\S+)(?:\s+AS\s+\S+)?/gm)].map((m) => m[1])
    const usingBase = froms.filter((ref) => ref.startsWith(base))
    if (usingBase.length === 0) failures.push(`${file}: no FROM uses base image ${base}`)
    for (const ref of usingBase) {
      if (digest !== undefined && digest !== "" && !ref.endsWith(`@${digest}`)) {
        failures.push(`${file}: FROM ${ref} does not pin ${base}@${digest}`)
      }
    }
    if (digest !== undefined && digest !== "") {
      const labelled = /^\s*ARG\s+BASE_DIGEST=(\S+)/m.exec(text)?.[1]
      if (labelled !== digest) {
        failures.push(`${file}: ARG BASE_DIGEST=${labelled ?? "missing"} != ${digest} (image.digest)`)
      }
    }
  }
  return failures
}

function parseDocsTable(text) {
  const start = "<!-- versions-table:start -->"
  const end = "<!-- versions-table:end -->"
  const s = text.indexOf(start)
  const e = text.indexOf(end)
  if (s === -1 || e === -1 || e < s) return null
  const body = text.slice(s + start.length, e)
  const rows = new Map()
  for (const line of body.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed.startsWith("|")) continue
    const cells = trimmed.split("|").slice(1, -1).map((c) => c.trim().replace(/^`|`$/g, ""))
    if (cells.length < 2) continue
    if (/^-+$/.test(cells[0]) || cells[0] === "id" || cells[0] === "dependency") continue
    rows.set(cells[0], cells.slice(1))
  }
  return rows
}

function checkDocs(versions, file) {
  const failures = []
  const text = fs.readFileSync(file, "utf8")
  const rows = parseDocsTable(text)
  if (rows === null) {
    failures.push(`${file}: missing versions-table markers`)
    return failures
  }
  for (const dep of versions.dependencies) {
    const cells = rows.get(dep.id)
    if (cells === undefined) {
      failures.push(`${file}: versions table missing ${dep.id}`)
      continue
    }
    if (cells[0] !== dep.version) {
      failures.push(`${file}: versions table ${dep.id}=${cells[0]} != ${dep.version}`)
    }
    if (dep.source !== undefined && cells[1] !== dep.source) {
      failures.push(`${file}: versions table ${dep.id} source ${cells[1]} != ${dep.source}`)
    }
    if (dep.sha256 !== undefined && !(cells[2] ?? "").includes(dep.sha256)) {
      failures.push(`${file}: versions table ${dep.id} does not record sha256 ${dep.sha256}`)
    }
  }
  for (const id of rows.keys()) {
    if (!versions.dependencies.some((dep) => dep.id === id)) {
      failures.push(`${file}: versions table has unknown id ${id}`)
    }
  }
  return failures
}

function checkPackage(versions, file) {
  const failures = []
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"))
  const openscan = versions.dependencies.find((dep) => dep.id === "openscan")
  if (openscan === undefined) failures.push("versions: missing openscan dependency")
  else if (pkg.version !== openscan.version) {
    failures.push(`${file}: package version ${pkg.version} != openscan ${openscan.version}`)
  }
  return failures
}

function probeDependency(dep) {
  const cmd = dep.versionCommand
  if (!Array.isArray(cmd) || cmd.length === 0) return { ok: false, why: "no versionCommand" }
  const result = spawnSync(cmd[0], cmd.slice(1), { encoding: "utf8", timeout: 30_000 })
  if (result.error !== undefined) return { ok: false, why: String(result.error) }
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim()
  const pattern = new RegExp(dep.versionPattern ?? "")
  if (!pattern.test(output)) {
    return { ok: false, why: `output ${JSON.stringify(output.slice(0, 120))} does not match ${dep.versionPattern}` }
  }
  return { ok: true }
}

export function checkInstalled(versions, packagePath) {
  const failures = []
  for (const dep of versions.dependencies) {
    if (dep.id === "openscan") {
      if (packagePath !== undefined) {
        try {
          const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"))
          if (pkg.version !== dep.version) failures.push(`openscan package ${packagePath} version ${pkg.version} != ${dep.version}`)
        } catch (error) {
          failures.push(`openscan package ${packagePath}: ${String(error)}`)
        }
      }
      continue
    }
    if (dep.unverified === true || dep.version === "unverified") continue
    const probe = probeDependency(dep)
    if (!probe.ok) failures.push(`${dep.id}: ${probe.why}`)
  }
  for (const pkg of versions.aptPackages ?? []) {
    if (pkg.unverified === true || pkg.version === "unverified") continue
    const result = spawnSync("dpkg-query", ["-W", "-f=${Version}", pkg.name], { encoding: "utf8", timeout: 15_000 })
    const installed = (result.stdout ?? "").trim()
    if (result.status !== 0) failures.push(`apt ${pkg.name}: not installed`)
    else if (installed !== pkg.version) failures.push(`apt ${pkg.name}: ${installed} != ${pkg.version}`)
  }
  return failures
}

function selfTest() {
  const failures = []
  const fixture = {
    schemaVersion: 1,
    image: { base: "node:24-bookworm-slim", digest: "sha256:aaaa" },
    aptPackages: [],
    dependencies: [
      { id: "openscan", version: "1.0.0", versionCommand: [], versionPattern: "^1\\.0\\.0$" },
      { id: "demo", version: "2.3.4", dockerArg: "DEMO", versionCommand: ["node", "-e", "console.log('2.3.4')"], versionPattern: "^2\\.3\\.4$" },
    ],
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-versions-"))
  try {
    const dockerfile = path.join(dir, "Dockerfile")
    const docs = path.join(dir, "container.md")
    const pkg = path.join(dir, "package.json")
    const goodDockerfile =
      "ARG VERSION=1.0.0\nARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim@sha256:aaaa AS base\n"
    fs.writeFileSync(dockerfile, goodDockerfile)
    fs.writeFileSync(docs, "<!-- versions-table:start -->\n| id | version |\n|---|---|\n| openscan | 1.0.0 |\n| demo | 2.3.4 |\n<!-- versions-table:end -->\n")
    fs.writeFileSync(pkg, JSON.stringify({ version: "1.0.0" }))

    if (checkDockerfile(fixture, dockerfile).length !== 0) failures.push("self-test: valid dockerfile failed")
    fs.writeFileSync(dockerfile, goodDockerfile.replace("ARG DEMO_VERSION=2.3.4\n", "ARG DEMO_VERSION=2.3.4\nARG EXTRA_VERSION=1\n"))
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: extra ARG accepted")
    fs.writeFileSync(dockerfile, goodDockerfile.replace("ARG DEMO_VERSION=2.3.4\n", ""))
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: missing ARG accepted")
    fs.writeFileSync(dockerfile, goodDockerfile.replace("ARG DEMO_VERSION=2.3.4", "ARG DEMO_VERSION=9.9.9"))
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: wrong ARG value accepted")
    fs.writeFileSync(dockerfile, goodDockerfile.replace("ARG BASE_DIGEST=sha256:aaaa\n", "ARG BASE_DIGEST=sha256:bbbb\n"))
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: wrong BASE_DIGEST accepted")
    fs.writeFileSync(dockerfile, goodDockerfile.replace("\nARG BASE_DIGEST=sha256:aaaa", ""))
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: missing BASE_DIGEST accepted")
    fs.writeFileSync(dockerfile, `${goodDockerfile}ARG DEMO_VERSION=1.0.0\n`)
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: stale duplicate ARG accepted")
    fs.writeFileSync(dockerfile, "ARG VERSION=1.0.0\nARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim AS base\n")
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: unpinned base accepted")
    fs.writeFileSync(dockerfile, "ARG VERSION=9.9.9\nARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim@sha256:aaaa AS base\n")
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: wrong OCI VERSION accepted")
    fs.writeFileSync(dockerfile, "ARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim@sha256:aaaa AS base\n")
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: missing OCI VERSION accepted")
    fs.writeFileSync(dockerfile, "ARG VERSION=1.0.0\nARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim@sha256:aaaa AS base\nARG VERSION=1.0.0\n")
    if (checkDockerfile(fixture, dockerfile).length !== 0) failures.push("self-test: duplicate identical OCI VERSION rejected")
    fs.writeFileSync(dockerfile, "ARG VERSION=1.0.0\nARG DEMO_VERSION=2.3.4\nARG BASE_DIGEST=sha256:aaaa\nFROM node:24-bookworm-slim@sha256:aaaa AS base\nARG VERSION=9.9.9\n")
    if (checkDockerfile(fixture, dockerfile).length === 0) failures.push("self-test: stale duplicate OCI VERSION accepted")

    if (checkDocs(fixture, docs).length !== 0) failures.push("self-test: valid docs failed")
    const badDocs = path.join(dir, "bad.md")
    fs.writeFileSync(badDocs, fs.readFileSync(docs, "utf8").replace("| demo | 2.3.4 |", "| demo | 2.3.5 |"))
    if (checkDocs(fixture, badDocs).length === 0) failures.push("self-test: wrong docs version accepted")
    const fixtureWithMeta = JSON.parse(JSON.stringify(fixture))
    fixtureWithMeta.dependencies[1].source = "github-release"
    fixtureWithMeta.dependencies[1].sha256 = "ab".repeat(32)
    const docsColumns = path.join(dir, "columns.md")
    fs.writeFileSync(
      docsColumns,
      `<!-- versions-table:start -->\n| id | version | source | asset / sha256 |\n|---|---|---|---|\n| openscan | 1.0.0 | package.json | - |\n| demo | 2.3.4 | github-release | x sha256:${"ab".repeat(32)} |\n<!-- versions-table:end -->\n`,
    )
    if (checkDocs(fixtureWithMeta, docsColumns).length !== 0) failures.push("self-test: valid docs columns failed")
    const badSource = path.join(dir, "bad-source.md")
    fs.writeFileSync(badSource, fs.readFileSync(docsColumns, "utf8").replace("| github-release |", "| pypi |"))
    if (checkDocs(fixtureWithMeta, badSource).length === 0) failures.push("self-test: wrong docs source accepted")
    const badSha = path.join(dir, "bad-sha.md")
    fs.writeFileSync(badSha, fs.readFileSync(docsColumns, "utf8").replace("ab".repeat(32), "cd".repeat(32)))
    if (checkDocs(fixtureWithMeta, badSha).length === 0) failures.push("self-test: wrong docs sha256 accepted")

    if (checkPackage(fixture, pkg).length !== 0) failures.push("self-test: valid package failed")
    const badPkg = path.join(dir, "bad-package.json")
    fs.writeFileSync(badPkg, JSON.stringify({ version: "9.9.9" }))
    if (checkPackage(fixture, badPkg).length === 0) failures.push("self-test: wrong package version accepted")

    if (checkInstalled(fixture, pkg).length !== 0) failures.push("self-test: valid installed fixture failed")
    const badInstalled = JSON.parse(JSON.stringify(fixture))
    badInstalled.dependencies[1].versionPattern = "^9\\.9\\.9$"
    if (checkInstalled(badInstalled, pkg).length === 0) failures.push("self-test: wrong installed probe accepted")
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return failures
}

function main() {
  const { modes, opts } = parseArgs(process.argv.slice(2))
  const failures = []
  const versions = loadVersions()
  if (modes.length === 0) {
    failures.push(...checkDockerfile(versions, path.join(ROOT, "Dockerfile")))
    failures.push(...checkDocs(versions, path.join(ROOT, "docs", "container.md")))
    failures.push(...checkPackage(versions, path.join(ROOT, "package.json")))
  }
  for (const mode of modes) {
    if (mode === "self-test") failures.push(...selfTest())
    else if (mode === "dockerfile") failures.push(...checkDockerfile(versions, path.resolve(opts.dockerfile ?? path.join(ROOT, "Dockerfile"))))
    else if (mode === "docs") failures.push(...checkDocs(versions, path.resolve(opts.docs ?? path.join(ROOT, "docs", "container.md"))))
    else if (mode === "package") failures.push(...checkPackage(versions, path.resolve(opts.package ?? path.join(ROOT, "package.json"))))
    else if (mode === "installed") failures.push(...checkInstalled(versions, opts.package !== undefined ? path.resolve(opts.package) : undefined))
    else failures.push(`unknown mode --${mode}`)
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`check-versions FAIL: ${failure}`)
    process.exit(1)
  }
  console.log(`check-versions: ok (${modes.length === 0 ? "default" : modes.join(",")})`)
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main()
}

export { checkDockerfile, checkDocs, checkPackage, selfTest, parseDocsTable, loadVersions }
