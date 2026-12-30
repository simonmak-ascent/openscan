/**
 * One plugin's lifecycle: preflight and consent, spawn or import, parse and classify, evidence,
 * normalise/dedupe and trace. The only place that starts a tool.
 */
import path from "node:path"
import { pathToFileURL } from "node:url"

import {
  appendPrivate,
  pluginEvidenceDir,
  pluginWorkDir,
  writePrivate,
  type RunPaths,
} from "../evidence.ts"
import { dedupeFindings, normaliseFindings, type Finding } from "../findings.ts"
import { ParseDepthError, ParseTimeoutError, parseOutput } from "../parsers/index.ts"
import type { ExecResult, PluginModule, RawFinding, RunContext } from "../plugin.ts"
import { decide } from "../scope.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { checkpoint, TraceWriter } from "../trace.ts"
import type { PluginOutcome, PluginRunResult, RunnerOptions } from "../runner.ts"
import { substitutePlaceholders, withTargetSeparator } from "./argv.ts"
import { SecretRefError, collectSecretRefs, resolveSecretRefs } from "../secret-ref.ts"
import { cacheKey, settingsDigest } from "../cache.ts"
import { stubFinding } from "./stub.ts"
import { runCodePlugin } from "./code-plugin.ts"
import { OPENSCAN_VERSION } from "../version.ts"
import { classifyCommandExit, limitTag } from "./classify.ts"
import { deadlineExceeded } from "./deadline.ts"
import { childEnv, completeLines, effectiveCommandTimeoutMs, execCaptured, type ExecOptions } from "./exec.ts"

const PARSE_TIMEOUT_MS = 5_000



