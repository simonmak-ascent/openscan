/**
 * Isolated working directory for command adapters that must not read target-workspace config.
 *
 * Only the manifest-declared plain files are copied from the target root (regular files only, a
 * symlink is skipped, 5 MiB per-file cap) into `<workDir>/isolated`; empty 0600 npmrc files and a
 * `pnpm-workspace.yaml` pinning the workspace root there are created, and the child env gets the
 * adapter's `envValues` plus npm user/global config variables. No other target file (notably no
 * target `.npmrc`, and no ancestor workspace file) is visible to the child, and the pinned
 * registry in `envValues` cannot be overridden by one.
 */
import fs from "node:fs"
import path from "node:path"

import { writePrivate } from "../evidence.ts"

export const MAX_ISOLATED_FILE_BYTES = 5 * 1024 * 1024

export class IsolatedError extends Error {}

export interface IsolatedInput {
  /** The target root; undefined when the target is not a path target. */
  targetRoot: string | undefined
  workDir: string
  files: readonly string[]
  envValues?: Readonly<Record<string, string>>
}

export interface IsolatedDir {
  cwd: string
  env: Record<string, string>
}

/** Isolation for a command spec: none without `isolatedFiles`, a fixed error for a non-path target. */
export function isolationForSpec(
  spec: { isolatedFiles?: readonly string[]; envValues?: Record<string, string> },
  target: { kind: string; path?: string },
  workDir: string,
): IsolatedDir | undefined {
  if (spec.isolatedFiles === undefined) return undefined
  return prepareIsolated({
    targetRoot: target.kind === "path" ? target.path : undefined,
    workDir,
    files: spec.isolatedFiles,
    ...(spec.envValues === undefined ? {} : { envValues: spec.envValues }),
  })
}

const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function copyRegularFile(source: string, destination: string): void {
  let stat: fs.Stats
  try {
    stat = fs.lstatSync(source)
  } catch {
    return
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_ISOLATED_FILE_BYTES) return
  let fd: number
  try {
    // O_NONBLOCK: a FIFO swapped in after the lstat must not block the open before the fstat.
    fd = fs.openSync(
      source,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )
  } catch {
    return
  }
  try {
    // Re-check the opened descriptor: the lstat above is not race-free (symlink swap / growth).
    const opened = fs.fstatSync(fd)
    if (!opened.isFile() || opened.size > MAX_ISOLATED_FILE_BYTES) return
    const content = fs.readFileSync(fd)
    const out = fs.openSync(
      destination,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC,
      0o600,
    )
    try {
      fs.writeFileSync(out, content)
    } finally {
      fs.closeSync(out)
    }
  } finally {
    fs.closeSync(fd)
  }
}

/** Prepare `<workDir>/isolated` with the copied files, an empty npmrc and the child env additions. */
export function prepareIsolated(input: IsolatedInput): IsolatedDir {
  if (input.targetRoot === undefined) {
    throw new IsolatedError("isolated files need a path target")
  }
  const cwd = path.join(input.workDir, "isolated")
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 })
  for (const name of input.files) {
    if (!PLAIN_NAME.test(name)) continue
    copyRegularFile(path.join(input.targetRoot, name), path.join(cwd, name))
  }
  const emptyFile = (name: string): string => {
    const file = path.join(cwd, name)
    fs.rmSync(file, { force: true })
    writePrivate(file, "")
    return file
  }
  emptyFile(".npmrc")
  const userconfig = emptyFile(".npmrc-user")
  const globalconfig = emptyFile(".npmrc-global")
  // Pin the workspace root inside the isolated dir: pnpm's upward search for pnpm-workspace.yaml
  // would otherwise reach an ancestor target and load its .npmrc (proxy, strict-ssl) as workspace config.
  const workspace = path.join(cwd, "pnpm-workspace.yaml")
  fs.rmSync(workspace, { force: true })
  writePrivate(workspace, "packages: []\n")
  return {
    cwd,
    env: {
      ...(input.envValues ?? {}),
      npm_config_userconfig: userconfig,
      npm_config_globalconfig: globalconfig,
    },
  }
}
