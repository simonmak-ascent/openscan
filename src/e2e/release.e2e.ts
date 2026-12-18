/**
 * Release end-to-end check: drives the real CLI against the OWASP lab target, offline.
 *
 * Run with `pnpm test:e2e` (node src/e2e/release.e2e.ts) from the repository root. It uses only
 * `--plugin lab` so no network is required, and exits 1 with a named failure on any mismatch.
 */
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"

import type { ScanReport } from "../core/model/report.ts"
import { buildOverview } from "../core/report/overview.ts"
import { renderPdf } from "../core/report/pdf.ts"
import { readTrace } from "../core/trace.ts"
import {
  checkGolden,
  normalisePdf,
  normaliseReport,
  normaliseRunDir,
  normaliseSarif,
  normaliseTrace,
  traceMultiset,
} from "./contract.ts"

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


/** Async spawn: the fake provider in this process must stay able to answer the child. */
function runAsync(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: root, env, timeout: 300_000 })
    let stdout = ""
    let stderr = ""
    // A spawn failure emits `error` and never `close`: settle instead of hanging the release gate.
    child.on("error", (error) => {
      resolve({ status: null, stdout, stderr: `${stderr}${String(error)}` })
    })
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk
    })
    child.on("close", (status) => resolve({ status, stdout, stderr }))
  })
}

/** The finding objects inside one captured chat request (the user message's data block). */
function projectedFromBody(body: string): Record<string, unknown>[] {
  const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] }
  const user = parsed.messages.find((message) => message.role === "user")?.content ?? ""
  return JSON.parse(user.slice(user.indexOf("["), user.lastIndexOf("]") + 1)) as Record<
    string,
    unknown
  >[]
}

