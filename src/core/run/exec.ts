/**
 * The single spawner: env allowlist, argv arrays, output caps, timeout and process-group kill.
 *
 * Nothing else in the tree imports `node:child_process` for scanning; plugins reach tools through
 * the runner, never by spawning themselves.
 */
import { spawn } from "node:child_process"

import type { ExecResult } from "../plugin.ts"

/** Everything else is dropped, including NODE_OPTIONS, *_TOKEN, *_KEY, AWS_*, GITHUB_TOKEN. */
export const ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TMPDIR"] as const

const KILL_GRACE_MS = 5_000

/** Defaults when the caller sets no limit: the values the runner has always used. */
export const DEFAULT_MAX_STDOUT_BYTES = 10 * 1024 * 1024
export const DEFAULT_MAX_STDERR_BYTES = 1024 * 1024
export const DEFAULT_TIMEOUT_MS = 120_000

export interface ExecOptions {
  cwd?: string
  timeoutMs?: number
  maxStdoutBytes?: number
  maxStderrBytes?: number
  env?: Record<string, string>
  signal?: AbortSignal
}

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
  const maxStdout = options.maxStdoutBytes ?? DEFAULT_MAX_STDOUT_BYTES
  const maxStderr = options.maxStderrBytes ?? DEFAULT_MAX_STDERR_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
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
