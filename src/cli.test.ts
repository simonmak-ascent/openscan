import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { aiEvalCommand, main, parseArgs } from "./cli.ts"
import { SYNTHETIC_GOLD_SET } from "./core/ai/eval/fixture.ts"
import { expectedVerdicts } from "./core/ai/eval/gold.ts"
import { runEval } from "./core/ai/eval/harness.ts"
import { scoreVerdicts } from "./core/ai/eval/score.ts"

const scratch: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-cli-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("parseArgs", () => {
  it("splits positionals from flags and accumulates repeats", () => {
    const args = parseArgs(["scan", "--target", "x", "--plugin", "a", "--plugin=b"])
    expect(args.command).toEqual(["scan"])
    expect(args.flags.get("target")).toEqual(["x"])
    expect(args.flags.get("plugin")).toEqual(["a", "b"])
  })

  it("reads a bare flag as true", () => {
    expect(parseArgs(["--json"]).flags.get("json")).toEqual(["true"])
  })
})

describe("main", () => {
  it("prints help and succeeds with no arguments", async () => {
    await expect(main([], tempDir())).resolves.toBe(0)
  })

  it("lists plugins as a JSON array", async () => {
    await expect(main(["plugins", "list", "--json"], tempDir())).resolves.toBe(0)
  })

  it("validates the default config", async () => {
    await expect(main(["config", "validate"], tempDir())).resolves.toBe(0)
  })

  it("fails a scan whose target does not exist", async () => {
    await expect(main(["scan", "--target", "/nonexistent", "--plugin", "lab"], tempDir())).resolves.toBe(1)
  })

  it("fails an unknown command", async () => {
    await expect(main(["frobnicate"], tempDir())).resolves.toBe(1)
  })
})

const SARIF_ONE_HIGH = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "demo", rules: [{ id: "r1", shortDescription: { text: "R1" } }] } },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "demo finding" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})

function workspace(): { root: string; targetDir: string } {
  const root = tempDir()
  const targetDir = path.join(root, "targets", "demo")
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
  const pluginDir = path.join(root, "plugins", "demo")
  fs.mkdirSync(pluginDir, { recursive: true })
  fs.writeFileSync(
    path.join(pluginDir, "plugin.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "demo",
      name: "Demo",
      version: "0.1.0",
      description: "CLI fixture",
      kind: "command",
      capabilities: ["sast"],
      targets: ["path"],
      command: {
        argv: ["node", "-e", `process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`, "{target}"],
        parser: "sarif",
      },
    }),
  )
  return { root, targetDir }
}

async function captureStdout(run: () => Promise<number>): Promise<{ code: number; out: string }> {
  const chunks: string[] = []
  const spy = vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    chunks.push(String(chunk))
    return true
  }) as typeof process.stdout.write)
  try {
    const code = await run()
    return { code, out: chunks.join("") }
  } finally {
    spy.mockRestore()
  }
}

