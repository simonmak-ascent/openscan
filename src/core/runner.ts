/**
 * Executes one scan: preflight, spawn (or load) one plugin at a time, normalise, dedupe, persist.
 *
 * The runner is the only code that spawns a tool. It never installs anything: a missing binary
 * becomes one `plugin-unavailable` finding quoting the manifest's install hint, and no process is
 * started. Children get an allowlisted environment, capped output, and are killed by process group
 * on timeout.
 */
import { spawn } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import type { ScanSettings } from "./config.ts"
import {
  RUNS_DIR,
  createRunPaths,
  newRunId,
  pluginEvidenceDir,
  pluginWorkDir,
  pruneRuns,
  writePrivate,
  writeRunMeta,
  type RunMeta,
  type RunPaths,
  type RunPluginMeta,
} from "./evidence.ts"
import { dedupeFindings, normaliseFindings, type Finding } from "./findings.ts"
import { decide, summarizeScope, type LoadedScope } from "./scope.ts"
import { ParseDepthError, ParseTimeoutError, parseOutput } from "./parsers/index.ts"
import type {
  ExecResult,
  PluginModule,
  RawFinding,
  RunContext,
  Target,
} from "./plugin.ts"
import type { RegisteredPlugin } from "./registry.ts"
import { buildToolInventory } from "./tools.ts"
import { checkpoint, TraceWriter } from "./trace.ts"

export const OPENSCAN_VERSION = "1.1.0"

/** Everything else is dropped, including NODE_OPTIONS, *_TOKEN, *_KEY, AWS_*, GITHUB_TOKEN. */
export const ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TMPDIR"] as const

const KILL_GRACE_MS = 5_000
const PARSE_TIMEOUT_MS = 5_000
const WALK_LIMIT = 50_000

/**
 * Insert `--` before a standalone `{target}` so a target name can never be read as an option
 * (argument injection, CWE-88). Flag-valued targets use the `--flag={target}` form instead.
 */
export function withTargetSeparator(argv: string[]): string[] {
  const out: string[] = []
  for (const [index, arg] of argv.entries()) {
    if (arg === "{target}" && argv[index - 1] !== "--") out.push("--")
    out.push(arg)
  }
  return out
}

function insideAnyNodeModules(relative: string): boolean {
  return relative.split(path.sep).includes("node_modules")
}

/** The pnpm workspace root above a target (the nearest ancestor with pnpm-workspace.yaml). */
function workspaceStoreRoot(realRoot: string): string | undefined {
  let dir = realRoot
  for (;;) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      return path.join(dir, "node_modules")
    }
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * Bounded lstat walk over a path target: reject a hostile basename, any symlink that resolves
 * outside the target root (CWE-59), and a tree too large to preflight (fail closed, never a silent
 * partial pass). `node_modules` is still traversed for escaping links; the only escaping links
 * accepted are pnpm workspace store links that resolve inside the target's own ancestor workspace
 * `node_modules`. `.git` is skipped as VCS metadata, and a `.git` symlink is itself checked.
 */
export function preflightPathTarget(root: string, walkLimit: number = WALK_LIMIT): void {
  if (path.basename(root).startsWith("-")) {
    throw new Error(`hostile target name (leading dash): ${root}`)
  }
  const realRoot = fs.realpathSync(root)
  // A single regular file is a valid target (a lockfile, a saved BOM, a rules file); anything
  // that is neither a file nor a directory (socket, fifo, device) is still refused.
  const rootStat = fs.statSync(realRoot)
  if (rootStat.isFile()) return
  if (!rootStat.isDirectory()) {
    throw new Error(`target is neither a regular file nor a directory: ${realRoot}`)
  }
  const storeRoot = workspaceStoreRoot(realRoot)
  let seen = 0
  const visit = (dir: string, inNodeModules: boolean): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // Dependency trees are large by design: inspect them for escaping links, but do not charge
      // their entries to the target-owned walk budget.
      if (!inNodeModules) {
        seen += 1
        if (seen > walkLimit) {
          throw new Error(`target tree too large to preflight (limit ${walkLimit} entries)`)
        }
      }
      const full = path.join(dir, entry.name)
      const nestedNodeModules = inNodeModules || entry.name === "node_modules"
      if (entry.isSymbolicLink()) {
        let resolved: string
        try {
          resolved = fs.realpathSync(full)
        } catch {
          continue
        }
        const escaped = resolved !== realRoot && !resolved.startsWith(`${realRoot}${path.sep}`)
        if (escaped) {
          const relative = path.relative(realRoot, full)
          const storeLink =
            insideAnyNodeModules(relative) &&
            storeRoot !== undefined &&
            (resolved === storeRoot || resolved.startsWith(`${storeRoot}${path.sep}`))
          if (!storeLink) throw new Error(`symlink escapes the target: ${full} → ${resolved}`)
        }
      } else if (entry.isDirectory()) {
        if (entry.name === ".git") continue
        visit(full, nestedNodeModules)
      }
    }
  }
  visit(realRoot, false)
}

