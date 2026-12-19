/** The CLI argument grammar: permissive, hand-written, no dependency. */

export interface ParsedArgs {
  command: string[]
  flags: Map<string, string[]>
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key) ?? []
  values.push(value)
  map.set(key, values)
}

/** `--flag value`, `--flag=value`, repeated flags accumulate; everything else is positional. */
export function parseArgs(argv: string[]): ParsedArgs {
  const command: string[] = []
  const flags = new Map<string, string[]>()
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (!arg.startsWith("--")) {
      command.push(arg)
      continue
    }
    const eq = arg.indexOf("=")
    if (eq !== -1) {
      push(flags, arg.slice(2, eq), arg.slice(eq + 1))
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      push(flags, arg.slice(2), next)
      index += 1
    } else {
      push(flags, arg.slice(2), "true")
    }
  }
  return { command, flags }
}

export function last(args: ParsedArgs, name: string): string | undefined {
  return args.flags.get(name)?.at(-1)
}

export function all(args: ParsedArgs, name: string): string[] {
  return args.flags.get(name) ?? []
}

export function has(args: ParsedArgs, name: string): boolean {
  return args.flags.has(name)
}

export function numberFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = last(args, name)
  if (raw === undefined) return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} needs a positive integer`)
  return value
}

/** A boolean flag counts only when present and not an explicit false-like value. */
export function flagOn(args: ParsedArgs, name: string): boolean {
  const value = last(args, name)
  return value !== undefined && value !== "false" && value !== "0" && value !== "no"
}