describe("scan CLI contracts", () => {
  it("writes JSON and exits 2 on --fail-on high, 0 on critical, 1 on a bogus threshold", async () => {
    const { root, targetDir } = workspace()
    const out = path.join(root, "out.json")
    const scan = (failOn: string): Promise<number> =>
      main(
        ["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--output", out, "--fail-on", failOn],
        root,
      )
    await expect(scan("high")).resolves.toBe(2)
    await expect(scan("critical")).resolves.toBe(0)
    await expect(scan("toString")).resolves.toBe(1)
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toMatchObject({
      findings: [{ severity: "high" }],
    })
  })

  it("writes a PDF for --format pdf", async () => {
    const { root, targetDir } = workspace()
    const pdf = path.join(root, "out.pdf")
    await expect(
      main(["scan", "--target", targetDir, "--plugin", "demo", "--format", "pdf", "--output", pdf], root),
    ).resolves.toBe(0)
    expect(fs.readFileSync(pdf, "latin1").startsWith("%PDF-1.4")).toBe(true)
  })

  it("prints a plain-language explanation and keeps the report file", async () => {
    const { root, targetDir } = workspace()
    const out = path.join(root, "explain.json")
    const { code, out: text } = await captureStdout(() =>
      main(["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--explain", "--output", out], root),
    )
    expect(code).toBe(0)
    expect(text).toContain("What this means")
    expect(text).toContain("Next step")
    expect(fs.existsSync(out)).toBe(true)
  })

  it("rejects a plugin that does not support the target kind", async () => {
    const { root } = workspace()
    await expect(
      main(["scan", "--target", "http://127.0.0.1:3000", "--plugin", "demo"], root),
    ).resolves.toBe(1)
  })

  it("exits 1 when a plugin errors, times out or fails to parse", async () => {
    const { root, targetDir } = workspace()
    for (const [id, script, extra] of [
      ["fatal", "process.exit(3)", { exitCodes: { fatal: [3] } }],
      ["slow", "setInterval(() => {}, 1000)", { timeoutMs: 120 }],
      ["badout", "process.stdout.write('not-json')", {}],
    ] as [string, string, Record<string, unknown>][]) {
      const pluginDir = path.join(root, "plugins", id)
      fs.mkdirSync(pluginDir, { recursive: true })
      fs.writeFileSync(
        path.join(pluginDir, "plugin.json"),
        JSON.stringify({
          schemaVersion: 1,
          id,
          name: id,
          version: "0.1.0",
          description: "fixture",
          kind: "command",
          capabilities: ["sast"],
          targets: ["path"],
          command: { argv: ["node", "-e", script], parser: "sarif", ...extra },
        }),
      )
      await expect(
        main(["scan", "--target", targetDir, "--plugin", id, "--format", "json", "--output", path.join(root, `${id}.json`)], root),
      ).resolves.toBe(1)
    }
  })

  it("keeps stdout to the explanation when --explain has no --output", async () => {
    const { root, targetDir } = workspace()
    const { code, out } = await captureStdout(() =>
      main(["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--explain"], root),
    )
    expect(code).toBe(0)
    expect(out).toContain("What this means")
    expect(out).not.toContain('"findings"')
  })

  it("traces a skipped DAST plugin when --allow-active is absent", async () => {
    const { root, targetDir } = workspace()
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { enable: ["demo", "dast-demo"] } }),
    )
    const dastDir = path.join(root, "plugins", "dast-demo")
    fs.mkdirSync(dastDir, { recursive: true })
    fs.writeFileSync(
      path.join(dastDir, "plugin.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "dast-demo",
        name: "DAST demo",
        version: "0.1.0",
        description: "fixture",
        kind: "command",
        capabilities: ["dast"],
        targets: ["path"],
        command: { argv: ["node", "-e", "0"], parser: "sarif" },
      }),
    )
    await expect(
      main(["scan", "--target", targetDir, "--format", "json", "--output", path.join(root, "skip.json")], root),
    ).resolves.toBe(0)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const trace = fs.readFileSync(path.join(root, ".openscan", "runs", runId, "trace.jsonl"), "utf8")
    expect(trace).toContain('"state":"skipped"')
    expect(trace).toContain("dast-demo")
    const report = JSON.parse(fs.readFileSync(path.join(root, "skip.json"), "utf8")) as {
      tools: { id: string }[]
    }
    expect(report.tools.map((tool) => tool.id)).not.toContain("dast-demo")
  })

  it("prints a doctor report as JSON and as a table, and exits 0", async () => {
    const { root } = workspace()
    // Hide the machine's binaries so the report covers the no-probe path quickly.
    const savedPath = process.env.PATH
    process.env.PATH = tempDir()
    try {
      const json = await captureStdout(() => main(["doctor", "--json"], root))
      expect(json.code).toBe(0)
      const rows = JSON.parse(json.out) as { id: string; state: string }[]
      expect(Array.isArray(rows)).toBe(true)
      expect(rows.some((row) => row.id === "demo")).toBe(true)
      expect(rows[0]).toHaveProperty("state")

      const logs: string[] = []
      const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "))
      })
      try {
        await expect(main(["doctor"], root)).resolves.toBe(0)
      } finally {
        spy.mockRestore()
      }
      expect(logs.join("\n")).toContain("plugin")
      expect(logs.join("\n")).toContain("state")
    } finally {
      process.env.PATH = savedPath
    }
  })

  it("selects the OWASP L1/L2 presets, honours disable/override and rejects --preset with --plugin", async () => {
    const root = tempDir()
    const targetDir = path.join(root, "targets", "demo")
    fs.mkdirSync(targetDir, { recursive: true })
    fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
    const addPlugin = (dirRel: string, id: string, name = `Tool ${id}`) => {
      const dir = path.join(root, dirRel, id)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(
        path.join(dir, "plugin.json"),
        JSON.stringify({
          schemaVersion: 1,
          id,
          name,
          version: "0.1.0",
          description: "preset fixture",
          kind: "command",
          capabilities: ["sast"],
          targets: ["path"],
          command: { argv: ["node", "-e", `process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`, "{target}"], parser: "sarif" },
        }),
      )
      return dir
    }
    const presetIds = [
      "semgrep",
      "gitleaks",
      "trivy",
      "osv-scanner",
      "pnpm-audit",
      "bandit",
      "njsscan",
      "gosec",
      "trufflehog",
      "grype",
      "checkov",
      "hadolint",
    ]
    for (const id of presetIds) addPlugin("plugins", id)
    addPlugin("custom", "semgrep", "Override Semgrep")
    const override: Record<string, string> = { semgrep: "./custom/semgrep" }
    for (const id of presetIds) if (id !== "semgrep") override[id] = `./plugins/${id}`
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({
        pluginDirs: ["./plugins", "./custom"],
        plugins: { enable: [], disable: ["gitleaks"], override },
      }),
    )
    const out = path.join(root, "out.json")
    await expect(
      main(["scan", "--target", targetDir, "--preset", "owasp-l1", "--format", "json", "--output", out], root),
    ).resolves.toBe(0)
    const l1 = JSON.parse(fs.readFileSync(out, "utf8")) as { tools: { id: string; name: string }[] }
    const l1Ids = l1.tools.map((tool) => tool.id)
    expect(l1Ids).toContain("semgrep")
    expect(l1Ids).toContain("bandit")
    expect(l1Ids).not.toContain("gitleaks")
    expect(l1Ids).not.toContain("gosec")
    expect(l1.tools.find((tool) => tool.id === "semgrep")?.name).toBe("Override Semgrep")
    await expect(
      main(["scan", "--target", targetDir, "--preset", "owasp-l2", "--format", "json", "--output", out], root),
    ).resolves.toBe(0)
    const l2 = JSON.parse(fs.readFileSync(out, "utf8")) as { tools: { id: string }[] }
    const l2Ids = l2.tools.map((tool) => tool.id)
    for (const id of ["gosec", "trufflehog", "grype", "checkov", "hadolint"]) expect(l2Ids).toContain(id)
    expect(l2Ids).not.toContain("gitleaks")
    await expect(
      main(["scan", "--target", targetDir, "--preset", "owasp-l1", "--plugin", "semgrep"], root),
    ).resolves.toBe(1)
    const helpLines: string[] = []
    const helpSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      helpLines.push(args.map(String).join(" "))
    })
    try {
      await expect(main([], root)).resolves.toBe(0)
    } finally {
      helpSpy.mockRestore()
    }
    expect(helpLines.join("\n")).toContain("--preset owasp-l1")
  })

  it("scope: records the note and owner in the run metadata", async () => {
    const { root, targetDir } = workspace()
    await expect(
      main(
        ["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "s.json"), "--scope-note", "owned by ops", "--scope-owner", "ops"],
        root,
      ),
    ).resolves.toBe(0)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const meta = JSON.parse(
      fs.readFileSync(path.join(root, ".openscan", "runs", runId, "run.json"), "utf8"),
    ) as { scope?: { note: string; owner?: string } }
    expect(meta.scope).toMatchObject({ note: "owned by ops", owner: "ops" })
  })

  it("scope: --scope-owner without --scope-note is a usage error", async () => {
    const { root, targetDir } = workspace()
    await expect(
      main(["scan", "--target", targetDir, "--plugin", "demo", "--scope-owner", "ops"], root),
    ).resolves.toBe(1)
  })

  it("scope: a non-DAST run records no scope checkpoint", async () => {
    const { root, targetDir } = workspace()
    await expect(
      main(["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "n.json")], root),
    ).resolves.toBe(0)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const trace = fs.readFileSync(path.join(root, ".openscan", "runs", runId, "trace.jsonl"), "utf8")
    expect(trace).not.toContain("scope-unconfirmed")
  })

  it("plugin args: a known id is recorded and an unknown id exits 1", async () => {
    const { root, targetDir } = workspace()
    const out = path.join(root, "args.json")
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { enable: ["demo"], args: { demo: ["--extra", "value"] } } }),
    )
    await expect(
      main(["scan", "--target", targetDir, "--format", "json", "--output", out], root),
    ).resolves.toBe(0)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const meta = JSON.parse(
      fs.readFileSync(path.join(root, ".openscan", "runs", runId, "run.json"), "utf8"),
    ) as { plugins: { id: string; args?: string[] }[] }
    expect(meta.plugins.find((plugin) => plugin.id === "demo")?.args).toEqual(["--extra", "value"])
    fs.writeFileSync(
      path.join(root, "openscan.config.json"),
      JSON.stringify({ plugins: { enable: ["demo"], args: { "no-such-plugin": ["x"] } } }),
    )
    await expect(
      main(["scan", "--target", targetDir, "--format", "json", "--output", out], root),
    ).resolves.toBe(1)
  })

  it("data age: doctor --json reports a numeric day count, then null for an empty dir", async () => {
    const { root } = workspace()
    const dataDir = tempDir()
    const file = path.join(dataDir, "db", "metadata.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000)
    fs.utimesSync(file, twoDaysAgo, twoDaysAgo)
    const saved = {
      TRIVY_CACHE_DIR: process.env.TRIVY_CACHE_DIR,
      GRYPE_DB_CACHE_DIR: process.env.GRYPE_DB_CACHE_DIR,
      NUCLEI_TEMPLATES_DIR: process.env.NUCLEI_TEMPLATES_DIR,
      PATH: process.env.PATH,
    }
    // No binaries on PATH: doctor must not spend its time probing installed tools here.
    process.env.PATH = tempDir()
    process.env.TRIVY_CACHE_DIR = dataDir
    process.env.GRYPE_DB_CACHE_DIR = dataDir
    process.env.NUCLEI_TEMPLATES_DIR = dataDir
    try {
      const json = await captureStdout(() => main(["doctor", "--json"], root))
      const rows = JSON.parse(json.out) as { id: string; dataAge?: { days: number } | null }[]
      expect(rows.find((row) => row.id === "trivy")?.dataAge?.days).toBe(2)
      process.env.TRIVY_CACHE_DIR = tempDir()
      const empty = await captureStdout(() => main(["doctor", "--json"], root))
      const emptyRows = JSON.parse(empty.out) as { id: string; dataAge?: { days: number } | null }[]
      expect(emptyRows.find((row) => row.id === "trivy")?.dataAge).toBeNull()
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })

  it("report: scans each line of a targets file and writes an index", async () => {
    const root = tempDir()
    const pluginDir = path.join(root, "plugins", "url-demo")
    fs.mkdirSync(pluginDir, { recursive: true })
    fs.writeFileSync(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "url-demo",
        name: "URL demo",
        version: "0.1.0",
        description: "fixture",
        kind: "command",
        capabilities: ["dast"],
        targets: ["url"],
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`],
          parser: "sarif",
        },
      }),
    )
    fs.writeFileSync(path.join(root, "targets.txt"), "# list\nhttp://127.0.0.1:1/\nhttp://127.0.0.1:2/\n")
    const out = path.join(root, "reports")
    await expect(
      main(
        ["report", "--targets", "targets.txt", "--output-dir", out, "--allow-active", "--plugin", "url-demo"],
        root,
      ),
    ).resolves.toBe(0)
    const index = JSON.parse(fs.readFileSync(path.join(out, "index.json"), "utf8")) as {
      targets: number
      failed: number
      rows: { id: string }[]
    }
    expect(index.targets).toBe(2)
    expect(index.failed).toBe(0)
    expect(index.rows.map((row) => row.id)).toEqual(["url-127.0.0.1-1", "url-127.0.0.1-2"])
    expect(fs.existsSync(path.join(out, "index.md"))).toBe(true)
    expect(fs.existsSync(path.join(out, "url-127.0.0.1-1.json"))).toBe(true)
  })

  it("report: an invalid line fails fast without --keep-going", async () => {
    const root = tempDir()
    fs.writeFileSync(path.join(root, "t.txt"), "not a target\n")
    await expect(main(["report", "--targets", "t.txt"], root)).resolves.toBe(1)
    await expect(main(["report"], root)).resolves.toBe(1)
  })

  it("prints trace columns for a run and exits 1 for an unknown run", async () => {
    const { root, targetDir } = workspace()
    await main(["scan", "--target", targetDir, "--plugin", "demo", "--format", "json", "--output", path.join(root, "x.json")], root)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const logs: string[] = []
    const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "))
    })
    try {
      await expect(main(["trace", runId], root)).resolves.toBe(0)
    } finally {
      spy.mockRestore()
    }
    expect(logs.join("\n")).toContain("seq | at | event | plugin | summary")
    expect(logs.join("\n")).toContain("run-start")
    await expect(main(["trace", "no-such-run"], root)).resolves.toBe(1)
  })
})


describe("compare CLI", () => {
  function writeRun(root: string, runId: string, ids: string[]): void {
    const dir = path.join(root, ".openscan", "runs", runId)
    fs.mkdirSync(dir, { recursive: true })
    const findings = ids.map((id, index) => ({
      id: id.repeat(64),
      plugin: "demo",
      rule: `rule-${index}`,
      title: `Finding ${index}`,
      severity: index === 0 ? "high" : "low",
      message: `message ${index}`,
      location: { file: "app.ts", line: index + 1 },
      cwe: [],
      evidence: [],
      corroboration: 1,
    }))
    fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(findings))
  }

  it("prints new, fixed and unchanged counts in human and JSON form", async () => {
    const root = tempDir()
    writeRun(root, "run-a", ["a", "b"])
    writeRun(root, "run-b", ["b", "c"])
    const lines: string[] = []
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "))
    })
    try {
      await expect(main(["compare", "run-a", "run-b"], root)).resolves.toBe(0)
    } finally {
      logSpy.mockRestore()
    }
    const text = lines.join("\n")
    expect(text).toContain("1 new, 1 fixed, 1 unchanged")
    expect(text).toContain("+ [low] Finding 1")
    expect(text).toContain("- [high] Finding 0")

    const { code, out } = await captureStdout(() => main(["compare", "run-a", "run-b", "--json"], root))
    expect(code).toBe(0)
    const parsed = JSON.parse(out) as { runA: string; runB: string; new: unknown[]; fixed: unknown[]; unchanged: unknown[] }
    expect(parsed.runA).toBe("run-a")
    expect(parsed.new).toHaveLength(1)
    expect(parsed.fixed).toHaveLength(1)
    expect(parsed.unchanged).toHaveLength(1)
  })

  it("exits 1 for missing arguments, an unknown run and an unsafe run id", async () => {
    const root = tempDir()
    await expect(main(["compare"], root)).resolves.toBe(1)
    await expect(main(["compare", "run-a"], root)).resolves.toBe(1)
    await expect(main(["compare", "run-a", "no-such-run"], root)).resolves.toBe(1)
    // Reachable only if "../escape" were joined into the runs path without validation.
    const escapeDir = path.join(root, ".openscan", "escape")
    fs.mkdirSync(escapeDir, { recursive: true })
    fs.writeFileSync(path.join(escapeDir, "findings.json"), "[]")
    writeRun(root, "run-b", ["b"])
    await expect(main(["compare", "../escape", "run-b"], root)).resolves.toBe(1)
    const badDir = path.join(root, ".openscan", "runs", "bad-json")
    fs.mkdirSync(badDir, { recursive: true })
    const errors: string[] = []
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(" "))
    })
    try {
      fs.writeFileSync(path.join(badDir, "findings.json"), "{not json")
      await expect(main(["compare", "bad-json", "run-b"], root)).resolves.toBe(1)
      expect(errors.join("\n")).toContain("compare: run bad-json: findings.json is not valid JSON")
      errors.length = 0
      fs.writeFileSync(path.join(badDir, "findings.json"), "{}")
      await expect(main(["compare", "run-b", "bad-json"], root)).resolves.toBe(1)
      expect(errors.join("\n")).toContain("compare: run bad-json: findings.json is not an array")
    } finally {
      spy.mockRestore()
    }
  })
})

function seedAiRun(root: string): string {
  const runId = "20261215T000000Z-abcdef"
  const runDir = path.join(root, ".openscan", "runs", runId)
  fs.mkdirSync(runDir, { recursive: true })
  fs.writeFileSync(
    path.join(runDir, "findings.json"),
    JSON.stringify([
      {
        id: "f1",
        plugin: "semgrep",
        rule: "r",
        title: "t",
        severity: "high",
        message: "m",
        location: { file: "a.ts", line: 1 },
        cwe: [],
        evidence: [],
        corroboration: 1,
      },
    ]),
  )
  return runId
}

async function captureIo(
  run: () => Promise<number>,
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out.push(String(chunk))
    return true
  }) as typeof process.stdout.write)
  const errSpy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    err.push(args.map(String).join(" "))
  })
  try {
    const code = await run()
    return { code, out: out.join(""), err: err.join("\n") }
  } finally {
    outSpy.mockRestore()
    errSpy.mockRestore()
  }
}

describe("ai explain", () => {
  it("requires a run id", async () => {
    const { code, err } = await captureIo(() => main(["ai", "explain"], tempDir()))
    expect(code).toBe(1)
    expect(err).toMatch(/run id is required/)
  })

  it("rejects an unknown run", async () => {
    const { code, err } = await captureIo(() =>
      main(["ai", "explain", "nope", "--base-url", "http://127.0.0.1:9/v1", "--model", "m"], tempDir()),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/no such run nope/)
  })

  it("requires an endpoint and a model", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    const noEndpoint = await captureIo(() => main(["ai", "explain", runId], root))
    expect(noEndpoint.code).toBe(1)
    expect(noEndpoint.err).toMatch(/no endpoint configured/)
    const noModel = await captureIo(() =>
      main(["ai", "explain", runId, "--base-url", "http://127.0.0.1:9/v1"], root),
    )
    expect(noModel.code).toBe(1)
    expect(noModel.err).toMatch(/no model configured/)
    const emptyModel = await captureIo(() =>
      main(["ai", "explain", runId, "--base-url", "http://127.0.0.1:9/v1", "--model", ""], root),
    )
    expect(emptyModel.code).toBe(1)
    expect(emptyModel.err).toMatch(/no model configured/)
    const blankModel = await captureIo(() =>
      main(["ai", "explain", runId, "--base-url", "http://127.0.0.1:9/v1", "--model", "   "], root),
    )
    expect(blankModel.code).toBe(1)
    expect(blankModel.err).toMatch(/no model configured/)
  })

  it("rejects a base URL carrying credentials", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    const { code, err } = await captureIo(() =>
      main(
        ["ai", "explain", runId, "--base-url", "http://user:token@127.0.0.1:9/v1", "--model", "m"],
        root,
      ),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/base-url/)
  })

  it("treats an empty API key variable as unset", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    process.env.OPENSCAN_EMPTY_KEY = ""
    try {
      const { code, err } = await captureIo(() =>
        main(
          ["ai", "explain", runId, "--base-url", "http://127.0.0.1:9/v1", "--model", "m", "--api-key-env", "OPENSCAN_EMPTY_KEY"],
          root,
        ),
      )
      expect(code).toBe(1)
      expect(err).toMatch(/OPENSCAN_EMPTY_KEY is not set/)
    } finally {
      delete process.env.OPENSCAN_EMPTY_KEY
    }
  })

  it("refuses a non-loopback endpoint without consent", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    const { code, err } = await captureIo(() =>
      main(
        ["ai", "explain", runId, "--base-url", "https://api.example.com/v1", "--model", "m"],
        root,
      ),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/allow-egress/)
  })

  it("rejects an out-of-range --max-findings", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    for (const value of ["201", "0", "-1", "1.5", "abc"]) {
      const { code, err } = await captureIo(() =>
        main(
          [
            "ai",
            "explain",
            runId,
            "--base-url",
            "http://127.0.0.1:9/v1",
            "--model",
            "m",
            "--max-findings",
            value,
          ],
          root,
        ),
      )
      expect(code, value).toBe(1)
      expect(err, value).toMatch(/--max-findings/)
    }
  })

  it("writes and prints the annotations with --json against a loopback provider", async () => {
    const root = tempDir()
    const runId = seedAiRun(root)
    const server = http.createServer((req, res) => {
      req.resume()
      res.setHeader("content-type", "application/json")
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "ok",
                  annotations: [
                    { findingId: "f1", verdict: "needs-review", rationale: "r", confidence: 0.5 },
                  ],
                  correlations: [],
                }),
              },
              finish_reason: "stop",
            },
          ],
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const port = (server.address() as AddressInfo).port
    try {
      const { code, out } = await captureIo(() =>
        main(
          [
            "ai",
            "explain",
            runId,
            "--base-url",
            `http://127.0.0.1:${port}/v1`,
            "--model",
            "m",
            "--json",
          ],
          root,
        ),
      )
      expect(code).toBe(0)
      const doc = JSON.parse(out) as { advisory: boolean; annotations: { findingId: string }[] }
      expect(doc.advisory).toBe(true)
      expect(doc.annotations[0]?.findingId).toBe("f1")
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  })
})

