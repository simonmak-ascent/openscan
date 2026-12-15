---
layout: default
title: AI assistance research
description: Research synthesis behind the AI-assistance increment.
---
# AI assistance for OpenScan — research synthesis

Seven parallel read-only research streams over HEAD `72da4e7` (2026-12-15): architecture seams,
the finding contract, output surfaces, config/CLI/run store, external AppSec-AI prior art,
offline-first LLM integration, and the AI-layer threat model. This file records what was found;
`plan.md` turns the decision at the end into atomic tasks.

## 1. Constraints that bound any AI layer

- OpenScan is local and offline-first: no network requirement, DAST behind `--allow-active`,
  non-loopback URLs behind `--allow-remote` (`docs/openscan-v2-addendum.md:13`,
  `src/cli.ts:97`, `src/core/schema.ts:115-121`).
- `zod` is the only runtime dependency (`package.json`), and the runner's env allowlist passes only
  `PATH`/`HOME`/`LANG`/`TMPDIR` plus manifest-declared names (`src/core/runner.ts:45`,
  `src/core/runner.ts:180-190`).
- The target is untrusted (`docs/threat-model.md:12-17`); the scanner never installs tools
  (`docs/openscan-design.md:30-31`).
- The web UI is loopback-only and read-only, rendering with `textContent`
  (`src/web/server.ts:25-26`, `src/web/server.ts:206-208`, `src/web/public/app.js:10-13`).

## 2. Architecture: where AI can attach

The single convergence point for all plugin output is the `RawFinding` → `Finding` boundary in
`runPlugin` (`src/core/runner.ts:588`). Other surfaces: the overview narrative
(`src/core/report/overview.ts:29`), the glossary explainer (`src/core/glossary.ts:71`), and the
read-only web API (`src/web/server.ts:189-276`).

Ranked by fit: (1) post-scan advisory enrichment, (2) overview narrative, (3) read-only web
assistant panel, (4) CLI explainer prose, (5) an opt-in AI plugin, (6) a new manifest capability,
(7) parsers/runner internals. Anti-seams: `registry.ts`/`config.ts` validation, the spawn path,
auto-install, the fingerprint/dedupe/relevance comparator (`src/core/relevance.ts:1-11`), and
SARIF (`src/core/report/sarif.ts`). No AI hook exists in the codebase today.

## 3. The finding contract

- `id` is the fingerprint: plugin-supplied or SHA-256 of plugin/rule/file/line/url
  (`src/core/findings.ts:167-173`); it anchors dedupe (`src/core/findings.ts:230-258`), the
  baseline (`src/core/runner.ts:685`) and `compareFindings` (`src/core/compare.ts:19-26`).
- `severity` drives `--fail-on` (`src/cli.ts:257`), SARIF (`src/core/report/sarif.ts:16-20`),
  summaries (`src/core/findings.ts:79-83`) and the relevance sort (`src/core/relevance.ts:19-20`).
- Relevance is a closed lexicographic order, explicitly not a composite score
  (`src/core/relevance.ts:5-9`, `docs/openscan-v2-addendum.md:211-213`).
- The AI signal must never touch `id`, `severity`, `confidence`, `fixable` or `newSinceBaseline`.
  The safe home is a sidecar keyed by `id`; a sixth sort key is at most a tie-breaker after
  `newSinceBaseline`.
- Input must be the redacted finding projection, never raw evidence: `stdout.log` keeps raw tool
  output and `plugin-error` quotes the last 2 KB of stderr (`docs/threat-model.md:30-34`,
  `src/core/runner.ts:436`, `src/core/runner.ts:479`).
- Best correlation keys available: `location.file`+`line`, `location.url`, `cwe[]`, `owasp`,
  `plugin`. Dependency findings carry no package/version field, so that correlation is string work.

## 4. Output surfaces

