// Build the published package: compile the runtime TypeScript to dist/ JS (Node cannot type-strip
// .ts inside node_modules), copy plugin manifests (pointing code entries at the emitted .js) and
// the web UI assets. Run by `pnpm run build` and automatically by `prepack`.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const dist = path.join(root, "dist")

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" })
  if (result.status !== 0) {
    console.error(`build: ${command} ${args.join(" ")} exited ${String(result.status)}`)
    process.exit(1)
  }
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name)
    const dest = path.join(to, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`build: refusing symlink ${src}`)
    if (entry.isDirectory()) copyDir(src, dest)
    else fs.copyFileSync(src, dest)
  }
}

fs.rmSync(dist, { recursive: true, force: true })
run("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"])

// Plugin manifests: copy every plugin.json; a code plugin's `.ts` entry becomes its emitted `.js`.
const pluginsDir = path.join(root, "plugins")
for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const source = path.join(pluginsDir, entry.name, "plugin.json")
  if (!fs.existsSync(source)) continue
  const manifest = JSON.parse(fs.readFileSync(source, "utf8"))
  if (typeof manifest.entry === "string" && manifest.entry.endsWith(".ts")) {
    manifest.entry = manifest.entry.replace(/\.ts$/, ".js")
  }
  const targetDir = path.join(dist, "plugins", entry.name)
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`)
  // Bundled assets (wordlists, policies, schemas, rules) travel beside the manifest, because
  // a manifest that points at {pluginDir}/assets/ resolves under dist/ in the package.
  const assets = path.join(pluginsDir, entry.name, "assets")
  if (fs.existsSync(assets)) copyDir(assets, path.join(targetDir, "assets"))
}

// Web UI assets are read relative to the compiled server, so they travel with it.
copyDir(path.join(root, "src", "web", "public"), path.join(dist, "src", "web", "public"))

// ASVS data files are read relative to the compiled module (dist/src/core/data).
copyDir(path.join(root, "src", "core", "data"), path.join(dist, "src", "core", "data"))

// `plugins init` copies the template from next to the compiled CLI.
copyDir(path.join(root, "templates"), path.join(dist, "templates"))

// The bin must be executable in the published tarball.
fs.chmodSync(path.join(dist, "src", "cli.js"), 0o755)

console.log("build: dist/ written")