export interface ExecOptions {
  cwd?: string
  timeoutMs?: number
  maxStdoutBytes?: number
  maxStderrBytes?: number
  env?: Record<string, string>
  signal?: AbortSignal
}

export interface RunnerOptions {
  root: string
  target: Target
  plugins: RegisteredPlugin[]
  settings: ScanSettings
  runId?: string
  keepRuns?: number
  /** Report formats the caller will render, recorded in run.json. */
  reportFormats?: string[]
  /** Plugins the caller chose to skip (e.g. DAST without --allow-active), traced for transparency. */
  skipped?: { plugin: string; reason: string }[]
  /** Override the parser time budget (default 5 s); tests use a tiny value. */
  parseTimeoutMs?: number
  /** Validated extra argv per plugin id (from `plugins.args`). */
  pluginArgs?: Record<string, string[]>
  /** Whether active DAST was allowed; recorded in the scope trace. */
  allowActive?: boolean
  /** Operator-supplied scan scope, recorded in run.json. */
  scope?: { note?: string; owner?: string }
  /** A loaded authorization record: bounds the run, never widens it. */
  authorization?: LoadedScope
  /** One evaluation time per run, injected by tests. */
  now?: Date
  signal?: AbortSignal
  log?: (message: string) => void
}

export type PluginOutcome =
  | "ok"
  | "findings"
  | "error"
  | "timeout"
  | "unavailable"
  | "parse-error"
  | "scope-refused"

export interface PluginRunResult {
  plugin: string
  outcome: PluginOutcome
  exitCode: number | null
  signal: NodeJS.Signals | null
  durationMs: number
  timedOut: boolean
  truncated: boolean
  findings: Finding[]
}

export interface RunResult {
  runId: string
  paths: RunPaths
  target: Target
  plugins: PluginRunResult[]
  findings: Finding[]
}

/** The child environment: an allowlist, never `process.env` wholesale. */
/** Proxy variables are passed through only when the operator set them. */
export const PROXY_ENV = ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"]

/** Telemetry opt-outs set for every child unless the operator set them explicitly. */
export const ANON_ENV: Record<string, string> = {
  DO_NOT_TRACK: "1",
  SEMGREP_SEND_METRICS: "off",
}

export function childEnv(
  extra: string[] = [],
  overrides: Record<string, string> = {},
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const name of [...ENV_ALLOWLIST, ...PROXY_ENV, ...extra]) {
    const value = process.env[name]
    if (value !== undefined) env[name] = value
  }
  for (const [name, value] of Object.entries(ANON_ENV)) {
    if (env[name] === undefined) env[name] = value
  }
  return { ...env, ...overrides }
}

function killTree(child: ReturnType<typeof spawn>): void {
  if (child.pid === undefined) return
  try {
    if (process.platform === "win32") child.kill("SIGTERM")
    else process.kill(-child.pid, "SIGTERM")
  } catch {
    child.kill("SIGTERM")
  }
}

