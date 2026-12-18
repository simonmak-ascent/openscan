/**
 * Parser dispatch: a manifest names a parser id, the runner hands it the capped stdout.
 *
 * A parser never sees stderr and never decides an exit code; it turns text into raw findings or
 * throws, and the runner records a parse failure as a plugin-error finding.
 */
import type { ParserId, RawFinding } from "../plugin.ts"
import { parseBandit } from "./bandit.ts"
import { parseCheckov } from "./checkov.ts"
import { parseGitleaks } from "./gitleaks.ts"
import { parseGrype } from "./grype.ts"
import { parseHadolint } from "./hadolint.ts"
import { parseNjsscan } from "./njsscan.ts"
import { parseNucleiJsonl } from "./nuclei.ts"
import { parseNikto, parseNiktoXml } from "./nikto.ts"
import { parseOsv } from "./osv.ts"
import { parsePnpmAudit } from "./pnpm-audit.ts"
import { parseSarif } from "./sarif.ts"
import { parseSshAudit } from "./ssh-audit.ts"
import { parseTlsx } from "./tlsx.ts"
import { parseSemgrep } from "./semgrep.ts"
import { parseTrivy } from "./trivy.ts"
import { parseTrufflehog } from "./trufflehog.ts"
import { parseDalfox } from "./dalfox.ts"
import { parseDockle } from "./dockle.ts"
import { parseHttpx } from "./httpx.ts"
import { parseKics } from "./kics.ts"
import { parseKubeconform } from "./kubeconform.ts"
import { parseYaraJson } from "./yara.ts"
import { parseKubescape } from "./kubescape.ts"
import { parseWafw00f } from "./wafw00f.ts"
import { parseWapiti } from "./wapiti.ts"
import { parseZap } from "./zap.ts"
import { parseBetterleaks } from "./betterleaks.ts"
import { parseCargoAudit } from "./cargo-audit.ts"
import { parseGrant } from "./grant.ts"
import { parseCheckdmarc } from "./checkdmarc.ts"
import { parseConftest } from "./conftest.ts"
import { parseFfufJsonl } from "./ffuf.ts"
import { parseFloss } from "./floss.ts"
import { parseCapaJson } from "./capa.ts"
import { parseGobusterText } from "./gobuster.ts"
import { parseGuarddog } from "./guarddog.ts"
import { parseKatanaJsonl } from "./katana.ts"
import { parseKingfisher } from "./kingfisher.ts"
import { parseNaabuJsonl } from "./naabu.ts"
import { parsePatty } from "./patty.ts"
import { parsePipAudit } from "./pip-audit.ts"
import { parseSecretlint } from "./secretlint.ts"
import { parseTitus } from "./titus.ts"

export interface ParseContext {
  plugin: string
  /** Run-relative evidence paths attached to every finding. */
  evidence: string[]
  /** Absolute target path, when the target is a path: lets a parser make tool paths relative. */
  target?: string
}

export type Parser = (text: string, context: ParseContext) => RawFinding[]

export class ParseError extends Error {}

export class ParseDepthError extends ParseError {}

export class ParseTimeoutError extends ParseError {}

export const MAX_JSON_DEPTH = 64

/**
 * Reject a JSON document nested deeper than `maxDepth` before parsing it.
 * A hostile tool output must not be able to exhaust the stack in a parser.
 */
export function assertJsonDepth(text: string, maxDepth = MAX_JSON_DEPTH): void {
  let depth = 0
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === "{" || char === "[") {
      depth += 1
      if (depth > maxDepth) throw new ParseDepthError(`json depth cap ${maxDepth} exceeded`)
    } else if (char === "}" || char === "]") depth -= 1
  }
}

const PARSERS: Partial<Record<ParserId, Parser>> = {
  sarif: (text) => parseSarif(text),
  "ssh-audit-json": (text) => parseSshAudit(text),
  "tlsx-jsonl": (text) => parseTlsx(text),
  "semgrep-json": (text) => parseSemgrep(text),
  "gitleaks-json": (text) => parseGitleaks(text),
  "trivy-json": (text) => parseTrivy(text),
  "osv-json": (text) => parseOsv(text),
  "pnpm-audit-json": (text) => parsePnpmAudit(text),
  "nuclei-jsonl": (text) => parseNucleiJsonl(text),
  "bandit-json": (text) => parseBandit(text),
  "njsscan-json": (text) => parseNjsscan(text),
  "trufflehog-jsonl": (text) => parseTrufflehog(text),
  "grype-json": (text) => parseGrype(text),
  "checkov-json": (text) => parseCheckov(text),
  "hadolint-json": (text) => parseHadolint(text),
  "zap-json": (text) => parseZap(text),
  "kingfisher-json": (text) => parseKingfisher(text),
  "titus-json": (text) => parseTitus(text),
  "secretlint-json": (text, context) => parseSecretlint(text, context.target),
  "grant-json": (text) => parseGrant(text),
  "pip-audit-json": (text) => parsePipAudit(text),
  "betterleaks-json": (text) => parseBetterleaks(text),
  "patty-json": (text) => parsePatty(text),
  "cargo-audit-json": (text) => parseCargoAudit(text),
  "katana-jsonl": (text) => parseKatanaJsonl(text),
  "ffuf-jsonl": (text) => parseFfufJsonl(text),
  "naabu-jsonl": (text) => parseNaabuJsonl(text),
  "checkdmarc-json": (text) => parseCheckdmarc(text),
  "gobuster-text": (text) => parseGobusterText(text),
  "floss-json": (text) => parseFloss(text),
  "kubeconform-json": (text) => parseKubeconform(text),
  "conftest-json": (text) => parseConftest(text),
  "yara-json": (text) => parseYaraJson(text),
  "guarddog-json": (text) => parseGuarddog(text),
  "capa-json": (text) => parseCapaJson(text),
  "httpx-jsonl": (text) => parseHttpx(text),
  "wafw00f-json": (text) => parseWafw00f(text),
  "dalfox-json": (text) => parseDalfox(text),
  "dockle-json": (text) => parseDockle(text),
  "kics-json": (text) => parseKics(text),
  "wapiti-json": (text) => parseWapiti(text),
  "nikto-json": (text) => parseNikto(text),
  "nikto-xml": (text) => parseNiktoXml(text),
  "kubescape-json": (text) => parseKubescape(text),
  // Vitest JSON carries test assertions, not findings; only a code plugin (the lab) maps them.
  // A command manifest declaring this id gets a clear parse error instead of "not registered".
  "vitest-json": () => {
    throw new ParseError("vitest-json is only usable through a code plugin's mapping")
  },
}

export function registerParser(id: ParserId, parser: Parser): void {
  PARSERS[id] = parser
}

export function parserAvailable(id: ParserId): boolean {
  return PARSERS[id] !== undefined
}

export function parseOutput(id: ParserId, text: string, context: ParseContext): RawFinding[] {
  const parser = PARSERS[id]
  if (parser === undefined) throw new ParseError(`parser ${id} is not registered`)
  assertJsonDepth(text)
  const findings = parser(text, context)
  return findings.map((finding) => ({
    ...finding,
    ...(finding.evidence === undefined && context.evidence.length > 0
      ? { evidence: context.evidence[0] }
      : {}),
  }))
}
