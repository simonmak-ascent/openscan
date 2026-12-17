/**
 * The run store: one directory per run under `.openscan/runs/<runId>/`.
 *
 * Layout: `run.json`, `findings.json`, `<pluginId>/{stdout.log,stderr.log}`, and a fresh
 * `work/<pluginId>/` per plugin. Directories are 0700 and files 0600: raw tool output may hold
 * secrets and is never committed (`.openscan/` is gitignored).
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import type { AuthorizationSummary } from "./scope.ts"
import type { ToolInfo } from "./tools.ts"

export const OPENSCAN_DIR = ".openscan"
export const RUNS_DIR = path.join(OPENSCAN_DIR, "runs")

export interface RunPaths {
  id: string
  /** Absolute run directory. */
  dir: string
  workDir: string
  runJson: string
  findingsJson: string
  tracePath: string
}

export interface RunPluginMeta {
  id: string
  version: string
  /** SHA-256 of the manifest bytes, so a run names exactly what ran. */
  manifestSha256: string
  state: string
  /** Extra argv from `plugins.args`, when any were passed to this plugin. */
  args?: string[]
}

export interface RunMeta {
  runId: string
  startedAt: string
  finishedAt?: string
  openscanVersion: string
  target: { id: string; kind: string; path?: string; url?: string; host?: string }
  plugins: RunPluginMeta[]
  tools: ToolInfo[]
  reportFormats: string[]
  /** Operator-supplied scan scope (target/owner statement) recorded before active DAST. */
  scope?: { note?: string; owner?: string; recordedAt: string; authorization?: AuthorizationSummary }
  exitCode?: number
}

/** UTC timestamp + 6 hex, e.g. `20261214T101500Z-a1b2c3`; sorts chronologically. */
export function newRunId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`
}

/** A run id is a single path segment: same rule as the `compare` command. */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** The directory of an existing run, requiring its findings.json. Throws on an invalid id. */
export function runDirectory(root: string, runId: string): string {
  if (!RUN_ID.test(runId)) throw new Error(`invalid run id ${runId}`)
  const dir = path.join(root, RUNS_DIR, runId)
  let stat: fs.Stats
  try {
    // lstat: a symlinked run directory is not a run, and must not redirect the AI sidecar writes.
    stat = fs.lstatSync(dir)
  } catch {
    throw new Error(`no such run ${runId}`)
  }
  if (!stat.isDirectory()) throw new Error(`no such run ${runId}: not a directory`)
  if (!fs.existsSync(path.join(dir, "findings.json"))) {
    throw new Error(`no such run ${runId}: findings.json is missing`)
  }
  return dir
}

/** `<runDir>/ai/`: the advisory AI review sidecars. Created lazily by writePrivate. */
export function aiDirectory(runDir: string): string {
  return path.join(runDir, "ai")
}

export function createRunPaths(root: string, id: string = newRunId()): RunPaths {
  const dir = path.join(root, RUNS_DIR, id)
  const workDir = path.join(dir, "work")
  for (const made of [dir, workDir]) {
    fs.mkdirSync(made, { recursive: true, mode: 0o700 })
    fs.chmodSync(made, 0o700)
  }
  return {
    id,
    dir,
    workDir,
    runJson: path.join(dir, "run.json"),
    findingsJson: path.join(dir, "findings.json"),
    tracePath: path.join(dir, "trace.jsonl"),
  }
}

/** `<runDir>/<pluginId>/`: where a plugin's stdout, stderr and extra evidence live. */
export function pluginEvidenceDir(paths: RunPaths, pluginId: string): string {
  const dir = path.join(paths.dir, pluginId)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** Per-plugin work directory, created fresh so a rerun cannot read a previous run's files. */
export function pluginWorkDir(paths: RunPaths, pluginId: string): string {
  const dir = path.join(paths.workDir, pluginId)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

/**
 * Write a new file with mode 0600, through a file descriptor.
 *
 * `O_EXCL` means an existing path is an error (never silently rewritten) and `O_NOFOLLOW` means a
 * symlink at the path is refused, so evidence cannot be redirected by a link planted earlier.
 */
export function writePrivate(file: string, data: string | Uint8Array): void {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  // O_NOFOLLOW guards the final component only: refuse a symlinked parent swapped in after mkdir.
  if (!fs.lstatSync(dir).isDirectory()) throw new Error(`refusing ${file}: ${dir} is not a real directory`)
  const fd = fs.openSync(
    file,
    fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      fs.constants.O_NOFOLLOW,
    0o600,
  )
  try {
    fs.writeFileSync(fd, data)
    fs.closeSync(fd)
  } catch (error) {
    // A half-written file would be refused forever by O_EXCL: remove what this call created.
    try {
      fs.closeSync(fd)
    } catch {
      // The descriptor was already closed (or the close itself failed).
    }
    fs.rmSync(file, { force: true })
    throw error
  }
}

export function writeRunMeta(paths: RunPaths, meta: RunMeta): void {
  writePrivate(paths.runJson, `${JSON.stringify(meta, null, 2)}\n`)
}

export function readRunMeta(paths: RunPaths): RunMeta {
  return JSON.parse(fs.readFileSync(paths.runJson, "utf8")) as RunMeta
}

/**
 * Keep the last `keep` runs (0 deletes everything but the current one). Never deletes the current
 * run or a run newer than it.
 */
export function pruneRuns(root: string, keep: number, currentRunId: string): string[] {
  const runsDir = path.join(root, RUNS_DIR)
  if (!fs.existsSync(runsDir)) return []
  const ids = fs
    .readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse()
  const keepSet = new Set(ids.slice(0, Math.max(keep, 1)))
  keepSet.add(currentRunId)
  const removed: string[] = []
  for (const id of ids) {
    if (keepSet.has(id)) continue
    fs.rmSync(path.join(runsDir, id), { recursive: true, force: true })
    removed.push(id)
  }
  return removed
}
