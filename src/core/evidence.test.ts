import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  aiDirectory,
  appendPrivate,
  assertRealDirChain,
  openPrivate,
  createRunPaths,
  isValidRunId,
  pruneRuns,
  runDirectory,
  writePrivate,
  writeRunMeta,
  type RunMeta,
} from "./evidence.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-evidence-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("createRunPaths", () => {
  it("creates a 0700 run directory with a trace path", () => {
    const root = tempDir()
    const paths = createRunPaths(root, "20261215T000000Z-abcdef")
    expect(fs.statSync(paths.dir).mode & 0o777).toBe(0o700)
    expect(paths.tracePath).toBe(path.join(paths.dir, "trace.jsonl"))
    expect(fs.existsSync(paths.workDir)).toBe(true)
  })
})

describe("writePrivate", () => {
  it("writes mode 0600", () => {
    const file = path.join(tempDir(), "nested", "out.json")
    writePrivate(file, "{}")
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(fs.readFileSync(file, "utf8")).toBe("{}")
  })

  it("refuses to rewrite an existing file (O_EXCL)", () => {
    const file = path.join(tempDir(), "once.txt")
    writePrivate(file, "first")
    expect(() => writePrivate(file, "second")).toThrow(/EEXIST/)
    expect(fs.readFileSync(file, "utf8")).toBe("first")
  })

  it("removes a partial file when the write fails", () => {
    const file = path.join(tempDir(), "partial.txt")
    expect(() => writePrivate(file, null as unknown as string)).toThrow()
    expect(fs.existsSync(file)).toBe(false)
  })

  it("refuses a symlinked parent directory", () => {
    const dir = tempDir()
    const real = path.join(dir, "real")
    fs.mkdirSync(real)
    const link = path.join(dir, "link")
    fs.symlinkSync(real, link)
    expect(() => writePrivate(path.join(link, "f.txt"), "x")).toThrow(/not a real directory/)
  })

  it("refuses a symlink at the path (O_NOFOLLOW)", () => {
    const dir = tempDir()
    const real = path.join(dir, "real.txt")
    fs.writeFileSync(real, "real")
    const link = path.join(dir, "link.txt")
    fs.symlinkSync(real, link)
    // O_EXCL refuses any existing path; O_NOFOLLOW is the second line of defence without it.
    expect(() => writePrivate(link, "redirected")).toThrow(/EEXIST|ELOOP/)
    expect(fs.readFileSync(real, "utf8")).toBe("real")
  })
})

describe("writeRunMeta", () => {
  it("records the target, the tool inventory and the report formats", () => {
    const root = tempDir()
    const paths = createRunPaths(root, "20261215T000000Z-abcdef")
    const meta: RunMeta = {
      runId: paths.id,
      startedAt: "2026-12-15T00:00:00.000Z",
      openscanVersion: "0.1.0",
      target: { id: "owasp-lab", kind: "path", path: "/repo/targets/owasp-lab" },
      plugins: [],
      tools: [
        {
          id: "semgrep",
          name: "Semgrep",
          version: "1.185.0",
          versionSource: "binary",
          capabilities: ["sast"],
        },
      ],
      reportFormats: ["json", "sarif"],
    }
    writeRunMeta(paths, meta)
    const read = JSON.parse(fs.readFileSync(paths.runJson, "utf8")) as RunMeta
    expect(read.target.id).toBe("owasp-lab")
    expect(read.tools[0]?.id).toBe("semgrep")
    expect(read.reportFormats).toEqual(["json", "sarif"])
    expect(fs.statSync(paths.runJson).mode & 0o777).toBe(0o600)
  })
})

describe("pruneRuns", () => {
  it("keeps the newest runs and never the current one", () => {
    const root = tempDir()
    const ids = ["20261215T000001Z-aaaaaa", "20261215T000002Z-bbbbbb", "20261215T000003Z-cccccc"]
    for (const id of ids) createRunPaths(root, id)
    const removed = pruneRuns(root, 1, ids[2]!)
    expect([...removed].sort()).toEqual([ids[0], ids[1]])
    expect(fs.readdirSync(path.join(root, ".openscan", "runs"))).toEqual([ids[2]])
  })
})

