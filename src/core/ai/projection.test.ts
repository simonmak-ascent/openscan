import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import type { Finding } from "../findings.ts"
import { AI_LIMITS } from "./schema.ts"
import { projectFinding, redactSecrets, selectFindings } from "./projection.ts"

const GITHUB_TOKEN = `ghp_${"A1b2C3d4E5f6G7h8I9j0".repeat(2)}`
const AWS_KEY = "AKIAIOSFODNN7EXAMPLE"
const PRIVATE_KEY = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----"
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"

const FINDING: Finding = {
  id: "f".repeat(64),
  plugin: "semgrep",
  rule: "js.express.hardcoded-secret",
  title: "Hardcoded secret",
  severity: "high",
  message: `token ${GITHUB_TOKEN} and ${AWS_KEY} and jwt ${JWT} password=hunter2 ${PRIVATE_KEY}`
    + " DB_PASSWORD=hunter2 AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"
    + " postgres://user:hunter2@db/app Authorization: Basic dXNlcjpwYXNz"
    + ' "password": "quoted-secret", DB_PASSWORD="correct horse battery", redis://:empty-user-pass@cache'
    + ' "token": 987654321 "db password": "hunter2" "passwords": ["hunter2"]'
    + ' "password": "hun\\"ter2" "Authorization": "Basic dXNlcjpwYXNz" postgres://user:p@ss@db/app'
    + ' "passwords": [\n  "hunter2"\n] "secrets": {\n  "db": "hunter2"\n}'
    + '\n password: |\n  hunter2\n passwords:\n  - hunter2'
    + ' \\"Authorization\\": \\"Basic dXNlcjpwYXNz\\" "user\'s password": "hunter2"', 
  location: { file: "src/server.ts", line: 12, column: 3 },
  owasp: "A02:2025",
  cwe: ["CWE-798"],
  evidence: ["semgrep/stdout.log"],
  remediation: "Move the value into the environment.",
  confidence: 0.8,
  fixable: true,
  corroboration: 2,
  newSinceBaseline: true,
  asvs: ["v6.2.1"],
}

