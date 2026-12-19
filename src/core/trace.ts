/**
 * The run trace: one JSON object per line in `.openscan/runs/<runId>/trace.jsonl`.
 *
 * Every line is OTel-shaped enough to convert: `at` (timestamp), `event` (event name), `plugin`
 * (null for run-level events), `data` (attributes). Strings in `data` are capped at 500
 * characters and raw stdout/stderr is never copied in, so the trace is safe to share.
 */
import fs from "node:fs"
import path from "node:path"

export type TraceEventName =
  | "run-start"
  | "plugin-start"
  | "preflight"
  | "plugin-unavailable"
  | "exec"
  | "parse"
  | "normalise"
  | "dedupe"
  | "report"
  | "run-end"
  | "plugin-checkpoint"
  | "scope-unconfirmed"
  | "scope-refused"
  | "secret-arg"

export interface TraceEvent {
  seq: number
  at: string
  event: TraceEventName
  plugin: string | null
  data: Record<string, unknown>
}

export const TRACE_MAX_STRING = 500

/** Recursively cap strings, arrays and object breadth so one event cannot flood the file. */
export function capTraceData(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > TRACE_MAX_STRING ? `${value.slice(0, TRACE_MAX_STRING)}…` : value
  }
  if (Array.isArray(value)) return value.slice(0, 50).map(capTraceData)
  if (value !== null && typeof value === "object") {
    const capped: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) capped[key] = capTraceData(child)
    return capped
  }
  return value
}

export class TraceWriter {
  readonly file: string
  readonly #fd: number
  #seq = 0

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    this.file = file
    this.#fd = fs.openSync(
      file,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW,
      0o600,
    )
    fs.chmodSync(file, 0o600)
  }

  write(
    event: TraceEventName,
    plugin: string | null = null,
    data: Record<string, unknown> = {},
  ): TraceEvent {
    this.#seq += 1
    const entry: TraceEvent = {
      seq: this.#seq,
      at: new Date().toISOString(),
      event,
      plugin,
      data: capTraceData(data) as Record<string, unknown>,
    }
    fs.writeSync(this.#fd, `${JSON.stringify(entry)}\n`)
    return entry
  }

  close(): void {
    fs.closeSync(this.#fd)
  }
}

/** A plugin's own checkpoint: the event is always `plugin-checkpoint`, the name lives in data. */
export function checkpoint(
  writer: TraceWriter,
  plugin: string,
  name: string,
  data: Record<string, unknown> = {},
): TraceEvent {
  return writer.write("plugin-checkpoint", plugin, { ...data, name: `plugin:${name}` })
}

export function readTrace(file: string): TraceEvent[] {
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as TraceEvent)
}