Six surfaces consume the derived `ScanReport` (`src/core/report/json.ts:23-37`). No HTML sink
exists: the UI uses `textContent` only (`src/web/public/app.js:10-13`), and `index.html` has no
inline script. Web invariants, all tested: loopback bind (`src/web/server.ts:25-26`), GET-only 405
(`src/web/server.ts:206-208`), Host/Origin/Sec-Fetch-Site guard (`src/web/server.ts:58-78`),
`x-openscan-request: 1` on `/api/*` (`src/web/server.ts:199-204`), CSP + nosniff on every response
(`src/web/server.ts:281-282`). PDF escapes `(`/`)`/`\` (`src/core/report/pdf.ts:49-58`); JSON and
SARIF are plain serialisation.

Safest integration, in order: (1) separate run artefact + new read-only route + CLI renderer;
(2) a provenance-tagged field in the derived report; (3) model-authored `Finding`s; (4) model text
as HTML. Only (1) is recommended for the first increment.

## 5. Config, CLI and run store

- There is no env indirection (`{env:VAR}`) anywhere in `src/core/config.ts`: an API key must be
  read from the process environment by name at use time, never stored in config.
- `openscan.config.json` is strict at every level (`src/core/schema.ts:94-123`); a missing file
  means defaults (`src/core/config.ts:49-63`). A new top-level `ai` block must be optional with an
  off default, or existing configs fail with "unrecognized key".
- Run store: `.openscan/runs/<runId>/` holds `run.json`, `findings.json`, `trace.jsonl`,
  per-plugin logs and `work/<plugin>/` (`src/core/evidence.ts:47-83`); `keepRuns` defaults to 10
  and prunes whole run directories (`src/core/evidence.ts:120-137`). A dedicated `ai/` subdirectory
  is pruned with the run, but `evidenceOf` (`src/web/server.ts:107-124`) must exclude it like
  `work`.
- CLI grammar is hand-parsed (`src/cli.ts:44-67`); exit codes are 0 ok, 1 usage/run error, 2 for a
  `--fail-on` hit (`src/cli.ts:5`, `src/cli.ts:247-260`). Unknown flags are silently ignored today.
- Pack/e2e anchors to update: `src/e2e/release.e2e.ts:36-91`, `src/release/pack-check.ts:59-103`,
  `docs/release.md:29-41`.

## 6. External prior art (2024–2026)

| pattern | evidence | source + date | fit |
|---|---|---|---|
| SAST noise filtering | ~20% of findings filtered, 95% user agreement on 250k findings, 45+ enterprises; findings never auto-closed | semgrep.dev blog, 2025-01-22 | High as triage, never deletion |
| Autofix with verification | median 28 min vs 1.5 h; 7x XSS, 12x SQLi; only after alert-gone + no-new-alerts + syntax + tests checks | github.blog, 2024-08-14 | Medium: patch artefact, never applied |
| Context-lifted fixing | frontier models cluster at 72–75%; curated security context lifts 74.6%→85.4% | snyk.io blog, 2026-08-18 (vendor) | Medium: OpenScan's own findings are the context |
| DAST PoC validation | product claims, no published percentages | portswigger.net, 2025-03-31 | Medium, active mode only |
| Opt-in local-first LLM in an open scanner | opt-in add-on, multiple providers incl. Ollama, trusted/untrusted tiers, explicit prompt-injection warning | zaproxy.org, 2026-08-07 | High as architecture template |
| Academic LLM triage | FPR 38.7%→17.5%, precision 62.1→84.3 | dl.acm.org/doi/10.1145/3773365.3773410, 2025-12-19 | Confirms triage helps, never reaches zero |
| Developer trust | 46% distrust vs 33% trust AI accuracy; 66% "almost right, but not quite" | survey.stackoverflow.co/2025/ai, 2025 | Never auto-dismiss; always show evidence |

Hype check: "AI SAST finds what SAST misses" and "AI eliminates false positives" are vendor
claims without measured detection numbers; fix *speed* is routinely conflated with fix *quality*.
ZAP warns that no delimiter fully eliminates prompt injection.

## 7. LLM integration pattern

Use one OpenAI-compatible `POST /v1/chat/completions` client built on global `fetch` and zod:
`response_format` with a strict JSON schema where supported, but always validate
`choices[0].message.content` with the original zod schema. Local endpoints: Ollama
`http://localhost:11434/v1/`, llama.cpp `127.0.0.1` (port from its README), vLLM `8000`; probe
`/v1/models` rather than hardcoding. Node 24 supplies `fetch`, `AbortSignal.timeout` and
`AbortSignal.any`. No provider SDK, retry library, tokenizer or JSON-repair dependency is needed:
keep zod as the only runtime dependency. Bound retries to idempotent transient failures, honour
`Retry-After`, cap response bytes, and never retry after a timeout or partial body.

## 8. Threat model and must-never invariants

Biggest new risks: data egress of raw evidence/secrets (LLM02), prompt injection from scanned
source and filenames (LLM01), and model text flowing into `findings.json`, PDF or the UI (LLM05).
Existing controls (private evidence, loopback UI, `textContent`, explicit-consent flags) are a
strong base; redaction is parser-scoped to findings only, so a dedicated redactor is required.

Must-never, testable:
1. No outbound call unless the operator enabled AI and, for a non-loopback endpoint, consented
   (mirroring `--allow-remote`); no implicit provider endpoint.
2. No raw `stdout.log`/`stderr.log`/`work/` file or unredacted secret in any payload.
3. AI output never mutates `Finding.id`, `severity`, `rule`, `location`, baseline, `--fail-on` or
   the process exit code.
4. AI runs after normalise/dedupe, is advisory only, and cannot add findings that fail a scan.
5. No filesystem write to the target tree and no shell/exec from model-provided strings.
6. Output is zod-validated (strict, enums, length caps) before persistence; invalid output is
   dropped.
7. Every call has a timeout/`AbortSignal` and an output byte cap; no raw model text in
   `trace.jsonl`.
8. `run.json`/artefacts record provider and model, never the API key or raw payload.
9. The web UI keeps `textContent`, CSP and nosniff; model text never reaches `innerHTML`.

## 9. Decision: the first increment

Build an **opt-in, advisory, post-scan AI review over an existing run**:
`openscan ai explain <runId> [--json] [--base-url …] [--model …] [--api-key-env …] [--allow-egress]`.

- Provider: OpenAI-compatible over `fetch` + zod; explicit endpoint only (local-first), a
  non-loopback endpoint requires `--allow-egress` or `safety.allowEgress: true`; API key by env
  name only.
- Input: the redacted finding projection (rule, title, severity, message, location, cwe, owasp,
  remediation, confidence) plus run metadata; never evidence files, logs or source excerpts.
- Output: `.openscan/runs/<runId>/ai/annotations.json` (0600, zod-validated) with per-finding
  triage (`likely-true-positive` / `likely-false-positive` / `needs-review`), rationale,
  remediation draft, confidence, cross-finding correlations and an executive summary; plus
  `ai/summary.md` rendered deterministically from the JSON. Advisory label and provenance on
  every entry.
- Read-only web route `/api/runs/:id/ai` serving the artefact, rendered with `textContent`.
- Deliberately **not** built: scan-time AI, model-authored findings, autofix application, tool
  execution, relevance-order changes, new plugin capabilities, provider SDKs.

Open questions for the plan: module boundaries; run-directory lookup; error semantics (exit 1 vs
a recorded warning); one batched request vs per-finding requests and the default cap; whether
`run.json` gains an optional `ai` record; exact e2e extension with a fake loopback provider.
