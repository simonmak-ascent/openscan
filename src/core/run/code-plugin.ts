/** A code plugin runs in-process under a timeout and an abort race; it never spawns by itself. */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import type { RunPaths } from "../evidence.ts"
import type { ExecResult, PluginModule, RawFinding, RunContext } from "../plugin.ts"
import type { RegisteredPlugin } from "../registry.ts"
import { checkpoint, type TraceWriter } from "../trace.ts"
import { stubFinding } from "./stub.ts"
import type { PluginOutcome, RunnerOptions } from "./types.ts"
import { SecretRefError, collectSecretRefs, resolveSecretRefs } from "../secret-ref.ts"

/** After a code-plugin timeout, the grace given to the aborted run() so its findings are kept. */
export const PARTIAL_GRACE_MS = 10_000

export interface CodePluginInput {
  plugin: RegisteredPlugin
  options: RunnerOptions
  paths: RunPaths
  trace: TraceWriter
  pluginId: string
  workDir: string
  evidenceDir: string
  pluginLog: (message: string) => void
  exec: (
    command: string,
    args: string[],
    execOptions?: {
      cwd?: string
      timeoutMs?: number
      signal?: AbortSignal
      env?: Record<string, string>
    },
  ) => Promise<ExecResult>
  started: number
}

export interface CodePluginResult {
  outcome: PluginOutcome
  raw: RawFinding[]
}

export async function runCodePlugin(input: CodePluginInput): Promise<CodePluginResult> {
  const { plugin, options, paths, trace, pluginId, workDir, evidenceDir, pluginLog, exec, started } = input
  let outcome: PluginOutcome = "ok"
  let raw: RawFinding[] = []
  const entry = path.resolve(plugin.dir, plugin.manifest.entry ?? "")
  const pluginReal = fs.realpathSync(plugin.dir)
  let entryReal: string
  try {
    entryReal = fs.realpathSync(entry)
  } catch {
    throw new Error(`code plugin ${pluginId} entry is missing`)
  }
  if (entryReal !== pluginReal && !entryReal.startsWith(pluginReal + path.sep)) {
    throw new Error(`code plugin ${pluginId} entry resolves outside its plugin directory`)
  }
  const module = (await import(pathToFileURL(entryReal).href)) as { default?: PluginModule }
  const securityPlugin = module.default
  if (securityPlugin?.run === undefined) {
    throw new Error(`code plugin ${pluginId} has no default export with run(ctx)`)
  }
  const rawArgs = options.pluginArgs?.[pluginId] ?? []
  const refs = rawArgs.flatMap(collectSecretRefs)
  if (refs.length > 0 && options.allowCredentialed !== true) {
    throw new SecretRefError(
      `secret reference ${refs[0]!.raw} needs credentialed consent (--allow-credentialed)`,
    )
  }
  if (refs.length > 0) {
    trace.write("secret-arg", pluginId, { refs: refs.map((ref) => `${ref.kind}:${ref.name}`) })
  }
  // The raw list is what a plugin may log; the resolved copy is an explicit opt-in for `exec`.
  const resolvedArgs =
    refs.length === 0
      ? rawArgs
      : rawArgs.map((arg) => resolveSecretRefs(arg, { env: process.env, root: options.root }))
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
    args: rawArgs,
    resolvedArgs,
    root: options.root,
    ...(options.allowCredentialed === undefined ? {} : { allowCredentialed: options.allowCredentialed }),
    signal: controller.signal,
    exec: (command, args, execOptions = {}) =>
      exec(command, args, { ...execOptions, signal: execOptions.signal ?? controller.signal }),
  }
  let partial: { findings?: RawFinding[]; error?: string } | undefined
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
        const runPromise = securityPlugin.run(context)
        raw = await Promise.race([
          runPromise,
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
        if (codeTimedOut) {
          const graceMs = options.partialGraceMs ?? PARTIAL_GRACE_MS
          partial = await new Promise((resolve) => {
            const done = (value: { findings?: RawFinding[]; error?: string }): void => {
              clearTimeout(timer)
              options.signal?.removeEventListener("abort", onExternalAbort)
              resolve(value)
            }
            const onExternalAbort = (): void => done({ error: "aborted" })
            const timer = setTimeout(() => done({ error: "grace expired" }), graceMs)
            if (options.signal?.aborted) onExternalAbort()
            else options.signal?.addEventListener("abort", onExternalAbort, { once: true })
            runPromise.then(
              (findings) => done({ findings }),
              (error: unknown) => done({ error: String(error) }),
            )
          })
        }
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
    const timeoutFinding = stubFinding(
      "plugin-timeout",
      `plugin ${pluginId} did not finish within ${options.settings.codeTimeoutMs} ms`,
      "high",
    )
    raw = partial?.findings !== undefined ? [timeoutFinding, ...partial.findings] : [timeoutFinding]
    trace.write("parse", pluginId, {
      partial: true,
      reason: "code-timeout",
      ...(partial?.findings !== undefined
        ? { findings: partial.findings.length }
        : { error: partial?.error ?? "no findings" }),
    })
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
  return { outcome, raw }
}
