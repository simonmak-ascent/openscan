/**
 * One plugin's lifecycle: preflight and consent, spawn or import, parse and classify, evidence,
 * normalise/dedupe and trace. The only place that starts a tool.
 */
import path from "node:path"
import { pathToFileURL } from "node:url"

import { pluginEvidenceDir, pluginWorkDir, writePrivate, type RunPaths } from "../evidence.ts"
import { dedupeFindings, normaliseFindings, type Finding } from "../findings.ts"
import { ParseDepthError, ParseTimeoutError, parseOutput } from "../parsers/index.ts"
import type { ExecResult, PluginModule, RawFinding, RunContext } from "../plugin.ts"
import { decide } from "../scope.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { checkpoint, TraceWriter } from "../trace.ts"
import type { PluginOutcome, PluginRunResult, RunnerOptions } from "../runner.ts"
import { substitutePlaceholders, withTargetSeparator } from "./argv.ts"
import { classifyCommandExit, limitTag } from "./classify.ts"
import { childEnv, execCaptured, type ExecOptions } from "./exec.ts"

const PARSE_TIMEOUT_MS = 5_000

function stubFinding(rule: string, message: string, severity: Finding["severity"]): RawFinding {
  return { rule, title: rule, severity, message }
}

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
      const substitute = (value: string): string =>
        substitutePlaceholders(value, {
          target: options.target,
          workDir,
          evidenceDir,
          pluginDir: plugin.dir,
        })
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
