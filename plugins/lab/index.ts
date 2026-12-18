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

/**
 * CWE and remediation per challenge, written against the weakness each challenge's own summary
 * documents in `targets/owasp-lab/src/challenges.ts`. The plugin cannot import the target's
 * catalogue, so `index.test.ts` keeps the id set in step with that file.
 */
export const LAB_METADATA: Record<string, { cwe: string[]; remediation: string }> = {
  A01: {
    cwe: ["CWE-639"],
    remediation: "Compare the requested account's owner with the authenticated identity before returning it.",
  },
  A02: {
    cwe: ["CWE-489", "CWE-215"],
    remediation: "Disable debug endpoints in production and never print configuration secrets.",
  },
  A03: {
    cwe: ["CWE-829", "CWE-494"],
    remediation: "Do not run install scripts from unverified packages with your privileges; verify integrity first.",
  },
  A04: {
    cwe: ["CWE-916", "CWE-759", "CWE-328"],
    remediation: "Use a salted, slow password hash (argon2, scrypt or bcrypt) and reject known-weak passwords.",
  },
  "A05-SQLi": {
    cwe: ["CWE-89"],
    remediation: "Use parameterised queries; never paste input into a SQL string.",
  },
  "A05-CMD": {
    cwe: ["CWE-78"],
    remediation: "Avoid the shell: pass an argument array to execFile/spawn and validate the host.",
  },
  A06: {
    cwe: ["CWE-840", "CWE-1284"],
    remediation: "Validate quantity as a positive integer server-side and re-derive the price from the catalogue.",
  },
  A07: {
    cwe: ["CWE-347"],
    remediation: "Reject alg 'none' and verify tokens against a fixed algorithm and key.",
  },
  A08: {
    cwe: ["CWE-1321"],
    remediation: "Reject __proto__/constructor/prototype keys when merging untrusted JSON; use a null-prototype map.",
  },
  A09: {
    cwe: ["CWE-778", "CWE-223"],
    remediation: "Write an audit entry for every security-relevant action before responding.",
  },
  A10: {
    cwe: ["CWE-636"],
    remediation: "Fail closed: treat authorisation errors as denial, never as permission.",
  },
  LLM01: {
    cwe: ["CWE-1427"],
    remediation: "Treat retrieved documents as untrusted data and require human approval before tool calls that write.",
  },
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
    const meta = LAB_METADATA[id]
    findings.push({
      rule: id,
      title: `${id}: ${title}`,
      severity: severityFromLab(passed),
      message: passed
        ? `confirmed exploit: ${title}`
        : `expected exploit did not reproduce: ${title}`,
      ...(owasp !== undefined ? { owasp } : {}),
      ...(meta !== undefined ? { cwe: [...meta.cwe], remediation: meta.remediation } : {}),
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