export async function runPlugin(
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

  if (deadlineExceeded(options.deadlineAt)) {
    const reason = `plugin ${pluginId} not started: the run deadline was reached`
    trace.write("plugin-checkpoint", pluginId, { name: "plugin:deadline", reason: "run-deadline" })
    const findings = normaliseFindings([stubFinding("plugin-timeout", reason, "high")], pluginId)
    return { ...base, outcome: "timeout", findings, durationMs: Date.now() - started }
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
      env: execOptions.env === undefined ? env : { ...env, ...execOptions.env },
      ...(execOptions.stdoutFile === undefined ? {} : { stdoutFile: execOptions.stdoutFile }),
      ...(execOptions.stderrFile === undefined ? {} : { stderrFile: execOptions.stderrFile }),
      ...(signal !== undefined ? { signal } : {}),
    })
  }

  let raw: RawFinding[] = []
  let outcome: PluginOutcome = "ok"
  let execResult: ExecResult | undefined
  let cacheKeyValue: string | undefined
  let cacheHit = false
  try {
    if (plugin.manifest.kind === "command") {
      const spec = plugin.manifest.command!
      // Single pass: a target path containing `{workDir}` must not be re-expanded.
      const substitute = (value: string): string =>
        substitutePlaceholders(value, {
          target: options.target,
          workDir,
          evidenceDir,
          pluginDir: plugin.dir,
        })
      // Extra args come last, after the target and any `--`, and are never substituted.
      const extraArgs = options.pluginArgs?.[pluginId] ?? []
      // Only the configured suffix is resolved, by position: substituted target text never is.
      const refs = extraArgs.flatMap(collectSecretRefs)
      if (refs.length > 0 && options.allowCredentialed !== true) {
        throw new SecretRefError(
          `secret reference ${refs[0]!.raw} needs credentialed consent (--allow-credentialed)`,
        )
      }
      if (refs.length > 0) {
        trace.write("secret-arg", pluginId, { refs: refs.map((ref) => `${ref.kind}:${ref.name}`) })
      }
      const resolvedArgs =
        refs.length === 0
          ? extraArgs
          : extraArgs.map((arg) => resolveSecretRefs(arg, { env: process.env, root: options.root }))
      const argv = [...withTargetSeparator(spec.argv).map(substitute), ...resolvedArgs]
      const [command, ...args] = argv
      if (command === undefined) throw new Error("empty argv")
      // A cache entry is valid only for the exact inputs; only deterministic path adapters qualify.
      // Secret scanners emit raw secrets on stdout: the cache outlives the run store, so they
      // are never cached (the run evidence is the only copy).
      const cacheable =
        options.cache !== undefined &&
        options.targetHash !== undefined &&
        plugin.manifest.exclusive !== true &&
        refs.length === 0 &&
        !plugin.manifest.capabilities.includes("dast") &&
        !plugin.manifest.capabilities.includes("secrets")
      cacheKeyValue = cacheable
        ? cacheKey({
            manifestSha256: options.manifestHashes?.[pluginId] ?? "",
            toolVersion: toolVersion ?? plugin.manifest.version,
            argv,
            targetHash: options.targetHash!,
            scopeFlags: `active:${options.allowActive === true},authorization:${options.authorization !== undefined}`,
            settingsDigest: settingsDigest(options.settings),
            openscanVersion: OPENSCAN_VERSION,
          })
        : undefined
      const hit = cacheKeyValue === undefined ? undefined : options.cache!.get(cacheKeyValue)
      if (hit !== undefined) {
        // A hit is a result without a process: stdout evidence and the truncation state are
        // reproduced. The tool's stderr and the exec trace event are not replayed.
        cacheHit = true
        writePrivate(stdoutPath, hit.stdout)
        writePrivate(stderrPath, "")
        trace.write("plugin-checkpoint", pluginId, { name: "plugin:cache-hit", key: cacheKeyValue!.slice(0, 12) })
        execResult = {
          code: hit.code ?? 0,
          signal: null,
          stdout: hit.stdout,
          stderr: "",
          timedOut: false,
          truncated: hit.truncated === true,
          aborted: false,
        }
      } else {
        execResult = await exec(command, args, {
          cwd: spec.cwd === "target" ? (options.target.path ?? workDir) : workDir,
          timeoutMs: effectiveCommandTimeoutMs(spec.timeoutMs, options.settings),
          ...(spec.maxStdoutBytes !== undefined ? { maxStdoutBytes: spec.maxStdoutBytes } : {}),
          stdoutFile: stdoutPath,
          stderrFile: stderrPath,
        })
      }
      const stdoutCap = spec.maxStdoutBytes ?? options.settings.maxStdoutBytes
      // Output was streamed to the evidence files by the spawner; only the cap marker is appended.
      if (execResult.truncated) {
        appendPrivate(stdoutPath, `\n[openscan: output truncated at ${stdoutCap} bytes]\n`)
      }
      if (hit === undefined) trace.write("exec", pluginId, {
        code: execResult.code,
        timedOut: execResult.timedOut,
        truncated: execResult.truncated,
        durationMs: Date.now() - started,
        ...(extraArgs.length > 0 ? { args: extraArgs } : {}),
      })
      const deadlineAbort = execResult.aborted === true && deadlineExceeded(options.deadlineAt)
      if (execResult.timedOut || deadlineAbort) {
        outcome = "timeout"
        const timeoutFinding = stubFinding(
          "plugin-timeout",
          deadlineAbort
            ? `plugin ${pluginId} stopped at the run deadline`
            : `plugin ${pluginId} timed out; process group killed`,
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
          ...limitTag(parseError),
        })
      } else {
        const code = execResult.code
        const exitClass = classifyCommandExit(code, spec)
        if (exitClass === "fatal") {
          outcome = "error"
          raw = [
            stubFinding(
              "plugin-error",
              `plugin ${pluginId} exited ${code}: ${execResult.stderr.slice(-2000)}`,
              "high",
            ),
          ]
        } else if (exitClass === "findings") {
          const context = {
            plugin: pluginId,
            evidence: [evidenceRel],
            ...(options.target.path !== undefined ? { target: options.target.path } : {}),
          }
          const parseStarted = Date.now()
          try {
            raw = parseOutput(spec.parser, execResult.truncated ? completeLines(execResult.stdout) : execResult.stdout, context)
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
              ...(execResult.truncated ? { limit: "output-cap" } : {}),
              ...limitTag(error),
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
      const code = await runCodePlugin({
        plugin,
        options,
        paths,
        trace,
        pluginId,
        workDir,
        evidenceDir,
        pluginLog,
        exec,
        started,
      })
      outcome = code.outcome
      raw = code.raw
    }
  } catch (error) {
    outcome = "error"
    raw = [stubFinding("plugin-error", `plugin ${pluginId} failed: ${String(error)}`, "high")]
  }

  if (
    cacheKeyValue !== undefined &&
    options.cache !== undefined &&
    !cacheHit &&
    (outcome === "ok" || outcome === "findings") &&
    execResult !== undefined
  ) {
    try {
      options.cache.set(cacheKeyValue, execResult.stdout, execResult.truncated, execResult.code)
    } catch (error) {
      // The cache is an optimisation: a write failure must not fail the scan.
      pluginLog(`cache write failed: ${String(error)}`)
    }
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