/** Spawn once, capture capped output, kill the process group on timeout or abort. */
export function execCaptured(
  command: string,
  args: string[],
  options: ExecOptions = {},
): Promise<ExecResult> {
  const maxStdout = options.maxStdoutBytes ?? 10 * 1024 * 1024
  const maxStderr = options.maxStderrBytes ?? 1024 * 1024
  const timeoutMs = options.timeoutMs ?? 120_000
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? childEnv(),
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let truncated = false
    let timedOut = false
    let settled = false
    let killTimer: NodeJS.Timeout | undefined

    const forceKill = (): void => {
      try {
        if (child.pid !== undefined && process.platform !== "win32") {
          process.kill(-child.pid, "SIGKILL")
        } else child.kill("SIGKILL")
      } catch {
        child.kill("SIGKILL")
      }
    }
    const scheduleForceKill = (): void => {
      if (killTimer === undefined) killTimer = setTimeout(forceKill, KILL_GRACE_MS)
    }

    const timeout =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            killTree(child)
            scheduleForceKill()
          }, timeoutMs)
        : undefined

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      if (timeout !== undefined) clearTimeout(timeout)
      if (killTimer !== undefined) clearTimeout(killTimer)
      options.signal?.removeEventListener("abort", onAbort)
      resolve({
        code,
        signal,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        timedOut,
        truncated,
      })
    }

    const onAbort = (): void => {
      killTree(child)
      scheduleForceKill()
    }
    if (options.signal?.aborted) onAbort()
    else options.signal?.addEventListener("abort", onAbort, { once: true })

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes >= maxStdout) {
        truncated = true
        return
      }
      const room = maxStdout - stdoutBytes
      const slice = chunk.byteLength > room ? chunk.subarray(0, room) : chunk
      stdout.push(slice)
      stdoutBytes += slice.byteLength
      if (chunk.byteLength > room) truncated = true
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes >= maxStderr) return
      const room = maxStderr - stderrBytes
      const slice = chunk.byteLength > room ? chunk.subarray(0, room) : chunk
      stderr.push(slice)
      stderrBytes += slice.byteLength
    })
    child.on("error", () => finish(null, null))
    child.on("close", (code, signal) => finish(code, signal))
  })
}

function sha256File(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
}

function stubFinding(rule: string, message: string, severity: Finding["severity"]): RawFinding {
  return { rule, title: rule, severity, message }
}