describe("redactSecrets", () => {
  it("removes known secret shapes and leaves ordinary text", () => {
    const out = redactSecrets(FINDING.message)
    for (const secret of [GITHUB_TOKEN, AWS_KEY, JWT, "hunter2", "MIIEowIBAAKCAQEA", "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY", "dXNlcjpwYXNz", "quoted-secret", "correct horse battery", "empty-user-pass", "987654321", "ter2", "dXNlcjpwYXNz", "p@ss"]) {
      expect(out).not.toContain(secret)
    }
    expect(out).toContain("[REDACTED]")
    expect(redactSecrets("no secret here")).toBe("no secret here")
  })


  it("redacts structured, escaped and multi-line secret shapes", () => {
    const cases: [string, string][] = [
      ['\\"password\\": \\"hunter2\\"', "hunter2"],
      ['{\\"DB_PASSWORD\\":\\"hunter2\\"}', "hunter2"],
      ['"passwords": [["safe"], "hunter2"]', "hunter2"],
      ['"passwords": ["a]b", "hunter2"]', "hunter2"],
      ['"passwords": ["safe", "hunter2", "' + "a".repeat(2100) + '"]', "hunter2"],
      ["password: |\r\n  hunter2\r\n", "hunter2"],
      ["passwords:\n- hunter2\n", "hunter2"],
      ["password: |\n  first\n\n  hunter2\n", "hunter2"],
      ["password:\nhunter2\n", "hunter2"],
      ['"passwords": [\n"hunter2"\n]', "hunter2"],
      ["Authorization: Basic\ndXNlcjpwYXNz\n", "dXNlcjpwYXNz"],
      ['{"password":\n"hunter2"}', "hunter2"],
      ["password:\n-\n  hunter2", "hunter2"],
      ['os.environ["AWS_SECRET_ACCESS_KEY"] = "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"', "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"],
      ['password[0] = "hunter2"', "hunter2"],
      ["? password\n: hunter2", "hunter2"],
      ["X-Secret-Key: hunter2", "hunter2"],
      ['| "password" | hunter2 |', "hunter2"],
      ["| `password` | hunter2 |", "hunter2"],
      ["| passwords | hunter2 |", "hunter2"],
      ["| secret_key | hunter2 |", "hunter2"],
      ["| password\u00a0| hunter2 |", "hunter2"],
      [`password${"a".repeat(513)}: hunter2`, "hunter2"],
      ["--password hunter2", "hunter2"],
      ['["--password", "hunter2"]', "hunter2"],
      [`"password${"a".repeat(70)}": hunter2`, "hunter2"],
      ['{\n  "password":\n"hunter2"\n}', "hunter2"],
      ['{\n  "password":\n\thunter2\n}', "hunter2"],
      ['  password:\n-\n  hunter2', "hunter2"],
      ['  password: "hunter\nsecret"', "secret"],
      ['{\\"password\\":\\"hunter2\\"}', "hunter2"],
      ["<password>hunter2</password>", "hunter2"],
      ["| password | hunter2 |", "hunter2"],
      ["password;hunter2", "hunter2"],
      ["password\nhunter2", "hunter2"],
      ["AUTHORIZATION=Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"],
      ["Authorization: Token abcdef123456", "abcdef123456"],
      ['Authorization: Digest username="u", realm="r", response="deadbeef"', "deadbeef"],
      ["sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd", "sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd"],
      ["-----BEGIN RSA PRIVATE KEY-----\nMIIEtruncated", "MIIEtruncated"],
      ["-----BEGIN PGP PRIVATE KEY BLOCK-----\nPGPSECRET\n-----END PGP PRIVATE KEY BLOCK-----", "PGPSECRET"],
    ]
    for (const [input, secret] of cases) {
      expect(redactSecrets(input), JSON.stringify(input)).not.toContain(secret)
    }
  })

  it("bounds the regex input on huge fields", () => {
    const adversarial = ("-eyJ" + "a".repeat(30)).repeat(10_000)
    const projected = projectFinding({ ...FINDING, message: adversarial, id: "i".repeat(1_000_000) })
    expect(projected.message.length).toBeLessThanOrEqual(AI_LIMITS.messageChars)
    expect(projected.id.length).toBe(128)
  })

  it("redacts a secret inside a long key", () => {
    expect(redactSecrets(`${"A".repeat(50)}PASSWORD: |\n  hunter2\n`)).not.toContain("hunter2")
    expect(redactSecrets(`password${"a".repeat(200)}: hunter2`)).not.toContain("hunter2")
    expect(redactSecrets(`password${"a".repeat(300)}: hunter2`)).not.toContain("hunter2")
  })

  it("keeps prose after a keyword and redacts short flag values", () => {
    for (const prose of [
      "Password is required to authenticate users",
      "Password must be at least 8 characters",
      "The token is valid for 60 seconds",
      'Hardcoded password in "config.ts"',
      "Hardcoded password, API key exposed",
      "potential secret (generic-api-key); kept only in raw evidence",
      "The check was bypassed",
      "All tests passed for this run",
      "bypass: keep",
      "the bypass\nsecond line",
      "newpwd: keep",
    ]) {
      expect(redactSecrets(prose)).toBe(prose)
    }
    for (const value of ["admin", "secret", "somekey"]) {
      expect(redactSecrets(`--password ${value}`)).not.toContain(value)
    }
    expect(redactSecrets("--api-key somekey")).not.toContain("somekey")
    // Exact outputs pin the cut BEFORE the value; a regression to cutting after it fails here.
    expect(redactSecrets("--password hunter2")).toBe("--password [REDACTED]")
    expect(redactSecrets('password "hunter2"')).toBe("password [REDACTED]")
    expect(redactSecrets("token 987654321")).toBe("token [REDACTED]")
    expect(redactSecrets(`password${"a".repeat(513)}: hunter2`)).toBe(
      `password${"a".repeat(512)}[REDACTED]`,
    )
  })

  it("redacts punctuation-separated and aliased keys", () => {
    const cases: [string, string][] = [
      ["**password**: hunter2", "hunter2"],
      ["password -> hunter2", "hunter2"],
      ['password != "hunter2"', "hunter2"],
      ["DB_PASS=hunter2", "hunter2"],
      ["pwd: hunter2", "hunter2"],
      ["passphrase: correct horse battery", "correct horse battery"],
      ["credential: abc123", "abc123"],
      ["Set-Cookie: sessionid=abc", "sessionid=abc"],
      ["MASTER_KEY=abc123", "abc123"],
      ["SIGNING_KEY=abc123", "abc123"],
      ["ENCRYPTION_KEY=abc123", "abc123"],
    ]
    for (const [input, secret] of cases) {
      expect(redactSecrets(input), JSON.stringify(input)).not.toContain(secret)
    }
  })

  it("strips control characters", () => {
    expect(redactSecrets("a\u0000b\u001bc\nd\te")).toBe("abc\nd\te")
  })
})