async function evalServer(
  verdictFor: (id: string) => string,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    let body = ""
    req.setEncoding("utf8")
    req.on("data", (chunk: string) => {
      body += chunk
    })
    req.on("end", () => {
      const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] }
      const user = parsed.messages.find((message) => message.role === "user")?.content ?? ""
      const ids = (JSON.parse(user.slice(user.indexOf("["), user.lastIndexOf("]") + 1)) as {
        id: string
      }[]).map((finding) => finding.id)
      const annotations = ids.map((id) => ({
        findingId: id,
        verdict: verdictFor(id),
        rationale: "x",
        confidence: 0.5,
      }))
      res.setHeader("content-type", "application/json")
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ summary: "s", annotations, correlations: [] }),
              },
              finish_reason: "stop",
            },
          ],
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}/v1`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  }
}

describe("ai eval", () => {
  it("runs the offline self-test and prints PASS", async () => {
    const { code, out } = await captureIo(() => main(["ai", "eval", "--self-test"], tempDir()))
    expect(code).toBe(0)
    expect(out).toContain("self-test: PASS")
    expect(out).toContain("accuracy:")
  })

  it("prints FAIL and exits 1 when a self-test check fails", async () => {
    const metrics = scoreVerdicts(
      new Map([["x", "likely-true-positive" as const]]),
      new Map(),
    )
    const failed = { metrics, negative: metrics, checks: { accuracy: false }, passed: false }
    const { code, out } = await captureIo(() =>
      aiEvalCommand(parseArgs(["ai", "eval", "--self-test"]), tempDir(), {
        runSelfTest: async () => failed,
        runEval,
      }),
    )
    expect(code).toBe(1)
    expect(out).toContain("self-test: FAIL")
  })

  it("rejects --self-test combined with endpoint flags", async () => {
    const { code, err } = await captureIo(() =>
      main(["ai", "eval", "--self-test", "--base-url", "http://127.0.0.1:9/v1"], tempDir()),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/takes no endpoint flags/)
  })

  it("requires an endpoint, a model and a key env", async () => {
    const root = tempDir()
    const noEndpoint = await captureIo(() => main(["ai", "eval"], root))
    expect(noEndpoint.code).toBe(1)
    expect(noEndpoint.err).toMatch(/no endpoint configured/)
    const noModel = await captureIo(() =>
      main(["ai", "eval", "--base-url", "http://127.0.0.1:9/v1"], root),
    )
    expect(noModel.code).toBe(1)
    expect(noModel.err).toMatch(/no model configured/)
    process.env.OPENSCAN_EVAL_KEY = ""
    try {
      const noKey = await captureIo(() =>
        main(
          ["ai", "eval", "--base-url", "http://127.0.0.1:9/v1", "--model", "m", "--api-key-env", "OPENSCAN_EVAL_KEY"],
          root,
        ),
      )
      expect(noKey.code).toBe(1)
      expect(noKey.err).toMatch(/OPENSCAN_EVAL_KEY is not set/)
    } finally {
      delete process.env.OPENSCAN_EVAL_KEY
    }
  })

  it("keeps the egress refusal's error prefix", async () => {
    const { code, err } = await captureIo(() =>
      main(
        ["ai", "eval", "--base-url", "https://api.example.com/v1", "--model", "m"],
        tempDir(),
      ),
    )
    expect(code).toBe(1)
    expect(err).toMatch(/^error: refusing/)
  })

  it("scores gold replies above the thresholds", async () => {
    const labels = expectedVerdicts(SYNTHETIC_GOLD_SET)
    const server = await evalServer((id) => labels.get(id) ?? "needs-review")
    try {
      const { code, out } = await captureIo(() =>
        main(["ai", "eval", "--base-url", server.url, "--model", "m"], tempDir()),
      )
      expect(code).toBe(0)
      expect(out).toContain("accuracy: 1.000")
    } finally {
      await server.close()
    }
  })

  it("exits 1 when the reply scores below a threshold", async () => {
    const server = await evalServer(() => "needs-review")
    try {
      const { code } = await captureIo(() =>
        main(["ai", "eval", "--base-url", server.url, "--model", "m"], tempDir()),
      )
      expect(code).toBe(1)
    } finally {
      await server.close()
    }
  })
})

describe("authorization scope", () => {
  function urlWorkspace(): { root: string } {
    const root = tempDir()
    const pluginDir = path.join(root, "plugins", "url-demo")
    fs.mkdirSync(pluginDir, { recursive: true })
    fs.writeFileSync(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "url-demo",
        name: "URL demo",
        version: "0.1.0",
        description: "fixture",
        kind: "command",
        capabilities: ["dast"],
        targets: ["url"],
        command: {
          argv: ["node", "-e", `process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`],
          parser: "sarif",
        },
      }),
    )
    return { root }
  }
  function recordFile(root: string, over: Record<string, unknown> = {}): string {
    const file = path.join(root, "auth.json")
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        owner: "o",
        engagement: "e",
        hosts: [{ host: "127.0.0.1" }],
        expiresAt: "2030-01-01T00:00:00Z",
        ...over,
      }),
    )
    return file
  }
  const remote = "https://192.0.2.10/"

  it("runs an in-scope loopback URL and records the summary", async () => {
    const { root } = urlWorkspace()
    const { code } = await captureIo(() =>
      main(
        ["scan", "--target", "http://127.0.0.1:1/", "--plugin", "url-demo", "--allow-active", "--authorization", recordFile(root), "--format", "json", "--output", path.join(root, "s.json")],
        root,
      ),
    )
    expect(code).toBe(0)
    const runId = fs.readdirSync(path.join(root, ".openscan", "runs")).sort().pop()!
    const meta = JSON.parse(fs.readFileSync(path.join(root, ".openscan", "runs", runId, "run.json"), "utf8")) as {
      scope?: { authorization?: { outcome: string } }
    }
    expect(meta.scope?.authorization?.outcome).toBe("allowed")
  })

  it("does not replace --allow-remote or --allow-active", async () => {
    const { root } = urlWorkspace()
    const inScope = recordFile(root, { hosts: [{ host: "192.0.2.10" }] })
    const noRemote = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-active", "--authorization", inScope], root),
    )
    expect(noRemote.code).toBe(1)
    expect(noRemote.err).toMatch(/allow-remote/)
    const noActive = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-remote", "--authorization", inScope], root),
    )
    expect(noActive.code).toBe(1)
    const both = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-active", "--allow-remote", "--authorization", inScope, "--format", "json", "--output", path.join(root, "r.json")], root),
    )
    expect(both.code).toBe(0)
  })

  it("refuses an out-of-scope or expired record even with both flags", async () => {
    const { root } = urlWorkspace()
    const listenersBefore = process.listenerCount("SIGINT")
    const refusedEarly = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-active", "--allow-remote", "--authorization", recordFile(root, { hosts: [{ host: "example.com" }] })], root),
    )
    expect(refusedEarly.code).toBe(1)
    expect(process.listenerCount("SIGINT")).toBe(listenersBefore)
    const outOfScope = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-active", "--allow-remote", "--authorization", recordFile(root, { hosts: [{ host: "example.com" }] })], root),
    )
    expect(outOfScope.code).toBe(1)
    expect(outOfScope.err).toMatch(/authorization/)
    const expired = await captureIo(() =>
      main(["scan", "--target", remote, "--plugin", "url-demo", "--allow-active", "--allow-remote", "--authorization", recordFile(root, { expiresAt: "2020-01-01T00:00:00Z" })], root),
    )
    expect(expired.code).toBe(1)
  })

  it("rejects a malformed file, a path target and a bare flag", async () => {
    const { root } = urlWorkspace()
    const bad = path.join(root, "bad.json")
    fs.writeFileSync(bad, "not json")
    const malformed = await captureIo(() =>
      main(["scan", "--target", "http://127.0.0.1:1/", "--plugin", "url-demo", "--allow-active", "--authorization", bad], root),
    )
    expect(malformed.code).toBe(1)
    expect(malformed.err).toMatch(/error:/)
    const { root: pathRoot, targetDir } = workspace()
    const pathTarget = await captureIo(() =>
      main(["scan", "--target", targetDir, "--plugin", "demo", "--authorization", recordFile(root)], pathRoot),
    )
    expect(pathTarget.code).toBe(1)
    expect(pathTarget.err).toMatch(/path target/)
    const bare = await captureIo(() =>
      main(["scan", "--target", "http://127.0.0.1:1/", "--plugin", "url-demo", "--allow-active", "--authorization"], root),
    )
    expect(bare.code).toBe(1)
    expect(bare.err).toMatch(/needs a file/)
  })

  it("report passes the record through and fails a refused row", async () => {
    const { root } = urlWorkspace()
    fs.writeFileSync(path.join(root, "targets.txt"), `${remote}\n`)
    const { code } = await captureIo(() =>
      main(
        ["report", "--targets", path.join(root, "targets.txt"), "--plugin", "url-demo", "--allow-active", "--allow-remote", "--authorization", recordFile(root, { hosts: [{ host: "example.com" }] }), "--output-dir", path.join(root, "reports")],
        root,
      ),
    )
    expect(code).toBe(1)
  })
})
