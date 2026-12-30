/**
 * Secret references in plugin arguments: `{env:NAME}` and `{file:path}`.
 *
 * A reference is resolved at exec time by the runner (or preflighted by the CLI) and only the
 * reference itself is ever recorded in run metadata or the trace. The grammar is validated where
 * `plugins.args` enters (`PluginArgSchema`), so a malformed token is a config error, not a surprise
 * once a tool has started.
 */
import fs from "node:fs"
import path from "node:path"

/** At most this many references in one argument entry. */
export const MAX_REFS_PER_ARG = 4
/** The resolved entry may not grow past this many characters. */
export const MAX_RESOLVED_LENGTH = 8192
/** A `{file:path}` source is refused before reading when larger than this. */
export const MAX_SECRET_FILE_BYTES = 65536

export interface SecretRef {
  kind: "env" | "file"
  /** The environment variable name or the file path, as written. */
  name: string
  /** The token exactly as written, e.g. `{env:HOME}`. */
  raw: string
}

/** A reference failed to resolve. The message names the reference, never the value. */
export class SecretRefError extends Error {}

export interface SecretRefOptions {
  env: Readonly<Record<string, string | undefined>>
  /** Base directory a relative `{file:path}` resolves against (the config root). */
  root: string
  /** Injected reader (tests); defaults to `fs.readFileSync(file, "utf8")`. */
  readFile?: (file: string) => string
  maxResolvedLength?: number
  maxFileBytes?: number
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/
const TOKEN = /\{(env|file):([^{}]*)\}/g
const OPEN = /\{(?:env|file):/g
const STICKY = /\{(env|file):([^{}]*)\}/y

/** Every well-formed reference in `value`, in order. */
export function collectSecretRefs(value: string): SecretRef[] {
  const refs: SecretRef[] = []
  for (const match of value.matchAll(TOKEN)) {
    refs.push({ kind: match[1] as SecretRef["kind"], name: match[2] ?? "", raw: match[0] })
  }
  return refs
}

/**
 * Why `value` is not a valid reference-bearing argument, or undefined when it is.
 *
 * Checks the grammar only (a complete token per opener, an uppercase env name, a non-empty file
 * path, at most `MAX_REFS_PER_ARG`); availability is `secretRefProblem`'s job.
 */
export function secretRefSyntaxProblem(value: string): string | undefined {
  if (collectSecretRefs(value).length > MAX_REFS_PER_ARG) {
    return `at most ${MAX_REFS_PER_ARG} secret references are allowed per argument`
  }
  for (const open of value.matchAll(OPEN)) {
    STICKY.lastIndex = open.index ?? 0
    const match = STICKY.exec(value)
    if (match === null) return "malformed secret reference (expected {env:NAME} or {file:path})"
    const [, kind, name] = match
    if (kind === "env" && !ENV_NAME.test(name ?? "")) {
      return "{env:...} needs an uppercase variable name"
    }
    if (kind === "file" && (name ?? "").length === 0) return "{file:...} needs a path"
  }
  return undefined
}

function readFileRef(name: string, options: SecretRefOptions): string {
  const maxFileBytes = options.maxFileBytes ?? MAX_SECRET_FILE_BYTES
  const ref = `{file:${name}}`
  let rootReal: string
  let real: string
  try {
    rootReal = fs.realpathSync(path.resolve(options.root))
    real = fs.realpathSync(path.resolve(options.root, name))
  } catch {
    throw new SecretRefError(`secret reference ${ref} is unreadable`)
  }
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new SecretRefError(`secret reference ${ref} resolves outside the config root`)
  }
  let content: string
  try {
    // O_NONBLOCK: a FIFO inside the root must not block the open before the regular-file check.
    const fd = fs.openSync(
      real,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )
    try {
      const stat = fs.fstatSync(fd)
      if (!stat.isFile()) throw new SecretRefError(`secret reference ${ref} is not a regular file`)
      if (stat.size > maxFileBytes) {
        throw new SecretRefError(`secret reference ${ref} is larger than ${maxFileBytes} bytes`)
      }
      content = options.readFile === undefined ? fs.readFileSync(fd, "utf8") : options.readFile(real)
    } finally {
      fs.closeSync(fd)
    }
  } catch (error) {
    if (error instanceof SecretRefError) throw error
    throw new SecretRefError(`secret reference ${ref} is unreadable`)
  }
  if (content.includes("\0")) throw new SecretRefError(`secret reference ${ref} contains NUL`)
  // Exactly one trailing line ending is the file's, not the secret's.
  const trimmed = content.replace(/\r?\n$/, "")
  if (trimmed === "") throw new SecretRefError(`secret reference ${ref} is empty`)
  return trimmed
}

/**
 * Resolve every reference in `value` in a single pass.
 *
 * A value that itself looks like a token is never re-expanded: the replacement text is not
 * rescanned. Errors carry the reference only, never the resolved (or partial) value.
 */
export function resolveSecretRefs(value: string, options: SecretRefOptions): string {
  const maxResolvedLength = options.maxResolvedLength ?? MAX_RESOLVED_LENGTH
  const resolved = value.replace(TOKEN, (_raw, kind: string, name: string) => {
    if (kind === "env") {
      const envValue = options.env[name]
      if (envValue === undefined || envValue === "") {
        throw new SecretRefError(`secret reference {env:${name}} is not set`)
      }
      return envValue
    }
    return readFileRef(name, options)
  })
  if (resolved.length > maxResolvedLength) {
    const named = collectSecretRefs(value).map((ref) => ref.raw).join(", ")
    throw new SecretRefError(
      `secret reference ${named || "argument"} resolves to more than ${maxResolvedLength} characters`,
    )
  }
  return resolved
}

/**
 * Availability of every reference in `value`, checked exactly as resolution would check it
 * (including the resolved-length cap), returning a message or undefined. The CLI preflight and
 * the runner share this so a run never starts on a reference that cannot resolve.
 */
export function secretRefProblem(value: string, options: SecretRefOptions): string | undefined {
  const syntax = secretRefSyntaxProblem(value)
  if (syntax !== undefined) return syntax
  try {
    resolveSecretRefs(value, options)
    return undefined
  } catch (error) {
    if (error instanceof SecretRefError) return error.message
    throw error
  }
}