describe("projectFinding", () => {
  it("projects only the whitelisted fields", () => {
    const projected = projectFinding(FINDING)
    expect(Object.keys(projected).sort()).toEqual(
      ["confidence", "cwe", "id", "location", "message", "owasp", "plugin", "remediation", "rule", "severity", "title"].sort(),
    )
    expect(JSON.stringify(projected)).not.toContain("stdout.log")
    expect(JSON.stringify(projected)).not.toContain("corroboration")
    expect(JSON.stringify(projected)).not.toContain(GITHUB_TOKEN)
  })

  it("caps long fields", () => {
    const long = projectFinding({
      ...FINDING,
      message: "m".repeat(AI_LIMITS.messageChars + 100),
      title: "t".repeat(AI_LIMITS.titleChars + 100),
      remediation: "r".repeat(AI_LIMITS.remediationChars + 100),
    })
    expect(long.message.length).toBe(AI_LIMITS.messageChars)
    expect(long.title.length).toBe(AI_LIMITS.titleChars)
    expect(long.remediation?.length).toBe(AI_LIMITS.remediationChars)
  })

  it("caps the id and plugin fields", () => {
    const long = projectFinding({ ...FINDING, id: "i".repeat(200), plugin: "p".repeat(100) })
    expect(long.id.length).toBe(128)
    expect(long.plugin.length).toBe(64)
  })
})

describe("selectFindings", () => {
  it("selects deterministically by severity then id and counts the omitted", () => {
    const findings: Finding[] = [
      { ...FINDING, id: "b", severity: "low" },
      { ...FINDING, id: "a", severity: "high" },
      { ...FINDING, id: "d", severity: "critical" },
      { ...FINDING, id: "c", severity: "high" },
    ]
    const first = selectFindings(findings, 3)
    expect(first.selected.map((finding) => finding.id)).toEqual(["d", "a", "c"])
    expect(first.omitted).toBe(1)
    expect(selectFindings([...findings].reverse(), 3).selected.map((finding) => finding.id)).toEqual([
      "d",
      "a",
      "c",
    ])
  })
})

describe("the AI egress contract", () => {
  it("projects only the whitelisted keys, redacted and capped, with no evidence or code field", () => {
    const projected = projectFinding(FINDING)
    expect(Object.keys(projected).sort()).toEqual([
      "confidence",
      "cwe",
      "id",
      "location",
      "message",
      "owasp",
      "plugin",
      "remediation",
      "rule",
      "severity",
      "title",
    ])
    const json = JSON.stringify(projected)
    expect(json).not.toContain("GITHUB_TOKEN")
    expect(json).not.toContain("semgrep/stdout.log")
    expect(json).not.toMatch(/stdout|stderr|evidence|workDir|sourceText/)
  })

  it("documents that finding prose post-redaction is sent and source files are never read", () => {
    const doc = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "..", "..", "docs", "ai-assistance.md"),
      "utf8",
    )
    expect(doc).toContain("Finding prose is sent after redaction and may contain tool-derived excerpts")
    expect(doc).not.toContain(
      "Never sent: evidence files, `stdout.log`/`stderr.log`, work directories, source excerpts",
    )
  })
})