async function runPlugin(
  plugin: RegisteredPlugin,
  options: RunnerOptions,
  paths: RunPaths,
  log: (message: string) => void,
  trace: TraceWriter,
  baseline: ReadonlySet<string> | undefined,
  toolVersion: string | undefined,
): Promise<PluginRunResult> {
  const started = Date.now()
  const pluginId = plugin.manifest.id
  const evidenceDir = pluginEvidenceDir(paths, pluginId)
  const workDir = pluginWorkDir(paths, pluginId)
  const stdoutPath = path.join(evidenceDir, "stdout.log")
  const stderrPath = path.join(evidenceDir, "stderr.log")
  const pluginLogPath = path.join(evidenceDir, "plugin.log")
  const evidenceRel = path.relative(paths.dir, stdoutPath)
  const collectedLogs: string[] = []
  const pluginLog = (message: string): void => {
    collectedLogs.push(message)
    log(`[${pluginId}] ${message}`)
  }

  const base = {
    plugin: pluginId,
    exitCode: null as number | null,
    signal: null as NodeJS.Signals | null,
    durationMs: 0,
    timedOut: false,
    truncated: false,
  }

  trace.write("plugin-start", pluginId, { kind: plugin.manifest.kind })
  if (options.authorization !== undefined) {
    const decision = decide(options.target, options.authorization.record, options.now ?? new Date())
    if (!decision.allowed) {
      const reason = `authorization refused for ${pluginId}: ${decision.reason ?? "out of scope"}`
      trace.write("scope-refused", pluginId, { reason })
      const findings = normaliseFindings([stubFinding("scope-refused", reason, "medium")], pluginId)
      return { ...base, outcome: "scope-refused", findings, durationMs: Date.now() - started }
    }
  }
  if (
    options.allowActive === true &&
    options.scope === undefined &&
    options.authorization === undefined &&
    plugin.manifest.capabilities.includes("dast")
  ) {
    trace.write("scope-unconfirmed", pluginId, {
      reason: "active DAST without a recorded scope note",
    })
  }

  if (plugin.state !== "available") {
    trace.write("preflight", pluginId, {
      state: plugin.state,
      binaries: plugin.manifest.requires?.binaries ?? [],
      version: toolVersion ?? plugin.manifest.version,
      missingBinaries: plugin.missingBinaries,
      ...(plugin.missingEntry !== undefined ? { missingEntry: plugin.missingEntry } : {}),
    })
    const hint = plugin.manifest.install?.hint ?? "see the plugin manifest"
    trace.write("plugin-unavailable", pluginId, { hint })
    const reason =
      plugin.state === "disabled"
        ? `plugin ${pluginId} is disabled`
        : `plugin ${pluginId} is unavailable: missing ${[
            ...plugin.missingBinaries,
            ...(plugin.missingEntry !== undefined ? [plugin.missingEntry] : []),
          ].join(", ")}. Install hint (not run by OpenScan): ${hint}`
    const findings = normaliseFindings(
      [stubFinding("plugin-unavailable", reason, "info")],
      pluginId,
    )
    writePrivate(pluginLogPath, `${reason}\n`)
    return { ...base, outcome: "unavailable", findings, durationMs: Date.now() - started }
  }

  trace.write("preflight", pluginId, {
    state: "available",
    binaries: plugin.manifest.requires?.binaries ?? [],
    version: toolVersion ?? plugin.manifest.version,
  })
  const env = childEnv(plugin.manifest.env ?? [], {
    OPENSCAN_RUN_ID: paths.id,
    OPENSCAN_TARGET: options.target.path ?? options.target.url ?? options.target.host ?? options.target.id,
    OPENSCAN_EVIDENCE_DIR: evidenceDir,
    OPENSCAN_WORK_DIR: workDir,
  })
  const exec = (command: string, args: string[], execOptions: ExecOptions = {}): Promise<ExecResult> => {
    const signal = execOptions.signal ?? options.signal
    return execCaptured(command, args, {
      cwd: execOptions.cwd ?? workDir,
      timeoutMs: execOptions.timeoutMs ?? options.settings.commandTimeoutMs,
      maxStdoutBytes: execOptions.maxStdoutBytes ?? options.settings.maxStdoutBytes,
      maxStderrBytes: options.settings.maxStderrBytes,
      env,
      ...(signal !== undefined ? { signal } : {}),
    })
  }

  let raw: RawFinding[] = []
  let outcome: PluginOutcome = "ok"
  let execResult: ExecResult | undefined
  try {
    if (plugin.manifest.kind === "command") {
      const spec = plugin.manifest.command!
      // Single pass: a target path containing `{workDir}` must not be re-expanded.
      const placeholders: Record<string, string> = {
        target: options.target.path ?? options.target.url ?? options.target.host ?? "",
        host: options.target.host ?? "",
        workDir,
        evidenceDir,
        pluginDir: plugin.dir,
      }
      const substitute = (value: string): string =>
        value.replace(
          /\{(target|host|workDir|evidenceDir|pluginDir)\}/g,
          (_, key: string) => placeholders[key] ?? "",
        )
      // Extra args come last, after the target and any `--`, and are never substituted.
      const extraArgs = options.pluginArgs?.[pluginId] ?? []
      const argv = [...withTargetSeparator(spec.argv).map(substitute), ...extraArgs]
      const [command, ...args] = argv
      if (command === undefined) throw new Error("empty argv")
      execResult = await exec(command, args, {
        cwd: spec.cwd === "target" ? (options.target.path ?? workDir) : workDir,
        ...(spec.timeoutMs !== undefined ? { timeoutMs: spec.timeoutMs } : {}),
        ...(spec.maxStdoutBytes !== undefined ? { maxStdoutBytes: spec.maxStdoutBytes } : {}),
      })
      const stdoutCap = spec.maxStdoutBytes ?? options.settings.maxStdoutBytes
      writePrivate(
        stdoutPath,
        execResult.truncated
          ? `${execResult.stdout}\n[openscan: output truncated at ${stdoutCap} bytes]\n`
          : execResult.stdout,
      )
      writePrivate(stderrPath, execResult.stderr)
      trace.write("exec", pluginId, {
        code: execResult.code,
        timedOut: execResult.timedOut,
        truncated: execResult.truncated,
        durationMs: Date.now() - started,
        ...(extraArgs.length > 0 ? { args: extraArgs } : {}),
      })
      if (execResult.timedOut) {
        outcome = "timeout"
        const timeoutFinding = stubFinding(
          "plugin-timeout",
          `plugin ${pluginId} timed out; process group killed`,
          "high",
        )
        const context = {
            plugin: pluginId,
            evidence: [evidenceRel],
            ...(options.target.path !== undefined ? { target: options.target.path } : {}),
          }
        const captured = execResult.stdout
        let parsed: RawFinding[] | undefined
        let parseError: unknown
        try {
          parsed = parseOutput(spec.parser, captured, context)
        } catch (error) {
          parseError = error
          // A killed process usually leaves one unterminated line: retry once on the complete lines.
          const lastNewline = captured.lastIndexOf("\n")
          if (lastNewline >= 0 && !captured.endsWith("\n")) {
            try {
              parsed = parseOutput(spec.parser, captured.slice(0, lastNewline + 1), context)
              parseError = undefined
            } catch {
              // keep the first error
            }
          }
        }
        raw = parsed !== undefined ? [timeoutFinding, ...parsed] : [timeoutFinding]
        trace.write("parse", pluginId, {
          parser: spec.parser,
          partial: true,
          reason: "command-timeout",
          ...(parsed !== undefined ? { findings: parsed.length } : { error: String(parseError) }),
          ...(parseError instanceof ParseDepthError
            ? { limit: "depth-cap" }
            : parseError instanceof ParseTimeoutError
              ? { limit: "timeout" }
              : {}),
        })
      } else {
        const codes = spec.exitCodes ?? {}
        const findingsCodes = codes.findings ?? [0]
        const fatalCodes = codes.fatal ?? []
        const code = execResult.code
        if (code !== null && fatalCodes.includes(code)) {
          outcome = "error"
          raw = [
            stubFinding(
              "plugin-error",
              `plugin ${pluginId} exited ${code}: ${execResult.stderr.slice(-2000)}`,
              "high",
            ),
          ]
        } else if (code !== null && findingsCodes.includes(code)) {
          const context = {
            plugin: pluginId,
            evidence: [evidenceRel],
            ...(options.target.path !== undefined ? { target: options.target.path } : {}),
          }
          const parseStarted = Date.now()
          try {
            raw = parseOutput(spec.parser, execResult.stdout, context)
            outcome = raw.length > 0 ? "findings" : "ok"
            const parseMs = Date.now() - parseStarted
            const parseLimit = options.parseTimeoutMs ?? PARSE_TIMEOUT_MS
            if (parseMs > parseLimit) {
              // A synchronous parser cannot be pre-empted; the run fails once it returns.
              throw new ParseTimeoutError(
                `parser ${spec.parser} took ${parseMs} ms (limit ${parseLimit} ms)`,
              )
            }
            trace.write("parse", pluginId, {
              parser: spec.parser,
              findings: raw.length,
              ...(execResult.truncated ? { limit: "output-cap" } : {}),
            })
          } catch (error) {
            outcome = "parse-error"
            raw = [
              stubFinding("plugin-parse-error", `plugin ${pluginId}: ${String(error)}`, "medium"),
            ]
            trace.write("parse", pluginId, {
              parser: spec.parser,
              error: String(error),
              ...(error instanceof ParseDepthError
                ? { limit: "depth-cap" }
                : error instanceof ParseTimeoutError
                  ? { limit: "timeout" }
                  : {}),
            })
          }
        } else {
          outcome = "error"
          raw = [
            stubFinding(
              "plugin-error",
              `plugin ${pluginId} exited ${String(code)} (undeclared); stderr: ${execResult.stderr.slice(-2000)}`,
              "high",
            ),
          ]
        }
      }
    } else {
      const entry = path.resolve(plugin.dir, plugin.manifest.entry ?? "")
      const module = (await import(pathToFileURL(entry).href)) as { default?: PluginModule }
      const securityPlugin = module.default
      if (securityPlugin?.run === undefined) {
        throw new Error(`code plugin ${pluginId} has no default export with run(ctx)`)
      }
      const controller = new AbortController()
      let externallyAborted = Boolean(options.signal?.aborted)
      const forwardAbort = (): void => {
        externallyAborted = true
        controller.abort()
      }
      if (options.signal?.aborted) controller.abort()
      else options.signal?.addEventListener("abort", forwardAbort, { once: true })
      let codeTimedOut = false
      const codeTimeout = setTimeout(() => {
        codeTimedOut = true
        controller.abort()
      }, options.settings.codeTimeoutMs)
      const context: RunContext = {
        runId: paths.id,
        target: options.target,
        workDir,
        evidenceDir,
        log: pluginLog,
        trace: (event, data) => {
          checkpoint(trace, pluginId, event, data)
        },
        args: options.pluginArgs?.[pluginId] ?? [],
        signal: controller.signal,
        exec: (command, args, execOptions = {}) =>
          exec(command, args, { ...execOptions, signal: execOptions.signal ?? controller.signal }),
      }
      try {
        if (externallyAborted) {
          raw = [
            stubFinding(
              "plugin-aborted",
              `plugin ${pluginId} was interrupted before it started`,
              "medium",
            ),
          ]
        } else {
          try {
            raw = await Promise.race([
              securityPlugin.run(context),
              new Promise<RawFinding[]>((resolve) => {
                const settleOnAbort = (): void => {
                  resolve(
                    codeTimedOut
                      ? [
                          stubFinding(
                            "plugin-timeout",
                            `plugin ${pluginId} did not finish within ${options.settings.codeTimeoutMs} ms`,
                            "high",
                          ),
                        ]
                      : [stubFinding("plugin-aborted", `plugin ${pluginId} was interrupted`, "medium")],
                  )
                }
                if (controller.signal.aborted) settleOnAbort()
                else controller.signal.addEventListener("abort", settleOnAbort, { once: true })
              }),
            ])
          } catch (error) {
            // A plugin may reject on abort before the abort promise resolves; the post-race
            // classification below turns that into plugin-timeout / plugin-aborted.
            if (!codeTimedOut && !externallyAborted) throw error
            raw = []
          }
        }
      } finally {
        clearTimeout(codeTimeout)
        options.signal?.removeEventListener("abort", forwardAbort)
      }
      if (codeTimedOut) {
        outcome = "timeout"
        raw = [
          stubFinding(
            "plugin-timeout",
            `plugin ${pluginId} did not finish within ${options.settings.codeTimeoutMs} ms`,
            "high",
          ),
        ]
      } else if (externallyAborted) {
        outcome = "error"
        raw = [stubFinding("plugin-aborted", `plugin ${pluginId} was interrupted`, "medium")]
      } else {
        outcome = raw.length > 0 ? "findings" : "ok"
      }
      trace.write("exec", pluginId, {
        code: null,
        timedOut: codeTimedOut,
        truncated: false,
        durationMs: Date.now() - started,
        ...((options.pluginArgs?.[pluginId] ?? []).length > 0
          ? { args: options.pluginArgs?.[pluginId] }
          : {}),
      })
    }
  } catch (error) {
    outcome = "error"
    raw = [stubFinding("plugin-error", `plugin ${pluginId} failed: ${String(error)}`, "high")]
  }

  writePrivate(pluginLogPath, collectedLogs.join("\n"))
  const normalised = normaliseFindings(
    raw,
    pluginId,
    baseline !== undefined ? { baseline } : {},
  )
  const findings = dedupeFindings(normalised)
  trace.write("normalise", pluginId, { raw: raw.length, normalised: normalised.length })
  trace.write("dedupe", pluginId, { before: normalised.length, after: findings.length })
  return {
    ...base,
    outcome,
    exitCode: execResult?.code ?? null,
    signal: execResult?.signal ?? null,
    timedOut: (execResult?.timedOut ?? false) || outcome === "timeout",
    truncated: execResult?.truncated ?? false,
    findings,
    durationMs: Date.now() - started,
  }
}

