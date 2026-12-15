/**
 * Release end-to-end check: drives the real CLI against the OWASP lab target, offline.
 *
 * Run with `pnpm test:e2e` (node src/e2e/release.e2e.ts) from the repository root. It uses only
 * `--plugin lab` so no network is required, and exits 1 with a named failure on any mismatch.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..", "..")
const cli = path.join(root, "src", "cli.ts")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-e2e-"))
const failures: string[] = []

function fail(message: string): void {
  failures.push(message)
  console.error(`e2e FAIL: ${message}`)
}

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 300_000,
  })
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

function check(condition: boolean, message: string): void {
  if (!condition) fail(message)
}

try {
  const scanBase = ["scan", "--target", "targets/owasp-lab", "--plugin", "lab"]

  const jsonFile = path.join(tmp, "report.json")
  const jsonRun = run([...scanBase, "--format", "json", "--output", jsonFile])
  check(jsonRun.status === 0, `json scan exited ${String(jsonRun.status)}: ${jsonRun.stderr.slice(-300)}`)
  const report = JSON.parse(fs.readFileSync(jsonFile, "utf8")) as {
    runId: string
    findings: { owasp?: string }[]
  }
  check(report.findings.length === 12, `expected 12 findings, got ${report.findings.length}`)
  const owaspIds = new Set(report.findings.map((finding) => finding.owasp).filter(Boolean))
  check(owaspIds.size === 11, `expected 11 distinct OWASP ids, got ${owaspIds.size}`)

  const runDir = path.join(root, ".openscan", "runs", report.runId)
  check(fs.existsSync(path.join(runDir, "run.json")), "run.json missing from the run directory")
  check(fs.existsSync(path.join(runDir, "trace.jsonl")), "trace.jsonl missing from the run directory")
  const traceRaw = fs.readFileSync(path.join(runDir, "trace.jsonl"), "utf8")
  check(traceRaw.includes('"event":"run-start"'), "trace lacks run-start")
  check(traceRaw.includes('"event":"run-end"'), "trace lacks run-end")

  const sarifFile = path.join(tmp, "report.sarif.json")
  const sarifRun = run([...scanBase, "--format", "sarif", "--output", sarifFile])
  check(sarifRun.status === 0, `sarif scan exited ${String(sarifRun.status)}`)
  const sarif = JSON.parse(fs.readFileSync(sarifFile, "utf8")) as {
    version: string
    runs: { tool: { driver: { version: string } }; results: unknown[] }[]
  }
  check(sarif.version === "2.1.0", `sarif version is ${sarif.version}`)
  check(sarif.runs[0]?.results.length === 12, `sarif results ${sarif.runs[0]?.results.length}`)
  check(
    sarif.runs[0]?.tool.driver.version === "1.0.0",
    `sarif driver version is ${sarif.runs[0]?.tool.driver.version}`,
  )

  const pdfFile = path.join(tmp, "report.pdf")
  const pdfRun = run([...scanBase, "--format", "pdf", "--output", pdfFile])
  check(pdfRun.status === 0, `pdf scan exited ${String(pdfRun.status)}`)
  const pdfText = fs.readFileSync(pdfFile).toString("latin1")
  check(pdfText.startsWith("%PDF-1.4"), "pdf lacks the %PDF-1.4 header")
  check(pdfText.includes("%%EOF"), "pdf lacks %%EOF")

  const traceRun = run(["trace", report.runId])
  check(traceRun.status === 0, `trace exited ${String(traceRun.status)}`)
  check(traceRun.stdout.includes("run-start") && traceRun.stdout.includes("run-end"), "trace view lacks events")

  const doctorJson = run(["doctor", "--json"])
  check(doctorJson.status === 0, `doctor --json exited ${String(doctorJson.status)}`)
  const rows = JSON.parse(doctorJson.stdout) as { id: string }[]
  check(rows.some((row) => row.id === "lab"), "doctor --json does not list the lab plugin")

  const doctorTable = run(["doctor"])
  check(doctorTable.status === 0, `doctor exited ${String(doctorTable.status)}`)

  const validate = run(["plugins", "validate", "templates/plugin"])
  check(validate.status === 0, `plugins validate exited ${String(validate.status)}`)
  check(validate.stdout.includes("ok"), "plugins validate did not print ok")
} catch (error) {
  fail(`exception: ${String(error)}`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`release e2e: ${failures.length} failure(s)`)
  process.exit(1)
}
console.log("release e2e: ok (12 findings, 11 OWASP ids, SARIF 1.0.0, PDF, trace, doctor, template)")