describe("runDirectory", () => {
  it("returns the run directory for a valid id", () => {
    const root = tempDir()
    const paths = createRunPaths(root, "20261215T000000Z-abcdef")
    writePrivate(paths.findingsJson, "[]")
    expect(runDirectory(root, paths.id)).toBe(paths.dir)
  })

  it("rejects a symlinked run directory", () => {
    const root = tempDir()
    const paths = createRunPaths(root, "20261215T000000Z-abcdef")
    writePrivate(paths.findingsJson, "[]")
    fs.symlinkSync(paths.dir, path.join(root, ".openscan", "runs", "linked"))
    expect(() => runDirectory(root, "linked")).toThrow(/not a directory/)
  })

  it("rejects a traversal id and a missing run", () => {
    const root = tempDir()
    expect(() => runDirectory(root, "../escape")).toThrow(/invalid run id/)
    expect(() => runDirectory(root, "20261215T000000Z-abcdef")).toThrow(/no such run/)
  })
})

describe("aiDirectory", () => {
  it("is the ai subdirectory of a run", () => {
    expect(aiDirectory("/runs/x")).toBe(path.join("/runs/x", "ai"))
  })
})

describe("openPrivate and appendPrivate", () => {
  it("streams into a new 0600 file and appends to it", () => {
    const file = path.join(tempDir(), "nested", "stream.log")
    const fd = openPrivate(file)
    fs.writeSync(fd, "first")
    fs.closeSync(fd)
    appendPrivate(file, "-second")
    expect(fs.readFileSync(file, "utf8")).toBe("first-second")
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })

  it("refuses an existing file and a symlink", () => {
    const dir = tempDir()
    const file = path.join(dir, "once.log")
    fs.closeSync(openPrivate(file))
    expect(() => openPrivate(file)).toThrow(/EEXIST/)
    const real = path.join(dir, "real.log")
    fs.writeFileSync(real, "x")
    const link = path.join(dir, "link.log")
    fs.symlinkSync(real, link)
    expect(() => appendPrivate(link, "y")).toThrow(/ELOOP|EEXIST|ENOENT/)
    expect(fs.readFileSync(real, "utf8")).toBe("x")
  })
})

describe("store path guard", () => {
  it("refuses a symlinked or dangling .openscan", () => {
    const outside = tempDir()
    const root = tempDir()
    fs.symlinkSync(outside, path.join(root, ".openscan"))
    expect(() => createRunPaths(root)).toThrow(/not a real directory/)
    expect(() => runDirectory(root, "20260101T000000Z-aaaaaa")).toThrow(/not a real directory/)
    const dangling = tempDir()
    fs.symlinkSync(path.join(dangling, "missing"), path.join(dangling, ".openscan"))
    expect(() => createRunPaths(dangling)).toThrow(/not a real directory/)
  })
})

describe("assertRealDirChain", () => {
  it("walks an in-root component whose name starts with two dots", () => {
    const outside = tempDir()
    const root = tempDir()
    // `..reports` is inside root; only a real `..` segment means "outside".
    fs.symlinkSync(outside, path.join(root, "..reports"))
    expect(() => assertRealDirChain(root, path.join(root, "..reports", "x"))).toThrow(
      /not a real directory/,
    )
  })
})

describe("isValidRunId", () => {
  it("accepts a single-segment id and rejects traversal or empty input", () => {
    expect(isValidRunId("20261231T000000Z-abcdef")).toBe(true)
    expect(isValidRunId("a.b-c_d")).toBe(true)
    expect(isValidRunId("../escape")).toBe(false)
    expect(isValidRunId("a/b")).toBe(false)
    expect(isValidRunId("")).toBe(false)
    expect(isValidRunId(".hidden")).toBe(false)
  })
})