/**
 * Fingerprints of the most recent completed run for the same target, used to mark findings
 * new-vs-existing. A missing or unreadable run is skipped, never fatal.
 */
export function previousFingerprints(
  root: string,
  target: Target,
  currentRunId: string,
): Set<string> | undefined {
  const runs = path.join(root, RUNS_DIR)
  if (!fs.existsSync(runs)) return undefined
  const ids = fs
    .readdirSync(runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .filter((id) => id !== currentRunId)
  for (const id of ids) {
    const metaFile = path.join(runs, id, "run.json")
    const findingsFile = path.join(runs, id, "findings.json")
    if (!fs.existsSync(metaFile) || !fs.existsSync(findingsFile)) continue
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as RunMeta
      const previous = meta.target
      if (
        previous === undefined ||
        meta.finishedAt === undefined ||
        previous.id !== target.id ||
        previous.kind !== target.kind ||
        previous.path !== target.path ||
        previous.url !== target.url ||
        previous.host !== target.host
      ) {
        continue
      }
      const findings = JSON.parse(fs.readFileSync(findingsFile, "utf8")) as Finding[]
      return new Set(findings.map((finding) => finding.id))
    } catch {
      continue
    }
  }
  return undefined
}

/** One scan invocation: one run directory, one subdirectory per plugin. */
export async function runScan(options: RunnerOptions): Promise<RunResult> {
  if (options.target.kind === "path" && options.target.path !== undefined) {
    preflightPathTarget(options.target.path)
  }
  const paths = createRunPaths(options.root, options.runId ?? newRunId())
  const startedAt = new Date().toISOString()
  // One evaluation time per run: mid-run expiry is documented as not enforced.
  const evaluationNow = options.now ?? new Date()
  const effectiveOptions: RunnerOptions =
    options.now === undefined ? { ...options, now: evaluationNow } : options
  const log = options.log ?? (() => {})
  const pluginsMeta: RunPluginMeta[] = options.plugins.map((plugin) => ({
    id: plugin.manifest.id,
    version: plugin.manifest.version,
    manifestSha256: sha256File(path.join(plugin.dir, "plugin.json")),
    state: plugin.state,
    ...((options.pluginArgs?.[plugin.manifest.id] ?? []).length > 0
      ? { args: options.pluginArgs?.[plugin.manifest.id] }
      : {}),
  }))
  // A run the record refuses must not spawn even version probes: no target traffic, no child at all.
  const authorizationDecision =
    options.authorization === undefined
      ? undefined
      : decide(options.target, options.authorization.record, evaluationNow)
  const tools =
    authorizationDecision !== undefined && !authorizationDecision.allowed
      ? []
      : buildToolInventory(options.plugins)
  const versionByPlugin = new Map(tools.map((tool) => [tool.id, tool.version]))
  const meta: RunMeta = {
    runId: paths.id,
    startedAt,
    openscanVersion: OPENSCAN_VERSION,
    target: {
      id: options.target.id,
      kind: options.target.kind,
      ...(options.target.path !== undefined ? { path: options.target.path } : {}),
      ...(options.target.url !== undefined ? { url: options.target.url } : {}),
      ...(options.target.host !== undefined ? { host: options.target.host } : {}),
    },
    plugins: pluginsMeta,
    tools,
    reportFormats: options.reportFormats ?? [],
    ...(options.scope !== undefined || options.authorization !== undefined
      ? {
          scope: {
            ...(options.scope ?? {}),
            ...(options.authorization === undefined
              ? {}
              : {
                  authorization: summarizeScope(
                    options.authorization,
                    options.target,
                    evaluationNow,
                  ),
                }),
            recordedAt: startedAt,
          },
        }
      : {}),
  }

  const trace = new TraceWriter(paths.tracePath)
  const scanStarted = Date.now()
  const baseline = previousFingerprints(options.root, options.target, paths.id)
  trace.write("run-start", null, {
    target: options.target.id,
    kind: options.target.kind,
    plugins: options.plugins.map((plugin) => plugin.manifest.id),
  })
  for (const skipped of options.skipped ?? []) {
    trace.write("preflight", skipped.plugin, { state: "skipped", reason: skipped.reason })
  }

  const results: PluginRunResult[] = []
  const queue = [...options.plugins]
  while (queue.length > 0) {
    const next = queue.shift()!
    if (next.manifest.exclusive === true) {
      results.push(
        await runPlugin(
          next,
          effectiveOptions,
          paths,
          log,
          trace,
          baseline,
          versionByPlugin.get(next.manifest.id),
        ),
      )
      continue
    }
    const batch: RegisteredPlugin[] = [next]
    while (batch.length < options.settings.concurrency && queue.length > 0) {
      const candidate = queue[0]!
      if (candidate.manifest.exclusive === true) break
      batch.push(queue.shift()!)
    }
    const settled = await Promise.all(
      batch.map((plugin) =>
        runPlugin(
          plugin,
          effectiveOptions,
          paths,
          log,
          trace,
          baseline,
          versionByPlugin.get(plugin.manifest.id),
        ),
      ),
    )
    results.push(...settled)
  }

  const findings = results.flatMap((result) => result.findings)
  meta.finishedAt = new Date().toISOString()
  writeRunMeta(paths, meta)
  writePrivate(paths.findingsJson, `${JSON.stringify(findings, null, 2)}\n`)
  for (const format of options.reportFormats ?? []) trace.write("report", null, { format })
  trace.write("run-end", null, { findings: findings.length, durationMs: Date.now() - scanStarted })
  trace.close()
  pruneRuns(options.root, options.keepRuns ?? options.settings.keepRuns, paths.id)
  return { runId: paths.id, paths, target: options.target, plugins: results, findings }
}
