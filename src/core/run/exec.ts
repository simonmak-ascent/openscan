/**
 * The single spawner: env allowlist, argv arrays, output caps, timeout and process-group kill.
 *
 * Nothing else in the tree imports `node:child_process` for scanning; plugins reach tools through
 * the runner, never by spawning themselves.
 */
import { spawn } from "node:child_process"
import fs from "node:fs"

import type { ExecResult } from "../plugin.ts"
import type { ScanSettings } from "../config.ts"
import { openPrivate } from "../evidence.ts"

/** Everything else is dropped, including NODE_OPTIONS, *_TOKEN, *_KEY, AWS_*, GITHUB_TOKEN. */
export const ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TMPDIR"] as const

const KILL_GRACE_MS = 5_000

/** Defaults when the caller sets no limit: the values the runner has always used. */
export const DEFAULT_MAX_STDOUT_BYTES = 10 * 1024 * 1024
export const DEFAULT_MAX_STDERR_BYTES = 1024 * 1024
export const DEFAULT_TIMEOUT_MS = 120_000

/** The text through its last newline when a byte cap cut it mid-line; otherwise the text unchanged. */
export function completeLines(text: string): string {
  if (text === "" || text.endsWith("\n")) return text
  const last = text.lastIndexOf("\n")
  return last === -1 ? text : text.slice(0, last + 1)
}

/**
 * The timeout one command execution gets. A manifest timeout applies unless the operator set
 * `scan.timeoutMs`, which is then an upper bound; 0 means uncapped, so an explicit operator value
 * still bounds it.
 */
export function effectiveCommandTimeoutMs(
  manifestTimeoutMs: number | undefined,
  settings: ScanSettings,
): number {
  if (manifestTimeoutMs === undefined) return settings.commandTimeoutMs
  if (settings.commandTimeoutMsExplicit !== true) return manifestTimeoutMs
  if (manifestTimeoutMs === 0) return settings.commandTimeoutMs
  return Math.min(manifestTimeoutMs, settings.commandTimeoutMs)
}

export interface ExecOptions {
  /** Stream capped output here (created 0600 through the evidence helpers) instead of buffering it. */
  stdoutFile?: string
  stderrFile?: string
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
  // An already-aborted run (the deadline passed) is refused before any file or process exists.
  if (options.signal?.aborted) {
    return Promise.resolve({
      code: null,
      signal: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      truncated: false,
      aborted: true,
    })
  }
  let stdoutFd: number | undefined
  let stderrFd: number | undefined
  try {
    if (options.stdoutFile !== undefined) stdoutFd = openPrivate(options.stdoutFile)
    if (options.stderrFile !== undefined) stderrFd = openPrivate(options.stderrFile)
  } catch (error) {
    if (stdoutFd !== undefined) fs.closeSync(stdoutFd)
    throw error
  }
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

    /**
     * Read what was captured through the open descriptor: a child that swapped the evidence file
     * for a symlink after exiting must not be able to make us read another file.
     */
    const readCaptured = (fd: number | undefined, file: string | undefined, buffered: Buffer[]): string => {
      if (file === undefined) return Buffer.concat(buffered).toString("utf8")
      if (fd === undefined) return ""
      try {
        const stat = fs.fstatSync(fd)
        if (!stat.isFile()) return ""
        const buffer = Buffer.alloc(stat.size)
        let read = 0
        while (read < stat.size) {
          const count = fs.readSync(fd, buffer, read, stat.size - read, read)
          if (count <= 0) break
          read += count
        }
        return buffer.subarray(0, read).toString("utf8")
      } catch {
        return ""
      }
    }

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      if (timeout !== undefined) clearTimeout(timeout)
      if (killTimer !== undefined) clearTimeout(killTimer)
      options.signal?.removeEventListener("abort", onAbort)
      const stdoutText = readCaptured(stdoutFd, options.stdoutFile, stdout)
      const stderrText = readCaptured(stderrFd, options.stderrFile, stderr)
      for (const fd of [stdoutFd, stderrFd]) {
        if (fd !== undefined) {
          try {
            fs.closeSync(fd)
          } catch {
            // Already closed by a failed write.
          }
        }
      }
      resolve({
        code,
        signal,
        stdout: stdoutText,
        stderr: stderrText,
        timedOut,
        truncated,
        aborted: options.signal?.aborted === true,
      })
    }

    const onAbort = (): void => {
      killTree(child)
      scheduleForceKill()
    }
    if (options.signal?.aborted) onAbort()
    else options.signal?.addEventListener("abort", onAbort, { once: true })

    child.stdout?.on("data", (chunk: Buffer) => {
      if (settled) return
      if (stdoutBytes >= maxStdout) {
        truncated = true
        return
      }
      const room = maxStdout - stdoutBytes
      const slice = chunk.byteLength > room ? chunk.subarray(0, room) : chunk
      if (stdoutFd === undefined) stdout.push(slice)
      else {
        try {
          fs.writeSync(stdoutFd, slice)
        } catch {
          // The child must die before more chunks reuse this descriptor number: force-kill
          // after the grace period and let `close` finish the promise.
          killTree(child)
          scheduleForceKill()
          return
        }
      }
      stdoutBytes += slice.byteLength
      if (chunk.byteLength > room) truncated = true
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      if (settled) return
      if (stderrBytes >= maxStderr) return
      const room = maxStderr - stderrBytes
      const slice = chunk.byteLength > room ? chunk.subarray(0, room) : chunk
      if (stderrFd === undefined) stderr.push(slice)
      else {
        try {
          fs.writeSync(stderrFd, slice)
        } catch {
          // The child must die before more chunks reuse this descriptor number: force-kill
          // after the grace period and let `close` finish the promise.
          killTree(child)
          scheduleForceKill()
          return
        }
      }
      stderrBytes += slice.byteLength
    })
    child.on("error", () => finish(null, null))
    child.on("close", (code, signal) => finish(code, signal))
  })
}
