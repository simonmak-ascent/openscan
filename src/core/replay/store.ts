/**
 * The replay store: `.openscan/replays/<replayId>/replay.json`.
 *
 * One record per replay (0700 directory, 0600 file via `writePrivate`, O_EXCL|O_NOFOLLOW), bounded
 * to the newest 100 entries. A record holds the effective request (references intact) and the
 * response; resolved secret values are never part of it.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"

import type { BuiltRequest } from "../attack/plan.ts"
import { OPENSCAN_DIR, newRunId, writePrivate } from "../evidence.ts"

export const REPLAYS_DIR = path.join(OPENSCAN_DIR, "replays")
export const REPLAY_FILE = "replay.json"
export const REPLAY_KEEP = 100

const REPLAY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export class ReplayStoreError extends Error {}

/** The effective request shape is the shared built-request shape (`{method,url,headers,body?}`). */
export type ReplayRequestRecord = BuiltRequest

export interface ReplayHeader {
  name: string
  value: string
}

export interface ReplayResponseOk {
  ok: true
  status: number
  headers: ReplayHeader[]
  body: string
  bodyLength: number
  bodyCapped: boolean
  durationMs: number
}

export interface ReplayResponseError {
  ok: false
  error: string
  durationMs: number
}

export type ReplayResponse = ReplayResponseOk | ReplayResponseError

/** The names-only summary of a login sequence: declared step count, sorted names and a boolean. */
export interface ReplayLoginSummary {
  steps: number
  cookieNames: string[]
  variableNames: string[]
  reauthenticated: boolean
}

export interface ReplayRecord {
  schemaVersion: 1
  replayId: string
  startedAt: string
  request: ReplayRequestRecord
  response: ReplayResponse
  login?: ReplayLoginSummary
}

const ReplayRequestSchema = z
  .object({
    method: z.string().min(1),
    url: z.string().min(1),
    headers: z.record(z.string(), z.string()),
    body: z.string().optional(),
  })
  .strict()

const ReplayHeaderSchema = z.object({ name: z.string(), value: z.string() }).strict()

const ReplayResponseOkSchema = z
  .object({
    ok: z.literal(true),
    status: z.number().int(),
    headers: z.array(ReplayHeaderSchema),
    body: z.string(),
    bodyLength: z.number().int().nonnegative(),
    bodyCapped: z.boolean(),
    durationMs: z.number().nonnegative(),
  })
  .strict()

const ReplayResponseErrorSchema = z
  .object({
    ok: z.literal(false),
    error: z.string(),
    durationMs: z.number().nonnegative(),
  })
  .strict()

const ReplayLoginSchema = z
  .object({
    steps: z.number().int().min(1).max(20),
    cookieNames: z.array(z.string().min(1)).max(50),
    variableNames: z.array(z.string().min(1)).max(160),
    reauthenticated: z.boolean(),
  })
  .strict()

const ReplayRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    replayId: z.string().regex(REPLAY_ID, "must be a single path segment"),
    startedAt: z.string().min(1),
    request: ReplayRequestSchema,
    response: z.discriminatedUnion("ok", [ReplayResponseOkSchema, ReplayResponseErrorSchema]),
    login: ReplayLoginSchema.optional(),
  })
  .strict()

/** A fresh replay id in the existing run-id format (UTC timestamp + 6 hex). */
export function newReplayId(now: Date = new Date()): string {
  return newRunId(now)
}

/** Parse raw JSON as a replay record; `label` names the source in the error message. */
export function parseReplayRecord(raw: unknown, label = "replay record"): ReplayRecord {
  const parsed = ReplayRecordSchema.safeParse(raw)
  if (!parsed.success) throw new ReplayStoreError(`${label}: ${z.prettifyError(parsed.error)}`)
  return parsed.data as ReplayRecord
}

/** `.openscan` and `.openscan/replays` must be real directories; a planted symlink is refused. */
export function assertReplayStorePath(root: string): void {
  for (const rel of [OPENSCAN_DIR, REPLAYS_DIR]) {
    const full = path.join(root, rel)
    const stat = fs.lstatSync(full, { throwIfNoEntry: false })
    if (stat !== undefined && !stat.isDirectory()) {
      throw new ReplayStoreError(`refusing ${full}: not a real directory`)
    }
  }
}

function assertId(id: string): void {
  if (!REPLAY_ID.test(id)) throw new ReplayStoreError(`invalid replay id ${id}`)
}

/** The existing replay directory, requiring replay.json. */
export function replayDirectory(root: string, id: string): string {
  assertId(id)
  assertReplayStorePath(root)
  const dir = path.join(root, REPLAYS_DIR, id)
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false })
  if (stat === undefined) throw new ReplayStoreError(`no such replay ${id}`)
  if (!stat.isDirectory()) throw new ReplayStoreError(`no such replay ${id}: not a directory`)
  if (!fs.existsSync(path.join(dir, REPLAY_FILE))) {
    throw new ReplayStoreError(`no such replay ${id}: ${REPLAY_FILE} is missing`)
  }
  return dir
}

/** Read and validate one replay record. */
export function readReplay(root: string, id: string): ReplayRecord {
  const dir = replayDirectory(root, id)
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, REPLAY_FILE), "utf8"))
  } catch {
    throw new ReplayStoreError(`replay ${id}: ${REPLAY_FILE} is not valid JSON`)
  }
  return parseReplayRecord(raw, `replay ${id}`)
}

/** Keep the newest `keep` replay directories plus `keepId`; return the names removed. */
export function pruneReplays(root: string, keepId?: string, keep: number = REPLAY_KEEP): string[] {
  assertReplayStorePath(root)
  const store = path.join(root, REPLAYS_DIR)
  if (!fs.existsSync(store)) return []
  const dirs = fs
    .readdirSync(store, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && REPLAY_ID.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  const keepSet = new Set(dirs.slice(Math.max(0, dirs.length - keep)))
  if (keepId !== undefined) keepSet.add(keepId)
  const removed: string[] = []
  for (const name of dirs) {
    if (keepSet.has(name)) continue
    fs.rmSync(path.join(store, name), { recursive: true, force: true })
    removed.push(name)
  }
  return removed
}

/** Write one replay record privately (0700 dir, 0600 file, O_EXCL) and prune old entries. */
export function writeReplay(root: string, record: ReplayRecord): string {
  const checked = parseReplayRecord(record, "replay record")
  assertReplayStorePath(root)
  const dir = path.join(root, REPLAYS_DIR, checked.replayId)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.chmodSync(dir, 0o700)
  const file = path.join(dir, REPLAY_FILE)
  try {
    writePrivate(file, `${JSON.stringify(checked, null, 2)}\n`)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "EEXIST") throw new ReplayStoreError(`replay ${checked.replayId} already exists: ${file}`)
    throw error
  }
  pruneReplays(root, checked.replayId)
  return file
}
