#!/usr/bin/env node
// Local marketing claim guard for OpenScan.
// Dependency-free: scans marketing surfaces for affirmative certification/compliance claims,
// fabricated social-proof metrics, and a project-site docs/robots.txt (inert under /openscan/).
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

const REQUIRED_SURFACES = [
  "README.md",
  "package.json",
  "specs/marketing/plan.md",
  "docs/marketing.md",
  "docs/owasp-top10-2025.md",
  "docs/sarif-report.md",
  "docs/ci-integration.md",
  "docs/use-with-llms.md",
  "docs/index.html",
  "docs/_layouts/default.html",
  "docs/tools.md",
  "docs/plugins.md",
  "specs/marketing/launch-kit.md",
]

const THRESHOLD_WORDS =
  /\b(?:requires?|required|at least|minimum|star floor|eligibility|eligibility threshold|thresholds?|criteria|before any PR|before opening|only when|no fewer than|less than|under)\b/i

const CERTIFICATION_PATTERNS = [
  /\b(?:is|are|has been|have been|be|fully)\s+(?:fully\s+)?(?:a\s+|an\s+|the\s+)?(?:OWASP(?:\s+Top\s*10(?::\d{4})?)?\s+)?(?:certified|accredited|approved|endorsed|compliant|conformant)\b/i,
  /\b(?:OWASP|ASVS|ISO\s*27001|SOC\s*2|PCI[- ]DSS)(?:\s+Top\s*10(?::\d{4})?)?(?:[- ]?(?:Type\s+[IVX0-9]+[- ]?)?(?:compliant|certified|approved|endorsed|conformant))\b/i,
  /\b(?:certified|accredited|approved|endorsed)[- ](?:OWASP|ASVS|ISO\s*27001|SOC\s*2|PCI[- ]DSS)\b/i,
  /\b(?:certification|compliance)\s+(?:is\s+)?(?:guaranteed|assured)\b/i,
]

const METRIC_PATTERNS = [
  /\b\d[\d,.]*\+?\s*(?:k|m|million|thousand)?\s*(?:github\s+)?(?:stars|forks|downloads|users|installs|customers|subscribers|watchers)\b/i,
  /\b(?:trusted by|used by|adopted by|loved by|chosen by)\s+(?:\d[\d,]*\+?|thousands|hundreds|millions|leading)\b/i,
  /\b\d(?:\.\d)?\s*\/\s*5\s*(?:stars|rating)\b/i,
  /\b\d+\+?\s*(?:five-star\s+)?reviews?\b/i,
  /\b\d+\+?\s*testimonials?\b/i,
  /\b\d{1,3}%\s+(?:detection|coverage|accuracy|success|of users|compliance|uptime)\b/i,
]

const NEGATION =
  /\b(?:not|never|no|without|isn't|aren't|cannot|can't|does not|do not|don't|is not|are not|must not|should not)\b/i

const ELIGIBILITY_CUES =
  /\b(?:requires?|required|star floor|floor|threshold|eligibility|eligible|criteria|before opening|before any PR|only when)\b/i

const ELIGIBILITY_NOUNS = /\b(?:stars?|months?|contributors?|forks?)\b/i

function sentences(text) {
  return text
    .split(/\n\s*\n/)
    .flatMap((paragraph) => paragraph.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/))
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

function clauseBefore(sentence, index) {
  const before = sentence.slice(0, index)
  const parts = before.split(/[;,.]|\band\b|\bbut\b/i)
  return parts[parts.length - 1] ?? ""
}

export function detectClaims(text, file) {
  const findings = []
  for (const sentence of sentences(text)) {
    for (const pattern of CERTIFICATION_PATTERNS) {
      const match = pattern.exec(sentence)
      if (match === null) continue
      if (NEGATION.test(clauseBefore(sentence, match.index))) continue
      findings.push(`${file}: affirmative certification/compliance claim: "${sentence.slice(0, 120)}"`)
      break
    }
    const eligibilityContext =
      ELIGIBILITY_CUES.test(sentence) &&
      /\b(?:requires?|required|star floor|floor|threshold|eligibility|eligible|criteria|only when)\b\s+(?:at least\s+|a minimum of\s+|no fewer than\s+)?\d[\d,]*\+?\s*(?:stars?|months?|contributors?|forks?)\b/i.test(sentence)
    if (eligibilityContext) continue
    for (const pattern of METRIC_PATTERNS) {
      if (pattern.test(sentence)) {
        findings.push(`${file}: fabricated/social-proof metric claim: "${sentence.slice(0, 120)}"`)
        break
      }
    }
  }
  return findings
}