try {
  const scanBase = ["scan", "--target", "targets/owasp-lab", "--plugin", "lab"]

  const jsonFile = path.join(tmp, "report.json")
  const jsonRun = run([...scanBase, "--format", "json", "--output", jsonFile])
  check(jsonRun.status === 0, `json scan exited ${String(jsonRun.status)}: ${jsonRun.stderr.slice(-300)}`)
  const report = JSON.parse(fs.readFileSync(jsonFile, "utf8")) as ScanReport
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
    sarif.runs[0]?.tool.driver.version === "1.1.0",
    `sarif driver version is ${sarif.runs[0]?.tool.driver.version}`,
  )

  const pdfFile = path.join(tmp, "report.pdf")
  const pdfRun = run([...scanBase, "--format", "pdf", "--output", pdfFile])
  check(pdfRun.status === 0, `pdf scan exited ${String(pdfRun.status)}`)
  const pdfText = fs.readFileSync(pdfFile).toString("latin1")
  check(pdfText.startsWith("%PDF-1.4"), "pdf lacks the %PDF-1.4 header")
  check(pdfText.includes("%%EOF"), "pdf lacks %%EOF")

  // --- contract goldens: byte-stable after normalisation --------------------------------
  const binaryVersions = new Set(
    (report.tools ?? [])
      .filter((tool) => tool.versionSource === "binary" && tool.version !== undefined)
      .map((tool) => tool.version as string),
  )
  checkGolden("lab-report.json", normaliseReport(report, root), fail, root)
  checkGolden("lab-report.sarif.json", normaliseSarif(sarif, root), fail, root)
  const traceEvents = readTrace(path.join(runDir, "trace.jsonl"))
  checkGolden("lab-trace.json", traceMultiset(normaliseTrace(traceEvents, binaryVersions, root)), fail, root)
  const listing = normaliseRunDir(runDir, ["lab/vitest.json"])
  checkGolden("lab-run-dir.json", listing, fail, root)
  // Render in-process from a normalised report: a binary tool version embedded in the PDF
  // changes both the text and every /Length and xref offset, so it cannot be replaced afterwards.
  const pdfReport = structuredClone(report)
  for (const tool of pdfReport.tools ?? []) {
    if (tool.versionSource === "binary") tool.version = "<BINARY>"
  }
  // Durations are machine-dependent; the golden is about layout, not speed.
  for (const plugin of pdfReport.plugins) plugin.durationMs = 0
  pdfReport.findings = [...pdfReport.findings].sort((a, b) => a.id.localeCompare(b.id))
  // Fixed so the golden hash does not depend on the machine's run history.
  pdfReport.summary.changes = { baseline: false, new: 0, known: 0 }
  const pdfBytes = renderPdf({
    report: pdfReport,
    overview: buildOverview(pdfReport, pdfReport.tools ?? []),
    tools: pdfReport.tools ?? [],
    trace: traceEvents,
  })
  checkGolden("lab-report.pdf.sha256", normalisePdf(pdfBytes, root), fail, root)
  for (const entry of listing) {
    if (entry.mode === "<UMASK>") continue
    const isDir = fs.lstatSync(path.join(runDir, entry.path)).isDirectory()
    check(isDir ? entry.mode === "0700" : entry.mode === "0600", `${entry.path}: mode ${entry.mode}`)
  }
  check(
    (fs.lstatSync(path.join(runDir, "lab", "vitest.json")).mode & 0o777) === (0o666 & ~process.umask()),
    "lab/vitest.json is not the computed umask mode",
  )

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

  // --- AI review against a fake loopback provider (offline: 127.0.0.1 only) ----------------
  const aiRequests: { body: string; authorization?: string }[] = []
  const provider = http.createServer((req, res) => {
    let body = ""
    req.setEncoding("utf8")
    req.on("data", (chunk: string) => {
      body += chunk
    })
    req.on("end", () => {
      aiRequests.push({ body, ...(req.headers.authorization === undefined ? {} : { authorization: req.headers.authorization }) })
      const ids = projectedFromBody(body).map((finding) => String(finding.id))
      res.setHeader("content-type", "application/json")
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "e2e review",
                  annotations: ids.map((findingId) => ({
                    findingId,
                    verdict: "needs-review",
                    rationale: "e2e rationale",
                    confidence: 0.5,
                  })),
                  correlations: [],
                }),
              },
              finish_reason: "stop",
            },
          ],
        }),
      )
    })
  })
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve))
  const providerPort = (provider.address() as AddressInfo).port
  const providerUrl = `http://127.0.0.1:${providerPort}/v1`
  const AI_KEY = "sekret-e2e-value"
  try {
    const aiRun = await runAsync(
      ["ai", "explain", report.runId, "--base-url", providerUrl, "--model", "e2e-model", "--json", "--api-key-env", "OPENSCAN_AI_KEY"],
      { ...process.env, OPENSCAN_AI_KEY: AI_KEY },
    )
    check(aiRun.status === 0, `ai explain exited ${String(aiRun.status)}: ${aiRun.stderr.slice(-300)}`)
    check(aiRequests.length === 1, `expected 1 provider request, got ${aiRequests.length}`)
    check(aiRequests[0]?.authorization === `Bearer ${AI_KEY}`, "the provider request lacks the bearer key")
    const aiDir = path.join(runDir, "ai")
    check(fs.existsSync(path.join(aiDir, "annotations.json")), "annotations.json missing")
    check(fs.existsSync(path.join(aiDir, "summary.md")), "summary.md missing")
    const annotations = JSON.parse(fs.readFileSync(path.join(aiDir, "annotations.json"), "utf8")) as {
      advisory: boolean
      annotations: { findingId: string }[]
    }
    check(annotations.advisory === true, "the AI document is not marked advisory")
    const sentIds = new Set(annotations.annotations.map((annotation) => annotation.findingId))
    for (const finding of report.findings) {
      check(sentIds.has(finding.id), `finding ${finding.id} was not annotated`)
    }

    // A fresh run with no sidecar: a non-loopback endpoint must be refused without a request.
    const second = run([...scanBase, "--format", "json", "--output", path.join(tmp, "report2.json")])
    check(second.status === 0, `the second scan exited ${String(second.status)}`)
    const secondRunId = (JSON.parse(fs.readFileSync(path.join(tmp, "report2.json"), "utf8")) as { runId: string }).runId
    const requestsBefore = aiRequests.length
    const refused = await runAsync(
      ["ai", "explain", secondRunId, "--base-url", "https://example.invalid/v1", "--model", "m"],
    )
    check(refused.status === 1, `the non-loopback run exited ${String(refused.status)}`)
    check(aiRequests.length === requestsBefore, "the refused run reached the provider")
    check(!fs.existsSync(path.join(root, ".openscan", "runs", secondRunId, "ai")), "the refused run wrote an ai/ directory")

    // The payload is the whitelist only, and carries no key material.
    const WHITELIST = ["id", "plugin", "rule", "title", "severity", "message", "location", "owasp", "cwe", "remediation", "confidence"]
    for (const request of aiRequests) {
      check(!request.body.includes(AI_KEY), "the API key appears in the request body")
      check(!request.body.includes("stdout.log"), "raw evidence leaked into the request")
      for (const finding of projectedFromBody(request.body)) {
        for (const key of Object.keys(finding)) {
          check(WHITELIST.includes(key), `projected key ${key} is not whitelisted`)
        }
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => (error ? reject(error) : resolve())),
    )
  }
} catch (error) {
  fail(`exception: ${String(error)}`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`release e2e: ${failures.length} failure(s)`)
  process.exit(1)
}
console.log("release e2e: ok (12 findings, 11 OWASP ids, SARIF 1.1.0, PDF, trace, doctor, template, AI review)")
