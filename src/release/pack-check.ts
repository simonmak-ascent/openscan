/**
 * Packaging contents check: `pnpm pack` into a temp directory, list the tarball with `tar -tzf`,
 * assert what an npm-installed OpenScan carries and never carries, then extract it and run the
 * packed bin from outside the repository — the install path Node actually executes.
 *
 * Run with `pnpm run check:pack`.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..", "..")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-pack-"))
const failures: string[] = []

function fail(message: string): void {
  failures.push(message)
  console.error(`pack-check FAIL: ${message}`)
}

function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

try {
  const pack = spawnSync("pnpm", ["pack", "--pack-destination", tmp], {
    cwd: root,
    encoding: "utf8",
    timeout: 180_000,
  })
  if (pack.status !== 0) fail(`pnpm pack exited ${String(pack.status)}: ${pack.stderr.slice(-300)}`)
  const tarball = fs.readdirSync(tmp).find((name) => name.endsWith(".tgz"))
  if (tarball === undefined) {
    fail("pnpm pack produced no .tgz")
  } else {
    const tarPath = path.join(tmp, tarball)
    const tar = spawnSync("tar", ["-tzf", tarPath], { encoding: "utf8", timeout: 60_000 })
    if (tar.status !== 0) fail(`tar -tzf exited ${String(tar.status)}`)
    const entries = tar.stdout
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => line.replace(/^package\//, ""))
      .filter((line) => !line.endsWith("/") && line !== "")
    const entrySet = new Set(entries)

    const pluginsDir = path.join(root, "plugins")
    // `plugins/_lib` is shared code without a manifest; only plugin directories carry one.
    const pluginDirs = fs
      .readdirSync(pluginsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => fs.existsSync(path.join(pluginsDir, name, "plugin.json")))

    const required = [
      "LICENSE",
      "README.md",
      "CHANGELOG.md",
      "SECURITY.md",
      "CONTRIBUTING.md",
      "THIRD-PARTY-NOTICES.md",
      "openscan.config.json",
      "container/versions.json",
      "dist/src/cli.js",
      "dist/src/core/asvs.js",
      "dist/src/core/data/asvs-5.0.0.csv",
      "dist/src/core/data/asvs-5.0.0-cwe.json",
      "dist/src/core/data/asvs-5.0.0-rules.json",
      "dist/src/web/server.js",
      "dist/src/web/public/index.html",
      "dist/src/web/public/app.js",
      "dist/src/web/public/style.css",
      "dist/templates/plugin/plugin.json",
      "templates/plugin/plugin.json",
      "templates/plugin/index.ts",
      "templates/plugin/index.test.ts",
      "templates/plugin/README.md",
      ...listFiles(path.join(root, "docs")).map((rel) => `docs/${rel}`),
      ...pluginDirs.map((id) => `dist/plugins/${id}/plugin.json`),
      ...pluginDirs.flatMap((id) => {
        const assets = path.join(root, "plugins", id, "assets")
        if (!fs.existsSync(assets)) return []
        return listFiles(assets).map((rel) => `dist/plugins/${id}/assets/${rel}`)
      }),
      "dist/plugins/_lib/zap-scan.js",
      "dist/plugins/kics/index.js",
      "dist/plugins/wapiti/index.js",
      "dist/plugins/nikto/index.js",
      "dist/plugins/kubescape/index.js",
      "dist/plugins/kube-score/index.js",
      "dist/plugins/spotbugs/index.js",
      "dist/plugins/syft/index.js",
      "dist/plugins/cdxgen/index.js",
      "dist/plugins/cyclonedx/index.js",
      "dist/plugins/yara-x/index.js",
      "dist/plugins/capa/index.js",
      "dist/plugins/schemathesis/index.js",
      "dist/plugins/sqlfluff/index.js",
      "dist/plugins/shellcheck/index.js",
      "dist/plugins/cppcheck/index.js",
      "dist/plugins/_lib/file-report.js",
      "dist/plugins/lab/index.js",
      "dist/plugins/attack/index.js",
    ]
    for (const name of required) {
      if (!entrySet.has(name)) fail(`missing from tarball: ${name}`)
    }

    const forbidden: [RegExp, string][] = [
      [/(^|\/)node_modules\//, "node_modules"],
      [/(^|\/)\.openscan\//, ".openscan"],
      [/(^|\/)evidence\//, "evidence/"],
      [/(^|\/)targets\//, "targets/"],
      [/^(?:dist\/(?:src|plugins)|src|plugins)\/.*\.test\.(ts|js)$/, "test file"],
      [/^src\//, "uncompiled src/"],
      [/^plugins\//, "uncompiled plugins/"],
    ]
    for (const entry of entries) {
      for (const [pattern, label] of forbidden) {
        if (pattern.test(entry)) fail(`forbidden content in tarball (${label}): ${entry}`)
      }
    }

    // Extract the tarball and exercise the packed bin from a cwd outside the repository.
    const extractDir = path.join(tmp, "extract")
    fs.mkdirSync(extractDir, { recursive: true })
    const extract = spawnSync("tar", ["-xzf", tarPath, "-C", extractDir], { encoding: "utf8" })
    if (extract.status !== 0) fail(`tar -xzf exited ${String(extract.status)}`)
    const packedCli = path.join(extractDir, "package", "dist", "src", "cli.js")
    if (!fs.existsSync(packedCli)) {
      fail("packed dist/src/cli.js missing after extraction")
    } else {
      if ((fs.statSync(packedCli).mode & 0o111) === 0) fail("packed dist/src/cli.js is not executable")
      // The extracted package has not been installed, so provide its one runtime dependency
      // (zod) from the repository's store; a real install of the package installs it normally.
      const zodSource = path.join(root, "node_modules", "zod")
      const zodTarget = path.join(extractDir, "package", "node_modules", "zod")
      if (fs.existsSync(zodSource)) {
        fs.mkdirSync(path.dirname(zodTarget), { recursive: true })
        fs.symlinkSync(zodSource, zodTarget, "dir")
      }
      const cwd = path.join(tmp, "outside")
      fs.mkdirSync(cwd, { recursive: true })
      // Package managers install the bin as a symlink; execute through one so the CLI's
      // isMain guard is exercised the way an installed user hits it.
      const binDir = path.join(tmp, "bin")
      fs.mkdirSync(binDir, { recursive: true })
      const binLink = path.join(binDir, "openscan")
      fs.symlinkSync(packedCli, binLink)
      const help = spawnSync(process.execPath, [binLink, "--help"], { cwd, encoding: "utf8", timeout: 30_000 })
      if (help.status !== 0) fail(`packed bin --help exited ${String(help.status)}: ${help.stderr.slice(-200)}`)
      if (!help.stdout.includes("OpenScan")) fail("packed bin --help printed no OpenScan help")
      const doctor = spawnSync(process.execPath, [binLink, "doctor", "--json"], {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
      })
      if (doctor.status !== 0) {
        fail(`packed bin doctor --json exited ${String(doctor.status)}: ${doctor.stderr.slice(-200)}`)
      } else {
        const rows = JSON.parse(doctor.stdout) as { id: string }[]
        if (!rows.some((row) => row.id === "semgrep")) fail("packed bin doctor does not see the built-in plugins")
      }
      const init = spawnSync(process.execPath, [binLink, "plugins", "init", "demo-plugin"], {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
      })
      if (init.status !== 0) {
        fail(`packed bin plugins init exited ${String(init.status)}: ${init.stderr.slice(-200)}`)
      } else if (!fs.existsSync(path.join(cwd, "plugins", "demo-plugin", "plugin.json"))) {
        fail("packed bin plugins init did not create the plugin directory")
      }
    }
  }
} catch (error) {
  fail(`exception: ${String(error)}`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`pack-check: ${failures.length} failure(s)`)
  process.exit(1)
}
console.log("pack-check: ok (all required entries present, no forbidden content, packed bin runs)")