export function robotsFinding(path, exists) {
  return exists ? [`${path}: project-site docs/robots.txt exists; it is inert under /openscan/`] : []
}

function channelMethod(selfTest) {
  if (selfTest) {
    const certFixtures = [
      "OpenScan is certified.",
      "OpenScan is OWASP-compliant.",
      "A certified-OWASP product.",
      "Certification is guaranteed.",
    ]
    CERTIFICATION_PATTERNS.forEach((pattern, index) => {
      const sample = certFixtures[index] ?? ""
      if (!pattern.test(sample)) throw new Error(`self-test certification pattern ${index} has no matching fixture`)
      if (!detectClaims(sample, "sample.md").some((f) => f.includes("certification"))) {
        throw new Error(`self-test certification detector did not fire for pattern ${index}`)
      }
    })
    for (const sample of [
      "OpenScan is certified against OWASP Top 10:2025.",
      "OpenScan is certified and has no telemetry.",
      "OpenScan is OWASP Top 10:2025 compliant.",
      "OpenScan is a certified security scanner.",
    ]) {
      if (!detectClaims(sample, "sample.md").some((f) => f.includes("certification"))) {
        throw new Error(`self-test regression sample not flagged: ${sample}`)
      }
    }
    const metricFixtures = [
      "OpenScan has 10,000 stars.",
      "Trusted by 500 teams.",
      "OpenScan is 4.5/5 stars.",
      "OpenScan has 200 reviews.",
      "200 testimonials from happy teams.",
      "100% detection rate.",
    ]
    METRIC_PATTERNS.forEach((pattern, index) => {
      const sample = metricFixtures[index] ?? ""
      if (!pattern.test(sample)) throw new Error(`self-test metric pattern ${index} has no matching fixture`)
      if (!detectClaims(sample, "sample.md").some((f) => f.includes("metric"))) {
        throw new Error(`self-test metric detector did not fire for pattern ${index}`)
      }
    })
    for (const sample of [
      "OpenScan has at least 10,000 stars.",
      "OpenScan requires Node 24 and has 10,000 stars.",
    ]) {
      if (!detectClaims(sample, "sample.md").some((f) => f.includes("metric"))) {
        throw new Error(`self-test metric regression sample not flagged: ${sample}`)
      }
    }
    for (const sample of [
      "OpenScan is not certified against any standard and is not compliant.",
      "analysis-tools-dev requires at least 20 stars and a star floor of 20.",
    ]) {
      if (detectClaims(sample, "sample.md").length !== 0) {
        throw new Error(`self-test negative sample was rejected: ${sample}`)
      }
    }
    const robots = robotsFinding("docs/robots.txt", true)
    if (robots.length !== 1) throw new Error("self-test robots detector did not fire")
    if (robotsFinding("docs/robots.txt", false).length !== 0) throw new Error("self-test robots detector false positive")
    return { ok: true, scanned: 0 }
  }
  const files = [...REQUIRED_SURFACES]
  const templatesDir = join(root, ".github", "ISSUE_TEMPLATE")
  if (existsSync(templatesDir)) {
    for (const name of readdirSync(templatesDir).filter((n) => n.endsWith(".yml")).sort()) {
      files.push(`.github/ISSUE_TEMPLATE/${name}`)
    }
  }
  const findings = []
  for (const rel of files) {
    const path = join(root, rel)
    if (!existsSync(path)) {
      findings.push(`${rel}: required marketing surface is missing`)
      continue
    }
    findings.push(...detectClaims(readFileSync(path, "utf8"), rel))
  }
  findings.push(...robotsFinding("docs/robots.txt", existsSync(join(root, "docs", "robots.txt"))))
  return { ok: findings.length === 0, findings, scanned: files.length }
}

const isMain = (() => {
  try {
    return (
      process.argv[1] !== undefined &&
      realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    )
  } catch {
    return false
  }
})()

if (isMain) {
  const selfTest = process.argv.includes("--self-test")
  try {
    if (selfTest) {
      channelMethod(true)
      console.log("marketing claims self-test: ok (10 pattern fixtures, 6 regression samples, 2 negative controls)")
      process.exit(0)
    }
    const result = channelMethod(false)
    if (!result.ok) {
      for (const finding of result.findings) console.error(finding)
      console.error(`marketing claims: FAIL (${result.findings.length} finding(s) across ${result.scanned} files)`)
      process.exit(1)
    }
    console.log(`marketing claims: ok (${result.scanned} files scanned)`)
  } catch (error) {
    console.error(`marketing claims: self-test failed: ${String(error)}`)
    process.exit(1)
  }
}
