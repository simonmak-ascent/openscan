import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  REPLAYS_DIR,
  REPLAY_FILE,
  ReplayStoreError,
  newReplayId,
  parseReplayRecord,
  pruneReplays,
  readReplay,
  writeReplay,
  type ReplayRecord,
} from "./store.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-replay-store-"))
  scratch.push(dir)
  return dir
}

function record(id = "20261230T000000Z-abcdef"): ReplayRecord {
  return {
    schemaVersion: 1,
    replayId: id,
    startedAt: "2026-12-30T00:00:00.000Z",
    request: { method: "GET", url: "http://h.test/a", headers: { "X-Token": "{env:TOKEN}" } },
    response: {
      ok: true,
      status: 200,
      headers: [{ name: "content-type", value: "text/plain" }],
      body: "hello",
      bodyLength: 5,
      bodyCapped: false,
      durationMs: 3,
    },
  }
}

describe("replay store", () => {
  it("round-trips a record privately and keeps a reference token intact", () => {
    const root = tempRoot()
    const file = writeReplay(root, record())
    expect(file).toBe(path.join(root, REPLAYS_DIR, "20261230T000000Z-abcdef", REPLAY_FILE))
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700)
    const back = readReplay(root, "20261230T000000Z-abcdef")
    expect(back).toEqual(record())
    expect(back.request.headers["X-Token"]).toBe("{env:TOKEN}")
    const capped = { ...record("20261230T000001Z-000001"), response: { ...record().response, bodyCapped: true } }
    writeReplay(root, capped as ReplayRecord)
    expect((readReplay(root, "20261230T000001Z-000001").response as { bodyCapped: boolean }).bodyCapped).toBe(true)
    expect(newReplayId(new Date("2026-12-30T01:02:03.000Z"))).toMatch(/^20261230T010203Z-[0-9a-f]{6}$/)
  })

  it("rejects unknown keys, wrong schemaVersion, bad response shapes and invalid ids", () => {
    const good = record()
    expect(() => parseReplayRecord({ ...good, extra: true })).toThrow(ReplayStoreError)
    expect(() => parseReplayRecord({ ...good, schemaVersion: 2 })).toThrow(ReplayStoreError)
    expect(() => parseReplayRecord({ ...good, response: { ok: true, status: 200 } })).toThrow(ReplayStoreError)
    expect(() => parseReplayRecord({ ...good, response: { ok: false, error: "x", durationMs: -1 } })).toThrow(
      ReplayStoreError,
    )
    expect(() => parseReplayRecord({ ...good, replayId: "a/b" })).toThrow(ReplayStoreError)
    expect(() => parseReplayRecord({ ...good, replayId: "../x" })).toThrow(ReplayStoreError)
    const failed = parseReplayRecord({ ...good, response: { ok: false, error: "timed out (TimeoutError)", durationMs: 1 } })
    expect(failed.response).toEqual({ ok: false, error: "timed out (TimeoutError)", durationMs: 1 })
  })

  it("keeps a legacy record without login parsing and round-trips a names-only login summary", () => {
    const root = tempRoot()
    const legacy = parseReplayRecord(record())
    expect(legacy.login).toBeUndefined()
    const withLogin: ReplayRecord = {
      ...record("20261230T000003Z-000003"),
      login: {
        steps: 2,
        cookieNames: ["pre", "session"],
        variableNames: ["csrf"],
        reauthenticated: true,
      },
    }
    const file = writeReplay(root, withLogin)
    expect(readReplay(root, "20261230T000003Z-000003")).toEqual(withLogin)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(() =>
      parseReplayRecord({
        ...withLogin,
        login: { ...withLogin.login, cookieValues: ["secret"] },
      }),
    ).toThrow(ReplayStoreError)
    expect(() =>
      parseReplayRecord({ ...withLogin, login: { steps: 0, cookieNames: [], variableNames: [], reauthenticated: false } }),
    ).toThrow(ReplayStoreError)
  })

  it("refuses a second write to the same id and reads missing or corrupt records as errors", () => {
    const root = tempRoot()
    writeReplay(root, record())
    expect(() => writeReplay(root, record())).toThrow(/already exists/)
    expect(() => readReplay(root, "20261230T000000Z-ffffff")).toThrow(/no such replay/)
    expect(() => readReplay(root, "../x")).toThrow(/invalid replay id/)
    const dir = path.join(root, REPLAYS_DIR, "20261230T000002Z-000002")
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dir, REPLAY_FILE), "{not json")
    expect(() => readReplay(root, "20261230T000002Z-000002")).toThrow(/not valid JSON/)
    fs.writeFileSync(path.join(dir, REPLAY_FILE), JSON.stringify({ ...record("20261230T000002Z-000002"), extra: 1 }))
    expect(() => readReplay(root, "20261230T000002Z-000002")).toThrow(ReplayStoreError)
  })

  it("refuses a symlinked .openscan or .openscan/replays", () => {
    const root = tempRoot()
    const elsewhere = tempRoot()
    fs.symlinkSync(elsewhere, path.join(root, ".openscan"))
    expect(() => writeReplay(root, record())).toThrow(/not a real directory/)

    const root2 = tempRoot()
    fs.mkdirSync(path.join(root2, ".openscan"), { mode: 0o700 })
    fs.symlinkSync(elsewhere, path.join(root2, REPLAYS_DIR))
    expect(() => writeReplay(root2, record())).toThrow(/not a real directory/)
  })

  it("prunes the oldest entries beyond 100 while keeping the current id", () => {
    const root = tempRoot()
    const store = path.join(root, REPLAYS_DIR)
    fs.mkdirSync(store, { recursive: true, mode: 0o700 })
    const names = Array.from({ length: 105 }, (_, i) => `20261201T000000Z-${String(i).padStart(6, "0")}`)
    for (const name of names) fs.mkdirSync(path.join(store, name), { recursive: true, mode: 0o700 })
    const current = "20261101T000000Z-aaaaaa"
    fs.mkdirSync(path.join(store, current), { recursive: true, mode: 0o700 })
    const removed = pruneReplays(root, current)
    expect(removed.sort()).toEqual(names.slice(0, 5).sort())
    const left = fs.readdirSync(store).sort()
    expect(left).toHaveLength(101)
    expect(left).toContain(current)
    expect(left).toContain(names[104])
    expect(left).not.toContain(names[0])
  })
})
