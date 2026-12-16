/**
 * The `lab` demo code plugin: run the OWASP lab's exploit suite and report each confirmed exploit.
 *
 * A passed challenge test is a confirmed exploit (high); an expected exploit that did not
 * reproduce is info. The two A01 tests share a rule and file, so the runner's dedupe collapses
 * them into one finding.
 */
import fs from "node:fs"
import path from "node:path"

import { severityFromLab } from "../../src/core/findings.ts"
import { parseVitestJson, type VitestAssertion } from "../../src/core/parsers/vitest.ts"
import type { PluginModule, RawFinding, RunContext } from "../../src/core/plugin.ts"

/** `A01:`, `A05-SQLi:`, `LLM01:` … the lab's challenge-prefixed test titles. */
export const CHALLENGE_TITLE = /^((?:A\d{2})(?:-[A-Za-z]+)?|LLM\d{2}):\s*(.*)$/

/** The OWASP id a challenge belongs to: A05-SQLi and A05-CMD are both A05. */
export function challengeOwasp(id: string): string | undefined {
  return /^(A\d{2}|LLM\d{2})/.exec(id)?.[1]
}

export function mapTestResults(results: VitestAssertion[]): RawFinding[] {
  const findings: RawFinding[] = []
  for (const result of results) {
    const match = CHALLENGE_TITLE.exec(result.title)
    if (match === null) continue
    const id = match[1]!
    const title = match[2]!
    const passed = result.status === "passed"
    const owasp = challengeOwasp(id)
    findings.push({
      rule: id,
      title: `${id}: ${title}`,
      severity: severityFromLab(passed),
      message: passed
        ? `confirmed exploit: ${title}`
        : `expected exploit did not reproduce: ${title}`,
      ...(owasp !== undefined ? { owasp } : {}),
      ...(result.file !== undefined ? { file: result.file } : {}),
    })
  }
  return findings
}

/**
 * Vitest reports the test file as an absolute path; a repo-relative POSIX path keeps the
 * fingerprint stable across checkouts and platforms (the id hashes the location).
 */
export function toRelativeFile(target: string, file: string | undefined): string | undefined {
  if (file === undefined || !path.isAbsolute(file)) return file
  return toPosix(path.relative(target, file))
}

/** Platform separators to POSIX, so paths (and the fingerprints hashing them) match everywhere. */
export function toPosix(file: string): string {
  return file.split(/[\\/]/).join("/")
}

const plugin: PluginModule = {
  async run(ctx: RunContext): Promise<RawFinding[]> {
    const target = ctx.target.path
    if (target === undefined) throw new Error("the lab plugin needs a path target")
    ctx.log("running the lab exploit suite")
    fs.mkdirSync(ctx.evidenceDir, { recursive: true })
    const report = path.join(ctx.evidenceDir, "vitest.json")
    const result = await ctx.exec(
      "pnpm",
      ["exec", "vitest", "run", "--reporter=json", `--outputFile=${report}`],
      { cwd: target, timeoutMs: 240_000 },
    )
    if (!fs.existsSync(report)) {
      throw new Error(
        `the lab suite wrote no JSON report (exit ${String(result.code)}): ${result.stderr.slice(-500)}`,
      )
    }
    return mapTestResults(parseVitestJson(fs.readFileSync(report, "utf8"))).map((finding) => {
      const file = toRelativeFile(target, finding.file)
      return { ...finding, ...(file !== undefined ? { file } : {}), evidence: "lab/vitest.json" }
    })
  },
}

export default plugin
