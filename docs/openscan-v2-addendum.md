---
layout: default
title: OpenScan v2 addendum
description: "OpenScan v2 addendum: open framework, layman explanations, transparency, tool back-links and PDF reports."
sitemap: false
---
# OpenScan v2 addendum — open framework, layman, transparency, back-links, value-add, PDF

**Depth: cross-cutting.** This addendum extends the approved design `docs/openscan-design.md` (686
lines) to cover the operator's seven objectives (2026-12-14). It defines the **delta only**: the
unchanged v1 scope (plugin framework, registry, runner, findings, OWASP mapping, six adapters plus
`lab`, lab migration, web UI/API, CLI, template, JSON + SARIF) stays as designed and is assumed built
through T1–T21. This plan is executed after the v1 final gate T21 (`docs/openscan-design.md:684-686`)
is green. Node >= 24 runs TypeScript directly with the existing flags (`tsconfig.json:9-12`); `zod`
is the only runtime dependency (`package.json:21-23`) and this delta adds **no npm package** and no
network requirement. `nuclei` is not installed on this machine, so its adapter integration test stays
skipped and its tool version falls back to the manifest version.

## Decision

Decisions committed to (smallest bounded change per objective; identifiers and shapes, not pasted
code):

1. **Scope and ordering.** Rows 3.1–3.8 in `TASKS.md:29-36` stay untouched. New rows 4.1–4.8 are
   appended in a new work package at the start of A1; 4.1 is `ready` (v1 3.8 is complete), each
   later row is `blocked by` the previous one, and a row flips to `ready` when its predecessor is
   marked `done` (Decision 10). Nothing in v1's out-of-scope list changes: no hosted service, no remote plugin
   registry or marketplace, no sandboxing, no auto-install, no CI pipeline wiring beyond the new
   local `--fail-on` flag (`docs/openscan-design.md:39-40`).

2. **Objective 1 — open framework for all open-source security tools.** The framework claim is made
   concrete by keeping `schemaVersion: 1` additive: the manifest gains three optional fields (item
   3, `remediation`, `valueAdd`), the template and `docs/plugins.md` show the complete authoring
   path, and every built-in adapter names its upstream tool in `links`. No code beyond the other
   objectives is added for this objective; a public plugin index is explicitly deferred.

3. **Objective 5 — back-links to tools.** Extend `PluginManifest` in `src/core/plugin.ts:43-65`
   additively with `links?: { homepage: string; repository?: string; license?: string }` and
   `valueAdd?: string`; keep `install.url`. `src/core/schema.ts` validates `links.homepage` as an
   `https://` URL (`z.string().regex(/^https:\/\//)`), `links.repository` likewise when present,
   `links.license` as a non-empty string, and `valueAdd` as a non-empty string; all optional so
   existing manifests still validate. Every built-in manifest records:

   | tool id | homepage | repository | license | valueAdd (one sentence) |
   |---|---|---|---|---|
   | `semgrep` | `https://semgrep.dev` | `https://github.com/semgrep/semgrep` | `LGPL-2.1-only` | rule metadata and CWE tags normalised into the shared finding schema and mapped to OWASP Top 10:2025; engine is LGPL-2.1 while the registry rules are under the Semgrep Rules License (caveat documented in `docs/plugins.md`, Opengrep noted as a compatible alternative) |
   | `gitleaks` | `https://gitleaks.io` | `https://github.com/gitleaks/gitleaks` | `MIT` | secrets redacted in finding messages while raw detections stay in evidence, one finding per fingerprint after dedupe |
   | `trivy` | `https://trivy.dev` | `https://github.com/aquasecurity/trivy` | `Apache-2.0` | vulnerability, misconfiguration and secret results merged into one schema with fixed-version remediation hints |
   | `osv-scanner` | `https://google.github.io/osv-scanner/` | `https://github.com/google/osv-scanner` | `Apache-2.0` | CVSS scores converted to the shared severity scale, advisory ids carried as rules |
   | `pnpm-audit` | `https://pnpm.io/cli/audit` | `https://github.com/pnpm/pnpm` | `MIT` | runs against the target workspace without a new binary and maps advisories to the shared scale |
   | `nuclei` | `https://docs.projectdiscovery.io/opensource/nuclei/overview` | `https://github.com/projectdiscovery/nuclei` | `MIT` | DAST template results normalised under the allow-active guard and SARIF parser |
   | `lab` | `https://github.com/simonmak-ascent/openscan` | same | omitted (no repo LICENSE yet) | code-plugin demo that runs the lab exploit suite and reports confirmed exploits with evidence |

   Homepage URLs and SPDX identifiers were verified against the second research pass (retrieved
   2026-12-14) and remain display strings in the manifest. The semgrep licence caveat — registry
   rules are under the Semgrep Rules License, the engine is LGPL-2.1 — does **not** change v1's
   default-enabled list (`docs/openscan-design.md:34-37`, rows 3.x untouched); it is recorded in the
   semgrep manifest `valueAdd` and in `docs/plugins.md`, with Opengrep named as a compatible
   alternative (deferred as an adapter). A test in `src/core/tools.test.ts` walks every built-in
   `plugins/<id>/plugin.json`, asserts `links.homepage` starts with `https://`, asserts the six
   adapters (not `lab`) carry a non-empty `links.license`, and asserts `valueAdd` is non-empty.

4. **Tool inventory and version.** New `src/core/tools.ts` exports `ToolInfo`, `buildToolInventory`
   and `resolveToolVersion`. `ToolInfo` is `{ id, name, version, versionSource: "binary" | "manifest",
   homepage?, repository?, license?, capabilities, installUrl?, valueAdd? }`: `homepage` and
   `valueAdd` are optional because a third-party manifest may omit `links` or `valueAdd` (`links`
   and `valueAdd` on `PluginManifest` are optional). Rendering fallback: when `homepage` is absent
   the JSON report omits the field and the PDF/UI print `not declared` with no link; when `valueAdd`
   is absent the JSON report omits it and the PDF/UI print the manifest `description` instead. The
   built-in manifests declare both (Decision 3). Order is sorted by id.
   Version comes from the first binary named in `requires.binaries` when it resolves on `PATH`:
   spawn `<binary> --version` with a 3 s timeout, the runner env allowlist and a 120-char first-line
   cap; on any failure or a missing binary it falls back to the manifest `version`. The probe is
   injectable and never spawns when the binary is absent (no auto-install, `docs/openscan-design.md:26-27`).
   The inventory is written to `run.json` under `tools[]`, included in the JSON report as top-level
   `tools[]`, in SARIF as `runs[0].properties.tools`, in the PDF tool inventory page, and in the web
   UI. Each finding keeps its `plugin` field (`docs/openscan-design.md:280-300`); reports join
   finding.`plugin` to inventory id to produce the per-finding tool back-link.

5. **Objective 6 — value-add.** Cross-tool normalisation, severity normalisation, OWASP mapping,
   per-plugin plus opt-in cross-plugin dedupe, evidence retention and JSON/SARIF export already exist
   in the design; this delta adds the visible aggregation value: (a) `RawFinding.remediation?:
   string`, `confidence?: number` and `fixable?: boolean` with `Finding.remediation?`,
   `Finding.confidence?`, `Finding.fixable?`, `Finding.corroboration` and
   `Finding.newSinceBaseline?` (preserved through normalisation; dedupe keeps the first non-empty
   remediation and sums corroboration across merged findings), (b) the `tools[]` inventory, (c)
   `summary` from `buildOverview` in the JSON report, (d) `--fail-on <severity>` with exit code `2`
   when any finding is at or above the threshold, `0` otherwise (usage/run errors stay `1`), and (e)
   a per-tool "What OpenScan adds" table in `docs/architecture.md` mirroring the `valueAdd`
   strings. `RawFinding` is at `src/core/plugin.ts:91-105`.

6. **Objective 3 — transparency.** New `src/core/trace.ts` defines `TraceEvent` (union:
   `run-start`, `plugin-start`, `preflight`, `plugin-unavailable`, `exec`, `parse`, `normalise`,
   `dedupe`, `report`, `run-end`, `plugin-checkpoint`), a `TraceWriter` that appends one JSON object
   per line to `.openscan/runs/<runId>/trace.jsonl` (mode 0600, line shape
   `{"seq":n,"at":"ISO-8601","event":"...","plugin":"id"|null,"data":{...}}`), and `readTrace`.
   Data strings are truncated to 500 chars and raw stdout/stderr are never copied into the trace.
   `RunContext` (`src/core/plugin.ts:76-88`) gains optional `trace?(event: string, data?:
   Record<string, unknown>): void` in A2.1 so the v1 runner `RunContext` literal still typechecks,
   and A2.4 makes it required once the runner supplies it. A plugin call never creates a new event
   name: every call records event `plugin-checkpoint` with the plugin id in the line's `plugin`
   field, `data.name` set to `plugin:<event>`, and the supplied data merged into `data`. The
   template demonstrates it. The
   runner emits `run-start`, per plugin `plugin-start` → `preflight` (availability and version) →
   `plugin-unavailable` or `exec` → `parse` → `normalise` → `dedupe`, then `report` per format and
   `run-end`. Trace data fields fixed for Decision 17: `plugin-unavailable` carries
   `{ hint }` (the manifest `install.hint`), `exec` carries `{ code, timedOut, truncated,
   durationMs }`, and `parse` carries `{ parser, limit? }` with `limit` one of `timeout`,
   `depth-cap`, `output-cap`. A2.7 loads the most recent completed run for the same target and
   passes its fingerprint set into normalisation for `newSinceBaseline`. New CLI subcommand `openscan trace <runId> [--json]` prints
   `seq | at | event | plugin | summary` (exit 1 for an unknown run). The web server adds
   `GET /api/runs/:id/trace` and the UI renders a run timeline. `docs/architecture.md` gains a mermaid
   flowchart entry → config → registry → runner → tool → parse → normalise → report, a mermaid
   sequence diagram of the trace checkpoints, and `README.md` gains a layman flowchart. The web
   server sends `Content-Security-Policy: default-src 'self'; object-src 'none'` and
   `X-Content-Type-Options: nosniff` on **every** response (Decision 14).

7. **Objective 2 — layman-friendly.** New `src/core/glossary.ts` exports `SEVERITY_RANK` (critical 4
   down to info 0), `atOrAbove`, `GLOSSARY` (for each of the five severities: `plain` words,
   `meaning`, `nextStep`), `explainFinding(finding, tool?)` and `formatExplain(report)` using the
   phrases "What this means" and "Next step". CLI: running `node src/cli.ts` with no arguments
   prints a guided start of three commands — `node src/cli.ts scan --target targets/owasp-lab --plugin
   lab --explain` to scan, `node src/cli.ts trace <runId>` to read the report of what ran and what
   was found, and `node src/cli.ts serve` to open `http://127.0.0.1:3001` for the full report — and
   exits 0; `scan --explain` prints one plain-language block per finding after the summary (title,
   severity in plain words, meaning, next step = `finding.remediation` else glossary, tool name and
   homepage, evidence path) while `--output` still writes the report file. New
   `src/core/report/overview.ts` exports `buildOverview(report)` returning `{ runId, headline, counts
   by severity plus unmapped, topActions (up to 3, highest severity first, from remediation/next
   step), tools, explanation }`; it feeds the PDF executive summary, the JSON `summary`, and the new
   route `GET /api/runs/:id/overview`, which the UI overview panel renders in plain English. README
   quick start is three commands (`pnpm install`, one scan, one serve/UI open), section Quick start
   today is `README.md:20-27`. Sorting follows Decision 12: the glossary documents every relevance
   key, the CLI takes `--sort relevance|severity`, and the findings API takes
   `?sort=relevance|severity`.

8. **Objective 7 — PDF report.** New `src/core/report/pdf.ts` is a zero-dependency deterministic
   PDF 1.4 writer exporting `renderPdf(input): Uint8Array`; it uses only Node built-ins (no
   `node:zlib`, no compression) and base-14 `Courier` / `Courier-Bold` with fixed-width wrapping at
   92 columns at 9 pt body text (496.8 pt wide, inside the 523 pt text width of A4 with 36 pt
   margins; headings 11 pt) so wrapping needs no font metrics. MediaBox `[0 0 595 842]` (A4). Objects:
   catalog, pages tree, the two fonts, one page plus one uncompressed content stream per page;
   strings escape `(`, `)` and `\`; bytes above 126 become octal escapes. Layout: page 1 cover (run
   id, target, OpenScan version, plugin list, tool credits with homepage URLs, generated date taken
   from the run id — never the wall clock); page 2 executive summary (headline, counts by severity,
   top actions, all in plain words from the glossary); page 3 OWASP Top 10:2025 table with counts
   and unmapped count; then one page per finding (title, severity plain words, "What this means",
   "Next step" from `remediation` or glossary, tool name + homepage URL, evidence paths — never
   evidence contents); then a tool inventory page per 20 tools (id, name, version, versionSource,
   homepage, license, valueAdd) carrying a "What was not checked" section (unavailable tools and
   limits hit, sourced from the trace and run metadata in deterministic order; Decision 17). Inputs
   are sorted (tools by id, findings by relevance rank then
   id) and no wall-clock value is read, so two renders of the same run report are byte-identical.
   Exposed as CLI `--format pdf --output <path>` (default filename `openscan-<runId>.pdf`) beside
   `json` and `sarif`, and as `GET /api/runs/:id/report.pdf` returning `application/pdf` with
   `Content-Disposition: attachment; filename="openscan-<runId>.pdf"` under the existing
   `x-openscan-request: 1` + loopback guard (`docs/openscan-design.md:664-668`). Tests assert the
   `%PDF-1.4` header, `%%EOF` trailer, page count from `/Type /Page` (not `/Type /Pages`), finding
   titles present in the uncompressed content stream, determinism, and a known page-count formula.

9. **Objective 4 — developer-friendly.** The design already has template, `plugins init|validate`
   and `docs/plugins.md` (`docs/openscan-design.md:268-276`). The delta is an "Authoring checklist"
   with a worked example in `docs/plugins.md` covering `links`, `valueAdd`, `remediation`,
   `ctx.trace`, the version probe and fixture tests; `templates/plugin/plugin.json` and
   `templates/plugin/index.ts` demonstrate `links`, `valueAdd`, `remediation` and `ctx.trace`, and
   `templates/plugin/README.md` carries the checklist.

10. **`TASKS.md` update.** Keep rows 3.1–3.8 exactly as they are (`TASKS.md:29-36`); row 3.2 is
    satisfied by the reviewer's verdict on the design plus this addendum. Append a new section
    `## Work package 2026-12-14 · OpenScan v2 addendum (objectives 1–7)` with these rows and
    statuses (prefix `**` around the status as rows 3.x do):

    | # | task | gate that was run | status |
    |---|---|---|---|
    | 4.1 | Tool back-links, relevance keys, runner-safe manifests and tool inventory (A1) | `pnpm exec vitest run src/core/schema.test.ts src/core/tools.test.ts src/core/findings.test.ts src/core/plugin.test.ts && pnpm typecheck` | **ready** |
    | 4.2 | Trace capture and runner hardening: `trace.jsonl`, `RunContext.trace`, baseline, argv/symlink/parse-cap/secure writes (A2) | `pnpm exec vitest run src/core/trace.test.ts src/core/runner.test.ts src/core/evidence.test.ts src/core/plugin.test.ts && pnpm typecheck` | **blocked by 4.1** |
    | 4.3 | Trace views: headers, web trace route, CLI `trace`, timeline UI (A3) | `pnpm exec vitest run src/web/server.test.ts` and the CLI trace check | **blocked by 4.2** |
    | 4.4 | Layman glossary, relevance sort, `--explain`, guided start, overview and `?sort=` (A4) | `pnpm exec vitest run src/core/glossary.test.ts src/core/relevance.test.ts src/core/report/overview.test.ts src/web/server.test.ts` and the CLI checks | **blocked by 4.3** |
    | 4.5 | Deterministic zero-dependency PDF report, "What was not checked" and download (A5) | `pnpm exec vitest run src/core/report/pdf.test.ts src/web/server.test.ts` and the CLI PDF check | **blocked by 4.4** |
    | 4.6 | `--fail-on` exit code and JSON/SARIF tool metadata (A6) | `pnpm exec vitest run src/core/report/report.test.ts` and the fail-on checks | **blocked by 4.5** |
    | 4.7 | Docs delta: README, architecture, plugins, template, SECURITY/CONTRIBUTING/THIRD-PARTY-NOTICES, AGENTS status (A7) | the docs presence check | **blocked by 4.6** |
    | 4.8 | Final v2 gate (A8) | `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | **blocked by 4.7** |

    The rows are appended at the start of A1 with 4.1 `**ready**` and 4.2–4.8 each `**blocked by**`
    its predecessor. When a row's gate passes, its row becomes `**done**` with the gate output and
    its successor changes from `**blocked by <row>**` to `**ready**`, so no row is ever blocked only
    by completed work (plan-state STALE rule). A8 marks row 4.8 `**done**` itself before running
    `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`, the same
    convention as v1 row 3.8 (T21).

11. **Atomic task model and dependency analysis.** Every task below milestone level is atomic: one
    verifiable outcome, touching one file or one source+test pair, naming its id, `depends on:` edges
    (ids only), `files:`, `est:` (minutes) with a one-line sizing rationale, objective checkable
    acceptance criteria, a single runnable `verify:` command, and `rollback:` only where destructive
    (none are: every edit is additive and undone by `git revert` of its commit). Sizing rule: under
    15 minutes means one edit unit an agent can complete and verify in a single step — at most one
    source file plus its test file, one focused verify command, no dependency installs and no
    network; a task whose verify needs a full suite instead of one focused command is too big and
    must be split. Known split points: the PDF writer (A5.1–A5.3), the web routes and headers
    (A3.1–A3.2, A4.6–A4.7, A5.5), trace integration (A2.1–A2.6) and the seven manifests (A1.3–A1.9,
    one per manifest). The acyclic dependency table is in Tasks; the traceability
    table maps milestones A1–A8 and `TASKS.md` rows 4.1–4.8 to their atomic ids. The approved v1
    rows T1–T21 (`docs/openscan-design.md:583-686`) are **not** re-planned: each T row is executed
    as a sequence of atomic edits whose milestone gate is that row's existing verify command.

12. **Offline relevance sort keys and order (research 2).** Add to `Finding`: `confidence?: number`
    (0..1, from tool metadata when present), `corroboration: number` (number of raw findings/tools
    merged into this finding; default 1), `fixable?: boolean` (fixed version known from advisory
    data), `newSinceBaseline?: boolean` (true when absent from the previous completed run for the
    same target, false when present, absent when no baseline exists; produced by A2.7, which loads
    the most recent completed run for the same target and passes its fingerprint set into
    normalisation). `RawFinding` gains optional
    `confidence?` and `fixable?`. ONE documented order, `relevance`: severity (critical→info) →
    confidence (descending, absent last) → corroboration (descending) → fixable (true first) →
    newSinceBaseline (true first); ties keep fingerprint order. No composite score. CLI
    `--sort relevance|severity` (default `relevance`; `severity` preserves severity-then-id) and
    findings API `?sort=relevance|severity`; the glossary documents every key. FIRST explicitly calls
    multiplying EPSS by CVSS "score laundering" and EPSS/KEV are network enrichment, so both are
    deferred.

13. **Runner hardening (research 3).** Folded into A2's runner and evidence atomic tasks and tests:
    argv arrays only, never a shell (`shell: false`, `node:spawn` with an argv array); advertise `--`
    before a standalone `{target}` and use `--flag={target}` for flag-valued targets (adapter
    manifests updated per file in A1); validate every target path as an absolute realpath, walking
    with `lstat` and refusing symlinks that resolve outside the target root (CWE-59); per-plugin
    parse timeout (5 s) and JSON nesting depth cap (64) before parsing (CWE-1333); create evidence
    files with `O_CREAT|O_EXCL|O_NOFOLLOW` mode 0600 and write through the fd (CWE-367); reject a
    target path that is not absolute or contains NUL/newline. Document that Node's permission model
    is not a sandbox (`docs/plugins.md`, `docs/architecture.md`).

14. **Web transport hardening (research 4).** Every web response carries
    `Content-Security-Policy: default-src 'self'; object-src 'none'` and
    `X-Content-Type-Options: nosniff`. The UI/API stays **read-only**, so no CSRF token is needed;
    any future state-changing route must add a per-launch token (deferred until such a route
    exists).

15. **SARIF metadata (research 5).** `runs[0].tool.driver.informationUri` is the OpenScan
    repository URL `https://github.com/simonmak-ascent/openscan`, in addition to rule `helpUri` from
    each tool homepage and `runs[0].properties.tools`.

16. **Repository hygiene and README wording (research 6).** Add `SECURITY.md` (vulnerability
    reporting, ≤14-day response target), `CONTRIBUTING.md` (DCO sign-off, plugin-over-core rule),
    `THIRD-PARTY-NOTICES.md` (tool name, URL, SPDX id, and the statement that OpenScan invokes
    locally installed binaries and redistributes nothing). README wording guidance: "maps to OWASP
    Top 10:2025", never "certified" or "standard"; include a coverage matrix and a known-limitations
    section.

17. **PDF "What was not checked" (research 7).** The PDF carries a deterministic "What was not
    checked" section sourced from the trace and run metadata fields fixed in Decision 6: unavailable
    tools from `plugin-unavailable` events (`plugin` id + `data.hint`), and limits hit from `exec`
    (`data.timedOut`, `data.truncated`) and `parse` (`data.limit` = `timeout`, `depth-cap` or
    `output-cap`), with `run.json` `tools[]` naming declared tools; no "skipped tests" entry (no
    producer). When none, it prints "none". It sits on the final tool-inventory page so the
    page-count formula stays 4 + finding count.

Deferred, with reasons (no tasks): EPSS/KEV network enrichment (network enrichment; FIRST calls
EPSS×CVSS "score laundering"); CVSS vector storage (severity and fixable already carry the decision
value); SARIF taxonomy objects for CWE/OWASP (rule `helpUri` and `properties` give back-links
without taxonomy ceremony); OpenVEX/CycloneDX/SPDX export (no consumer in v1; JSON, SARIF and PDF are
bounded); SSVC decision field (not in the operator's sort keys); additional adapters — bandit,
gosec, njsscan, trufflehog, grype, syft, checkov, hadolint, kics, ZAP baseline (the adapter contract
is already documented; no new adapter in this delta); remote plugin registry/marketplace (hosted and
network scope, refused by v1 out-of-scope); per-launch token (UI is read-only; noted for any future
state-changing route); signed releases/OpenSSF Scorecard CI (no release pipeline in v1); `LICENSE`
choice (open question below); Opengrep adapter (noted in docs as a compatible alternative to
semgrep).

## Open questions

- **LICENSE choice (MIT vs Apache-2.0) — open, operator decision.** Evidence: the repository root
  has no `LICENSE` file today (root entries are `README.md:1`, `package.json:1-24`,
  `TASKS.md:1-3`, `tsconfig.json:1-17`); the licence strings in built-in manifests describe upstream
  tools, not this repository. Settled by the operator picking MIT or Apache-2.0; it blocks nothing
  in A1–A8 because `THIRD-PARTY-NOTICES.md` declares upstream tools and the delta ships without a
  repository LICENSE file.

## File-by-file change list

| path | change |
|---|---|
| `docs/openscan-v2-addendum.md` | new: this plan |
| `docs/openscan-design.md` | modify: add one pointer line at the top stating this addendum extends the design and supersedes the Plugin contract, FindingSchema and RunContext interface snippets where they differ (AGENTS.md requires the design doc and `src/core/plugin.ts` to stay in sync); no other edits |
| `src/core/plugin.ts` | modify: add `PluginLinks` interface; optional `links?` and `valueAdd?` on `PluginManifest`; optional `remediation?`, `confidence?` and `fixable?` on `RawFinding`; optional `trace?(event, data?)` on `RunContext` in A2.1, made required in A2.4 once the runner supplies it |
| `src/core/plugin.test.ts` | modify: extend type fixtures for `links`/`valueAdd`/`confidence`/`fixable`; add `trace: () => {}` to the `RunContext` object literal (lines 40-55) in A2.1 so `pnpm typecheck` stays clean |
| `src/core/schema.ts` | modify: Zod fields for `links` (https homepage/repository), `valueAdd` and additive validation; keep `PluginManifestSchema` discriminated on `kind` |
| `src/core/schema.test.ts` | modify: inline accept/reject cases for `links`, https homepage, `valueAdd` |
| `src/core/tools.ts` | new: `ToolInfo` (optional `homepage` and `valueAdd`), `buildToolInventory`, `resolveToolVersion` with 3 s version probe and manifest fallback |
| `src/core/tools.test.ts` | new: sorted inventory, probe used when present, fallback when binary absent, links/valueAdd carried, no spawn when absent, walk of built-in manifests asserting https homepage, adapter licenses and non-empty `valueAdd` |
| `src/core/trace.ts` | new: `TraceEvent`, `TraceWriter` (JSONL append mode 0600, 500-char cap), `readTrace` |
| `src/core/trace.test.ts` | new: event order, JSONL parse, file mode, plugin event naming, truncation, read round-trip |
| `src/core/glossary.ts` | new: `SEVERITY_RANK`, `atOrAbove`, `GLOSSARY`, `explainFinding`, `formatExplain`, documentation text for the relevance keys |
| `src/core/glossary.test.ts` | new: all five severities have plain meaning and next step, rank order, threshold behaviour, explain text, relevance keys documented |
| `src/core/relevance.ts` | new: `compareRelevance` / `sortFindings` implementing severity → confidence → corroboration → fixable → new (no composite score) |
| `src/core/relevance.test.ts` | new: each key in order, absent confidence last, ties stable, `severity` mode |
| `src/core/findings.ts` | modify: carry optional `remediation`, `confidence`, `fixable`; add `corroboration` (default 1, summed on dedupe) and `newSinceBaseline` plus a baseline-fingerprint helper |
| `src/core/findings.test.ts` | modify: remediation preserved/merged, confidence/fixable merge, corroboration count, baseline marker |
| `src/core/evidence.ts` | modify: `trace.jsonl` path in run dir; `run.json` records `target`, `tools[]` and `reportFormats[]`; secure evidence writer with `O_CREAT`, `O_EXCL`, `O_NOFOLLOW`, mode 0600 via fd |
| `src/core/evidence.test.ts` | new: secure writer refuses existing file and symlink, mode 0600, trace path, run metadata fields (`target`, `tools[]`, `reportFormats[]`) |
| `src/core/runner.ts` | modify: `TraceWriter` checkpoints with fixed data fields, `ctx.trace`; baseline fingerprint loading (A2.7); hardening: argv arrays no shell, `--` before standalone `{target}`, target realpath lstat symlink refusal, 5 s parse timeout, JSON depth cap 64 |
| `src/core/runner.test.ts` | modify: trace sequence and `exec`/`parse`/`plugin-unavailable` data fields, no raw stdout; baseline test proving a shared finding is not new; hardening tests for argument injection, symlink escape, parse timeout, depth cap, no shell |
| `src/core/report/overview.ts` | new: `buildOverview` (headline, counts, topActions, tools, explanation) |
| `src/core/report/overview.test.ts` | new: severity counts, unmapped count, top action ordering, empty run |
| `src/core/report/json.ts` | modify: add top-level `tools[]` (omitting absent optional fields) and `summary`; keep finding shape |
| `src/core/report/sarif.ts` | modify: `runs[0].tool.driver.informationUri` = OpenScan repo URL; rule `helpUri` from homepage; result `properties.tool`; `runs[0].properties.tools` |
| `src/core/report/report.test.ts` | new: JSON `tools[]`/`summary`; SARIF `informationUri`, `helpUri`, `properties.tool`, `runs[0].properties.tools` |
| `src/core/report/pdf.ts` | new: zero-dependency deterministic PDF 1.4 writer, uncompressed streams, page layout including "What was not checked" |
| `src/core/report/pdf.test.ts` | new: header, EOF, `/Type /Page` count formula, titles in stream, determinism, escaping, "What was not checked" section |
| `src/cli.ts` | modify: no-args guided start; `trace <runId>`; `--format pdf`; `--explain`; `--sort` accepting relevance or severity; `--fail-on <severity>` exit 2; wire inventory/glossary |
| `src/web/server.ts` | modify: CSP + nosniff on every response; add `/api/runs/:id/trace`, `/api/runs/:id/overview`, `/api/runs/:id/report.pdf` and findings `?sort=` under the existing guard |
| `src/web/server.test.ts` | modify: headers on every response; new routes; 403 without header; PDF content type/filename; `?sort=` accepting relevance or severity |
| `src/web/public/index.html` | modify: overview panel, sort control, timeline container, PDF download link, tool links |
| `src/web/public/app.js` | modify: fetch overview and trace, render timeline, sort selection, trigger PDF download |
| `src/web/public/style.css` | modify: timeline, overview, sort and report download styles |
| `plugins/semgrep/plugin.json` | modify: `links` per Decision 3 table, `valueAdd` incl. Semgrep Rules License caveat; safe argv (`--` before `{target}`) |
| `plugins/gitleaks/plugin.json` | modify: `links` per Decision 3 table, `valueAdd`; safe argv (`--source={target}`) |
| `plugins/trivy/plugin.json` | modify: `links` per Decision 3 table, `valueAdd`; safe argv (`--` before `{target}`) |
| `plugins/osv-scanner/plugin.json` | modify: `links` per Decision 3 table, `valueAdd`; safe argv (`--` before `{target}`) |
| `plugins/pnpm-audit/plugin.json` | modify: `links` per Decision 3 table, `valueAdd` (no target path argv) |
| `plugins/nuclei/plugin.json` | modify: `links` per Decision 3 table, `valueAdd`; safe argv (`-u={target}` for flag-valued target) |
| `plugins/lab/plugin.json` | modify: `links` (homepage/repository), `valueAdd` |
| `templates/plugin/plugin.json` | modify: show `links`, `valueAdd` |
| `templates/plugin/index.ts` | modify: call `ctx.trace(...)` and set a `remediation` on a raw finding |
| `templates/plugin/index.test.ts` | modify: if T18's fixture test constructs a `RunContext` object literal, add `trace: () => {}` to it |
| `templates/plugin/README.md` | modify: authoring checklist, links and trace notes |
| `README.md` | modify: three-command quick start, layman mermaid flowchart, plain severity glossary, PDF/`--explain`/`--fail-on`/`--sort`/trace pointers, value-add table, coverage matrix, known limitations, wording "maps to OWASP Top 10:2025" (never certified/standard), links to SECURITY/CONTRIBUTING |
| `docs/architecture.md` | modify: entry → config → registry → runner → tool → parse → normalise → report mermaid flowchart, trace checkpoint sequence diagram, "What OpenScan adds" per-tool table, report formats, Node permission model is not a sandbox |
| `docs/plugins.md` | modify: authoring checklist, worked example, `links`/`valueAdd`/`remediation`, `ctx.trace`, version probe, fixture test convention, semgrep Semgrep Rules License caveat with Opengrep alternative, Node permission model not a sandbox |
| `SECURITY.md` | new: vulnerability reporting path, ≤14-day response target |
| `CONTRIBUTING.md` | new: DCO sign-off, plugin-over-core rule |
| `THIRD-PARTY-NOTICES.md` | new: tool name, URL, SPDX id per built-in tool; statement that OpenScan invokes locally installed binaries and redistributes nothing |
| `AGENTS.md` | modify: update the "Status: mid-migration" section to name `docs/openscan-v2-addendum.md`, the atomic-task convention (atomic tasks with `depends on:` edges), the 58 atomic tasks, a pointer to `TASKS.md` for the current row state (`TASKS.md row 4.1`), and the corrected statement `no runtime module imports them`; do not restate facts owned by other files |
| `TASKS.md` | modify: at the start of A1 append rows 4.1–4.8 in a new work package (4.1 `**ready**`, 4.2–4.8 `**blocked by**` predecessor; flip each to `**done**` with gate output and promote its successor to `**ready**`); rows 3.1–3.8 unchanged |

## Test plan

| layer | tests | fixtures |
|---|---|---|
| schema | `links` optional, homepage must be `https://`, `valueAdd` non-empty, rejection cases | inline objects |
| tools | sorted inventory, version probe used, manifest fallback, absent binary never spawns, optional homepage/valueAdd omitted and rendered with fallback; built-in manifest walk asserts https homepage, adapter licenses, non-empty `valueAdd` | injected probe, temp manifest, built-in manifests |
| trace | checkpoint order per plugin, JSONL parses line by line, mode 0600, plugin call records event `plugin-checkpoint` with `data.name` `plugin:<name>`, 500-char cap, read round-trip | temp run dir |
| evidence | secure writer uses `O_CREAT`, `O_EXCL`, `O_NOFOLLOW`, mode 0600, writes via fd, refuses existing file and symlink; `run.json` `tools[]`; trace path | temp run dir |
| runner | trace events for success, timeout, missing binary (`plugin-unavailable` with `data.hint`), no stdout copied, `exec` carries `timedOut`/`truncated` and `parse` carries `limit`; baseline run passes fingerprints and a shared finding is not new; `--` before standalone target, equals-form target for flag args, no shell, symlink escaping target root refused by lstat walk, 5 s parse timeout, JSON depth cap 64 | fixture plugins, temp dirs, two run dirs |
| findings | remediation preserved and merged; confidence/fixable merge; corroboration count; baseline `newSinceBaseline` | synthetic raw findings |
| glossary | five severities covered, plain meaning and next step, `SEVERITY_RANK` order, `atOrAbove`, explain block text, relevance keys documented | inline findings |
| relevance | severity → confidence → corroboration → fixable → new order, absent confidence last, stable ties, `severity` mode, no composite score | inline findings |
| overview | severity and unmapped counts, top actions highest first, empty run | fixture report |
| reports | JSON `tools[]` and `summary`; SARIF `runs[0].tool.driver.informationUri`, `helpUri`, result `properties.tool`, `runs[0].properties.tools` | fixture findings + inventory |
| PDF | bytes start `%PDF-1.4`, end `%%EOF`; `/Type /Page` count equals 4 plus finding count for the fixture; every fixture title occurs in the uncompressed content stream; "What was not checked" lists an unavailable tool with its hint from `plugin-unavailable`, an `exec` `timedOut`/`truncated` limit and a `parse` `limit`, and prints "none" when empty; two renders byte-identical; `(` / `)` escaped; no wall-clock date | fixture findings, two tools, trace with one unavailable plugin and limit events |
| CLI | no-args exits 0 with the three guided commands (`scan --target`, `trace`, `serve`); `trace <runId> --json` returns events; `--explain` prints "Next step"; `--sort relevance` and `--sort severity` both run; `--fail-on high` exits 2 on lab, `--fail-on critical` exits 0; `--format pdf` writes a file starting `%PDF-1.4` | lab target |
| web | every response carries CSP and nosniff headers; new routes return 403 without `x-openscan-request: 1`; `report.pdf` returns `application/pdf` and starts `%PDF-1.4`; `trace` and `overview` return JSON; findings `?sort=` accepts relevance and severity and rejects anything else | ephemeral server, fixture run |
| docs | presence and wording check for README (flowchart, coverage matrix, known limitations, "maps to OWASP Top 10:2025"), architecture sequence diagram and checkpoints, plugins checklist/worked example/Opengrep, SECURITY/CONTRIBUTING/THIRD-PARTY-NOTICES | files on disk |
| E2E | lab + pnpm-audit scan in JSON, SARIF and PDF; `run.json` has `tools[]`; `trace.jsonl` has start and end | lab target |

No test requires network access; adapter integration tests stay opt-in and skipped when a binary is
absent.

## Verification commands

Run after the v1 gate (T21) is green:

```bash
pnpm test && pnpm typecheck
node src/cli.ts
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --sort relevance --explain --output /tmp/openscan-v2.json
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format pdf --output /tmp/openscan-v2.pdf
node -e "const b=require('fs').readFileSync('/tmp/openscan-v2.pdf','latin1'); process.exit(b.startsWith('%PDF-1.4') && b.includes('%%EOF') ? 0 : 1)"
node src/cli.ts trace "$(ls .openscan/runs | tail -1)" --json
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-v2.json --fail-on high; test $? -eq 2
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-v2.json --fail-on critical; test $? -eq 0
pnpm exec vitest run src/core src/web
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| malformed PDF (bad xref, wrong page count) | structural test pins header, EOF and `/Type /Page` count; uncompressed streams keep defects visible | revert the A5.1–A5.3 commits; JSON and SARIF remain the canonical outputs |
| required `RunContext.trace` breaks a plugin's TypeScript | no third-party plugins exist yet; template and `docs/plugins.md` updated in the same delta | revert the A2.1 commit, or make `trace` optional in a follow-up if an external plugin appears |
| trace file grows on large runs | one line per event, 500-char data cap, no stdout copied; existing run retention pruning bounds disk | revert A2.2–A2.4; delete generated `.openscan` output and re-run (generated data only) |
| PDF leaks secrets from finding messages | PDF prints only normalised findings (already redacted by adapters) and evidence paths, never evidence contents | revert A5 or disable the `pdf` format branch |
| tool licence or homepage strings wrong | display-only manifest strings verified against the 2026-12-14 research pass; tools test requires https | edit the manifest `links` field; no code change |
| web routes reachable cross-site | loopback bind, `x-openscan-request: 1` guard, CSP and nosniff on every response; test asserts 403 without header | revert the route commit in `src/web/server.ts` |
| runner hardening breaks an adapter's argv | per-adapter manifest edits in A1.3–A1.9 carry the safe forms; integration tests pin real binaries and stay skipped when absent | revert the A2.5 runner commit and the adapter manifest commit independently |
| CSP blocks an inline script in the UI | UI scripts live only in `src/web/public/app.js`; CSP is `default-src 'self'`; server test asserts both headers | revert the A3.1 header commit |
| v1 created different filenames under the web UI directory | executor maps the three named public files to whatever v1 T17 actually created before editing | restore the v1 web files from git (`git revert` the A3–A5 public edits) |

## Tasks

Execute milestones A1–A8 in order after v1 T21; each milestone maps to a `TASKS.md` row (Decision 10). When a milestone's gate passes, mark its row `**done**` with the gate output and change its successor from `**blocked by <row>**` to `**ready**`. The approved v1 rows T1–T21 (`docs/openscan-design.md:583-686`) are not re-planned: each T row is executed as a sequence of atomic edits whose milestone gate is that row's existing verify command.

**Atomicity definition.** An atomic task has ONE verifiable outcome, touches one file or one source+test pair, and names: id, `depends on:` edges (ids only), `files:`, `est:` (minutes) with a one-line sizing rationale, objective checkable acceptance criteria, and a single `verify:` command that can fail. **Sizing rule:** under 15 minutes means one edit unit an agent can complete and verify in a single step — at most one source file plus its test file, one focused verify command, no dependency installs, no network. A task needing more than that is split until each piece is under 15 minutes; a task whose verify needs a full suite instead of one focused command is too big. Known split points made separate atomic tasks: the PDF writer (A5.1–A5.3), the web routes and headers (A3.1–A3.2, A4.6–A4.7, A5.5), trace integration (A2.1–A2.6) and the seven manifests (A1.3–A1.9, one per manifest). The sole task whose verify is the full milestone gate is A8.1 (row 4.8), by definition; every other task has one focused verify command. No atomic task is destructive: every one is additive and undone by `git revert` of its commit, so no `rollback:` line is required; the Risks and rollback table covers whole-change recovery.

**Traceability: milestones A1–A8 and `TASKS.md` rows 4.1–4.8 → atomic tasks (58 atomic tasks).**

| milestone | TASKS row | atomic task ids | milestone gate |
|---|---|---|---|
| A1 | 4.1 | A1.1–A1.12 | `pnpm exec vitest run src/core/schema.test.ts src/core/tools.test.ts src/core/findings.test.ts src/core/plugin.test.ts && pnpm typecheck` |
| A2 | 4.2 | A2.1–A2.7 | `pnpm exec vitest run src/core/trace.test.ts src/core/runner.test.ts src/core/evidence.test.ts src/core/plugin.test.ts && pnpm typecheck` |
| A3 | 4.3 | A3.1–A3.6 | `pnpm exec vitest run src/web/server.test.ts` and the CLI trace check |
| A4 | 4.4 | A4.1–A4.10 | `pnpm exec vitest run src/core/glossary.test.ts src/core/relevance.test.ts src/core/report/overview.test.ts src/web/server.test.ts` and the CLI checks |
| A5 | 4.5 | A5.1–A5.8 | `pnpm exec vitest run src/core/report/pdf.test.ts src/web/server.test.ts` and the CLI PDF check |
| A6 | 4.6 | A6.1–A6.3 | `pnpm exec vitest run src/core/report/report.test.ts` and the fail-on checks |
| A7 | 4.7 | A7.1–A7.11 | the docs presence check |
| A8 | 4.8 | A8.1 | `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` |

Every atomic task has id, depends on, files, est, acceptance and verify (rollback only if destructive; none are).

**Dependency table (all atomic tasks; the graph is acyclic — every edge runs to a strictly lower id except the same-milestone doc/test ordering checked above, and no cycle exists).**

| id | depends on |
|---|---|
| A1.1 | none |
| A1.2 | A1.1 |
| A1.3 | A1.1, A1.2 |
| A1.4 | A1.1, A1.2 |
| A1.5 | A1.1, A1.2 |
| A1.6 | A1.1, A1.2 |
| A1.7 | A1.1, A1.2 |
| A1.8 | A1.1, A1.2 |
| A1.9 | A1.1, A1.2 |
| A1.10 | A1.1 |
| A1.11 | A1.1, A1.3, A1.4, A1.5, A1.6, A1.7, A1.8, A1.9 |
| A1.12 | none |
| A2.1 | A1.1 |
| A2.2 | none |
| A2.3 | A1.11, A2.2 |
| A2.4 | A2.1, A2.2, A2.3, A1.11 |
| A2.5 | A2.4 |
| A2.6 | A2.4 |
| A2.7 | A1.10, A2.3, A2.5 |
| A3.1 | none |
| A3.2 | A3.1, A2.2, A2.3 |
| A3.3 | A2.4 |
| A3.4 | none |
| A3.5 | A3.2, A3.4 |
| A3.6 | A3.4 |
| A4.1 | A1.1 |
| A4.2 | A1.10, A4.1 |
| A4.3 | A1.10, A1.11, A4.1 |
| A4.4 | A3.3, A4.1, A4.3 |
| A4.5 | A4.4, A4.2 |
| A4.6 | A3.2, A4.3 |
| A4.7 | A4.6, A4.2 |
| A4.8 | A3.4, A4.6 |
| A4.9 | A3.5, A4.6, A4.7, A4.8 |
| A4.10 | A3.6, A4.8 |
| A5.1 | none |
| A5.2 | A5.1, A4.1, A4.2, A4.3, A1.11 |
| A5.3 | A5.2, A2.2, A2.3, A2.4 |
| A5.4 | A4.5, A5.3 |
| A5.5 | A4.7, A5.3 |
| A5.6 | A4.8 |
| A5.7 | A4.9, A5.5, A5.6 |
| A5.8 | A4.10, A5.6 |
| A6.1 | A4.3, A1.11 |
| A6.2 | A6.1 |
| A6.3 | A5.4, A4.1 |
| A7.1 | A6.3, A7.8, A7.9, A7.10 |
| A7.2 | A6.3 |
| A7.3 | A6.3 |
| A7.4 | none |
| A7.5 | A1.2 |
| A7.6 | A2.1 |
| A7.7 | A7.5, A2.1 |
| A7.8 | none |
| A7.9 | none |
| A7.10 | A1.3, A1.4, A1.5, A1.6, A1.7, A1.8 |
| A7.11 | A6.3, A1.12 |
| A8.1 | A1.12, A2.5, A2.6, A2.7, A5.7, A5.8, A6.2, A7.1, A7.2, A7.3, A7.4, A7.5, A7.6, A7.7, A7.8, A7.9, A7.10, A7.11 |

**Atomic tasks**

1. **A1.1 · Plugin manifest fields and raw finding keys.** depends on: none. files: `src/core/plugin.ts`, `src/core/plugin.test.ts`. est: 5-10 min — one source+test pair, one typecheck, no installs/network. acceptance: `PluginLinks` interface and optional `links`/`valueAdd` on `PluginManifest`, optional `remediation`/`confidence`/`fixable` on `RawFinding` compile and are exercised by the type fixture. verify: `pnpm typecheck`
2. **A1.2 · Manifest Zod validation.** depends on: A1.1. files: `src/core/schema.ts`, `src/core/schema.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: `links` (https homepage/repository), `links.license`, `valueAdd` are optional and validated; rejection fixtures fail. verify: `pnpm exec vitest run src/core/schema.test.ts`
3. **A1.3 · Semgrep manifest metadata and safe argv.** depends on: A1.1, A1.2. files: `plugins/semgrep/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: `links.homepage` is `https://semgrep.dev`, `links.license` is `LGPL-2.1-only`, `links.repository` is `https://github.com/semgrep/semgrep`, keeps its existing `install` object, `valueAdd` names the Semgrep Rules License caveat, argv puts `--` before `{target}`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/semgrep/plugin.json','utf8'));const argv=m.command.argv;const d=argv.indexOf('--');process.exit(m.links.homepage==='https://semgrep.dev'&&m.links.license==='LGPL-2.1-only'&&m.links.repository==='https://github.com/semgrep/semgrep'&&m.valueAdd.includes('Rules License')&&m.install&&m.install.hint&&d>0&&argv[d+1]==='{target}'?0:1)"`
4. **A1.4 · Gitleaks manifest metadata and safe argv.** depends on: A1.1, A1.2. files: `plugins/gitleaks/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://gitleaks.io`, license `MIT`, `links.repository` is `https://github.com/gitleaks/gitleaks`, keeps its existing `install` object, `valueAdd` non-empty, argv uses `--source={target}`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/gitleaks/plugin.json','utf8'));process.exit(m.links.homepage==='https://gitleaks.io'&&m.links.license==='MIT'&&m.links.repository==='https://github.com/gitleaks/gitleaks'&&m.valueAdd.length>0&&m.install&&m.install.hint&&m.command.argv.some(a=>a.includes('--source={target}'))?0:1)"`
5. **A1.5 · Trivy manifest metadata and safe argv.** depends on: A1.1, A1.2. files: `plugins/trivy/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://trivy.dev`, license `Apache-2.0`, `links.repository` is `https://github.com/aquasecurity/trivy`, keeps its existing `install` object, `valueAdd` non-empty, argv puts `--` before `{target}`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/trivy/plugin.json','utf8'));const a=m.command.argv,d=a.indexOf('--');process.exit(m.links.homepage==='https://trivy.dev'&&m.links.license==='Apache-2.0'&&m.links.repository==='https://github.com/aquasecurity/trivy'&&m.valueAdd.length>0&&m.install&&m.install.hint&&d>0&&a[d+1]==='{target}'?0:1)"`
6. **A1.6 · OSV-Scanner manifest metadata and safe argv.** depends on: A1.1, A1.2. files: `plugins/osv-scanner/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://google.github.io/osv-scanner/`, license `Apache-2.0`, `links.repository` is `https://github.com/google/osv-scanner`, keeps its existing `install` object, `valueAdd` non-empty, argv puts `--` before `{target}`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/osv-scanner/plugin.json','utf8'));const a=m.command.argv,d=a.indexOf('--');process.exit(m.links.homepage==='https://google.github.io/osv-scanner/'&&m.links.license==='Apache-2.0'&&m.links.repository==='https://github.com/google/osv-scanner'&&m.valueAdd.length>0&&m.install&&m.install.hint&&d>0&&a[d+1]==='{target}'?0:1)"`
7. **A1.7 · pnpm-audit manifest metadata.** depends on: A1.1, A1.2. files: `plugins/pnpm-audit/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://pnpm.io/cli/audit`, license `MIT`, `links.repository` is `https://github.com/pnpm/pnpm`, keeps its existing `install` object, `valueAdd` non-empty. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/pnpm-audit/plugin.json','utf8'));process.exit(m.links.homepage==='https://pnpm.io/cli/audit'&&m.links.license==='MIT'&&m.links.repository==='https://github.com/pnpm/pnpm'&&m.valueAdd.length>0&&m.install&&m.install.hint?0:1)"`
8. **A1.8 · Nuclei manifest metadata and safe argv.** depends on: A1.1, A1.2. files: `plugins/nuclei/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://docs.projectdiscovery.io/opensource/nuclei/overview`, license `MIT`, `links.repository` is `https://github.com/projectdiscovery/nuclei`, keeps its existing `install` object, `valueAdd` non-empty, argv uses the flag-valued safe form `-u={target}`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/nuclei/plugin.json','utf8'));process.exit(m.links.homepage==='https://docs.projectdiscovery.io/opensource/nuclei/overview'&&m.links.license==='MIT'&&m.links.repository==='https://github.com/projectdiscovery/nuclei'&&m.valueAdd.length>0&&m.install&&m.install.hint&&m.command.argv.some(a=>a.includes('-u={target}'))?0:1)"`
9. **A1.9 · Lab manifest metadata.** depends on: A1.1, A1.2. files: `plugins/lab/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: homepage `https://github.com/simonmak-ascent/openscan`, `links.repository` same URL, no `links.license`, keeps its existing `install` object, `valueAdd` non-empty. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('plugins/lab/plugin.json','utf8'));process.exit(m.links.homepage==='https://github.com/simonmak-ascent/openscan'&&m.links.repository==='https://github.com/simonmak-ascent/openscan'&&!m.links.license&&m.valueAdd.length>0&&m.install&&m.install.hint?0:1)"`
10. **A1.10 · Finding relevance keys and normalisation.** depends on: A1.1. files: `src/core/findings.ts`, `src/core/findings.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: remediation, confidence, fixable preserved and merged; corroboration defaults 1 and sums on dedupe; `newSinceBaseline` set from a baseline fingerprint set. verify: `pnpm exec vitest run src/core/findings.test.ts`
11. **A1.11 · Tool inventory and built-in manifest walk.** depends on: A1.1, A1.3, A1.4, A1.5, A1.6, A1.7, A1.8, A1.9. files: `src/core/tools.ts`, `src/core/tools.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: sorted inventory, optional homepage/valueAdd fallbacks, version probe fallback without spawning when absent, built-in manifest walk asserts https homepage, adapter licenses and non-empty `valueAdd`. verify: `pnpm exec vitest run src/core/tools.test.ts`
12. **A1.12 · Append TASKS rows 4.1–4.8.** depends on: none. files: `TASKS.md`. est: 5 min — one markdown file, one node check, no installs/network. acceptance: new work package appended with 4.1 `**ready**` and 4.2–4.8 `**blocked by**` predecessor; rows 3.1–3.8 unchanged. verify: `node -e "const t=require('fs').readFileSync('TASKS.md','utf8');const ids=['3.1','3.2','3.3','3.4','3.5','3.6','3.7','3.8','4.1','4.2','4.3','4.4','4.5','4.6','4.7','4.8'];process.exit(ids.every(r=>t.includes('| '+r+' |'))&&t.includes('**ready**')&&t.includes('**blocked by 4.1**')&&t.includes('**blocked by 4.7**')?0:1)"`
13. **A2.1 · Optional RunContext trace hook.** depends on: A1.1. files: `src/core/plugin.ts`, `src/core/plugin.test.ts`. est: 5-10 min — one source+test pair, one typecheck, no installs/network. acceptance: optional `trace?(event, data?)` on `RunContext`; plugin.test fixture literal gets `trace: () => {}`; v1 runner literal still compiles; typecheck clean. verify: `pnpm typecheck`
14. **A2.2 · Trace writer and reader.** depends on: none. files: `src/core/trace.ts`, `src/core/trace.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: `TraceEvent` union, JSONL append mode 0600, 500-char cap, `plugin-checkpoint` with `data.name` `plugin:<name>`, `readTrace` round-trip. verify: `pnpm exec vitest run src/core/trace.test.ts`
15. **A2.3 · Secure evidence writes and run metadata.** depends on: A1.11, A2.2. files: `src/core/evidence.ts`, `src/core/evidence.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: evidence writer uses `O_CREAT`, `O_EXCL`, `O_NOFOLLOW` mode 0600 and writes via fd; trace path; `run.json` records `target`, `tools[]` and `reportFormats[]`. verify: `pnpm exec vitest run src/core/evidence.test.ts`
16. **A2.4 · Runner trace checkpoints and required hook.** depends on: A2.1, A2.2, A2.3, A1.11. files: `src/core/plugin.ts`, `src/core/runner.ts`, `src/core/runner.test.ts`. est: 10-14 min — one source file plus its test and the one-line trace type flip, one focused vitest, no installs/network. acceptance: `trace` becomes required on `RunContext` once the runner supplies it; runner emits `run-start`, per-plugin `plugin-start`, `preflight`, `plugin-unavailable` with `data.hint`, `exec` with `data.code`/`timedOut`/`truncated`/`durationMs`, `parse` with `data.parser`/`limit?` (`timeout`, `depth-cap`, `output-cap`), `normalise`, `dedupe`, `report`, `run-end`; `ctx.trace` maps to `plugin-checkpoint`; no raw stdout in trace. verify: `pnpm exec vitest run src/core/runner.test.ts`
17. **A2.5 · Runner hardening.** depends on: A2.4. files: `src/core/runner.ts`, `src/core/runner.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: argv arrays never a shell; `--` before standalone `{target}`; lstat walk refuses symlinks resolving outside target root; 5 s parse timeout; JSON depth cap 64; hostile target names rejected. verify: `pnpm exec vitest run src/core/runner.test.ts`
18. **A2.6 · Template fixture trace field.** depends on: A2.4. files: `templates/plugin/index.test.ts`. est: 5 min — one test file, one typecheck, no installs/network. acceptance: if T18's fixture test builds a `RunContext` literal it has `trace: () => {}`; typecheck clean. verify: `pnpm typecheck`
19. **A2.7 · Baseline fingerprints.** depends on: A1.10, A2.3, A2.5. files: `src/core/runner.ts`, `src/core/runner.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: runner loads the most recent completed run for the same target and passes its fingerprint set into normalisation; test proves a shared finding is marked not new (`newSinceBaseline: false`) and an absent one is new (`true`). verify: `pnpm exec vitest run src/core/runner.test.ts`
20. **A3.1 · Web security headers.** depends on: none. files: `src/web/server.ts`, `src/web/server.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: every response carries `Content-Security-Policy: default-src 'self'; object-src 'none'` and `X-Content-Type-Options: nosniff`; read-only comment; test passes. verify: `pnpm exec vitest run src/web/server.test.ts`
21. **A3.2 · Web trace route.** depends on: A3.1, A2.2, A2.3. files: `src/web/server.ts`, `src/web/server.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: `GET /api/runs/:id/trace` returns events under the existing guard, 403 without header; test passes. verify: `pnpm exec vitest run src/web/server.test.ts`
22. **A3.3 · CLI trace view.** depends on: A2.4. files: `src/cli.ts`. est: 10-14 min — one source file, one CLI verify, no installs/network. acceptance: `trace <runId> [--json]` prints `seq | at | event | plugin | summary`, exits 1 for unknown run. verify: `node -e "const {execFileSync,spawnSync}=require('child_process'),fs=require('fs');execFileSync(process.execPath,['src/cli.ts','scan','--target','targets/owasp-lab','--plugin','lab','--format','json','--output','/tmp/openscan-a3.json']);const id=fs.readdirSync('.openscan/runs').sort().pop();const out=execFileSync(process.execPath,['src/cli.ts','trace',id],{encoding:'utf8'});const bad=spawnSync(process.execPath,['src/cli.ts','trace','no-such-run']).status;const cols=['seq','at','event','plugin','summary'].every(c=>out.includes(c));process.exit(cols&&bad===1?0:1)"`
23. **A3.4 · UI timeline container.** depends on: none. files: `src/web/public/index.html`. est: 5 min — one HTML file, one node substring check, no installs/network. acceptance: page contains `id="timeline"` and loads `src/web/public/app.js` and `src/web/public/style.css`. verify: `node -e "const s=require('fs').readFileSync('src/web/public/index.html','utf8');process.exit(s.includes('timeline')&&s.includes('app.js')&&s.includes('style.css')?0:1)"`
24. **A3.5 · UI timeline renderer.** depends on: A3.2, A3.4. files: `src/web/public/app.js`. est: 5-10 min — one JS file, one node substring check, no installs/network. acceptance: fetches `/api/runs/:id/trace` with `x-openscan-request: 1` and renders events into the timeline. verify: `node -e "const s=require('fs').readFileSync('src/web/public/app.js','utf8');process.exit(s.includes('/trace')&&s.includes('timeline')&&s.includes('x-openscan-request')?0:1)"`
25. **A3.6 · UI timeline styles.** depends on: A3.4. files: `src/web/public/style.css`. est: 5 min — one CSS file, one node substring check, no installs/network. acceptance: `.timeline` styles exist. verify: `node -e "const s=require('fs').readFileSync('src/web/public/style.css','utf8');process.exit(s.includes('.timeline')?0:1)"`
26. **A4.1 · Plain-language glossary.** depends on: A1.1. files: `src/core/glossary.ts`, `src/core/glossary.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: `SEVERITY_RANK`, `atOrAbove`, `GLOSSARY` for all five severities, `explainFinding`, `formatExplain`, relevance keys documented. verify: `pnpm exec vitest run src/core/glossary.test.ts`
27. **A4.2 · Relevance comparator.** depends on: A1.10, A4.1. files: `src/core/relevance.ts`, `src/core/relevance.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: single documented order severity → confidence → corroboration → fixable → new, absent confidence last, stable ties, no composite score. verify: `pnpm exec vitest run src/core/relevance.test.ts`
28. **A4.3 · Overview builder.** depends on: A1.10, A1.11, A4.1. files: `src/core/report/overview.ts`, `src/core/report/overview.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: `buildOverview` returns headline, severity/unmapped counts, top three actions, tools, explanation; empty run handled. verify: `pnpm exec vitest run src/core/report/overview.test.ts`
29. **A4.4 · CLI guided start and `--explain`.** depends on: A3.3, A4.1, A4.3. files: `src/cli.ts`. est: 10-14 min — one source file, one focused CLI verify, no installs/network. acceptance: no-args prints the three guided commands and exits 0; `--explain` prints "What this means"/"Next step" while `--output` still writes the file. verify: `node -e "const {execFileSync}=require('child_process'),fs=require('fs');const g=execFileSync(process.execPath,['src/cli.ts'],{encoding:'utf8'});const e=execFileSync(process.execPath,['src/cli.ts','scan','--target','targets/owasp-lab','--plugin','lab','--format','json','--explain','--output','/tmp/openscan-a4.json'],{encoding:'utf8'});process.exit(g.includes('scan --target')&&g.includes('trace')&&g.includes('serve')&&e.includes('What this means')&&e.includes('Next step')&&fs.existsSync('/tmp/openscan-a4.json')?0:1)"`
30. **A4.5 · CLI `--sort`.** depends on: A4.4, A4.2. files: `src/cli.ts`. est: 5-10 min — one source file, one CLI verify, no installs/network. acceptance: `--sort relevance` (default) and `--sort severity` accepted; unknown value rejected. verify: `node -e "const {spawnSync}=require('child_process'),fs=require('fs');const run=(n,...x)=>spawnSync(process.execPath,['src/cli.ts','scan','--target','targets/owasp-lab','--plugin','lab','--format','json','--output','/tmp/openscan-'+n+'.json',...x]).status;const ok=run('def')===0&&run('rel','--sort','relevance')===0&&run('sev','--sort','severity')===0&&run('bogus','--sort','bogus')!==0;const ids=f=>JSON.parse(fs.readFileSync('/tmp/openscan-'+f+'.json','utf8')).findings.map(x=>x.id).join();process.exit(ok&&ids('def')===ids('rel')?0:1)"`
31. **A4.6 · Web overview route.** depends on: A3.2, A4.3. files: `src/web/server.ts`, `src/web/server.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: `GET /api/runs/:id/overview` returns overview JSON under the existing guard; test passes. verify: `pnpm exec vitest run src/web/server.test.ts`
32. **A4.7 · Findings API `?sort=`.** depends on: A4.6, A4.2. files: `src/web/server.ts`, `src/web/server.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: findings endpoint accepts `sort=relevance` or `sort=severity`, rejects anything else. verify: `pnpm exec vitest run src/web/server.test.ts`
33. **A4.8 · UI overview panel and sort control.** depends on: A3.4, A4.6. files: `src/web/public/index.html`. est: 5 min — one HTML file, one node substring check, no installs/network. acceptance: overview panel and sort `<select>` (`relevance`, `severity`) present. verify: `node -e "const s=require('fs').readFileSync('src/web/public/index.html','utf8');process.exit(s.includes('overview')&&s.includes('relevance')&&s.includes('severity')?0:1)"`
34. **A4.9 · UI overview and sort renderer.** depends on: A3.5, A4.6, A4.7, A4.8. files: `src/web/public/app.js`. est: 5-10 min — one JS file, one node substring check, no installs/network. acceptance: fetches `/overview`, renders headline and top actions, sends `?sort=` on sort change. verify: `node -e "const s=require('fs').readFileSync('src/web/public/app.js','utf8');process.exit(s.includes('/overview')&&s.includes('sort=')?0:1)"`
35. **A4.10 · UI overview styles.** depends on: A3.6, A4.8. files: `src/web/public/style.css`. est: 5 min — one CSS file, one node substring check, no installs/network. acceptance: `.overview` styles exist. verify: `node -e "const s=require('fs').readFileSync('src/web/public/style.css','utf8');process.exit(s.includes('.overview')?0:1)"`
36. **A5.1 · PDF writer core.** depends on: none. files: `src/core/report/pdf.ts`, `src/core/report/pdf.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: PDF 1.4 object model, xref, 92-column 9 pt wrapping, escaping, deterministic clock; test asserts header, `%%EOF`, page count, escaping, byte-identical repeat. verify: `pnpm exec vitest run src/core/report/pdf.test.ts`
37. **A5.2 · PDF report layout.** depends on: A5.1, A4.1, A4.2, A4.3, A1.11. files: `src/core/report/pdf.ts`, `src/core/report/pdf.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: cover, executive summary, OWASP table, per-finding pages, tool inventory; titles in uncompressed stream; page count 4 + findings for fixture. verify: `pnpm exec vitest run src/core/report/pdf.test.ts`
38. **A5.3 · PDF "What was not checked".** depends on: A5.2, A2.2, A2.3, A2.4. files: `src/core/report/pdf.ts`, `src/core/report/pdf.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: section lists unavailable tools (`plugin-unavailable` + `data.hint`) and limits hit (`exec.data.timedOut`/`truncated`, `parse.data.limit` of `timeout`/`depth-cap`/`output-cap`) from trace and run metadata in deterministic order, prints "none" when empty. verify: `pnpm exec vitest run src/core/report/pdf.test.ts`
39. **A5.4 · CLI `--format pdf`.** depends on: A4.5, A5.3. files: `src/cli.ts`. est: 5-10 min — one source file, one CLI verify, no installs/network. acceptance: both invocations run from the repository root (the CLI resolves config, `pluginDirs` and the run store from the source root); writes a PDF starting `%PDF-1.4` to `--output` when given and defaults to `openscan-<runId>.pdf` in the working directory when omitted. verify: `node -e "const fs=require('fs'),{spawnSync}=require('child_process');const root=process.cwd(),d='/tmp/openscan-a5';fs.rmSync(d,{recursive:true,force:true});fs.mkdirSync(d,{recursive:true});const base=[root+'/src/cli.ts','scan','--target',root+'/targets/owasp-lab','--plugin','lab','--format','pdf'];const before=new Set(fs.readdirSync(root));const a=spawnSync(process.execPath,base).status;const f=fs.readdirSync(root).find(x=>/^openscan-.*\.pdf$/.test(x)&&!before.has(x));const b=spawnSync(process.execPath,[...base,'--output',d+'/explicit.pdf']).status;const ok=a===0&&b===0&&f&&fs.readFileSync(root+'/'+f,'latin1').startsWith('%PDF-1.4')&&fs.readFileSync(d+'/explicit.pdf','latin1').startsWith('%PDF-1.4');if(f)fs.unlinkSync(root+'/'+f);process.exit(ok?0:1)"`
40. **A5.5 · Web PDF route.** depends on: A4.7, A5.3. files: `src/web/server.ts`, `src/web/server.test.ts`. est: 5-10 min — one source+test pair, one focused vitest, no installs/network. acceptance: `GET /api/runs/:id/report.pdf` returns `application/pdf` with attachment filename under the guard, 403 without header. verify: `pnpm exec vitest run src/web/server.test.ts`
41. **A5.6 · UI PDF link.** depends on: A4.8. files: `src/web/public/index.html`. est: 5 min — one HTML file, one node substring check, no installs/network. acceptance: page has a link to `report.pdf`. verify: `node -e "const s=require('fs').readFileSync('src/web/public/index.html','utf8');process.exit(s.includes('report.pdf')?0:1)"`
42. **A5.7 · UI PDF downloader.** depends on: A4.9, A5.5, A5.6. files: `src/web/public/app.js`. est: 5-10 min — one JS file, one node substring check, no installs/network. acceptance: clicking download fetches `/report.pdf` with `x-openscan-request: 1`. verify: `node -e "const s=require('fs').readFileSync('src/web/public/app.js','utf8');process.exit(s.includes('report.pdf')&&s.includes('x-openscan-request')?0:1)"`
43. **A5.8 · UI PDF download styles.** depends on: A4.10, A5.6. files: `src/web/public/style.css`. est: 5 min — one CSS file, one node substring check, no installs/network. acceptance: download button styles exist. verify: `node -e "const s=require('fs').readFileSync('src/web/public/style.css','utf8');process.exit(s.includes('download')?0:1)"`
44. **A6.1 · JSON report tools and summary.** depends on: A4.3, A1.11. files: `src/core/report/json.ts`, `src/core/report/report.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: top-level `tools[]` (optional fields omitted) and `summary` from `buildOverview`. verify: `pnpm exec vitest run src/core/report/report.test.ts`
45. **A6.2 · SARIF metadata.** depends on: A6.1. files: `src/core/report/sarif.ts`, `src/core/report/report.test.ts`. est: 10-14 min — one source+test pair, one focused vitest, no installs/network. acceptance: `runs[0].tool.driver.informationUri` is the OpenScan repo URL; rule `helpUri`, result `properties.tool`, `runs[0].properties.tools`. verify: `pnpm exec vitest run src/core/report/report.test.ts`
46. **A6.3 · CLI `--fail-on`.** depends on: A5.4, A4.1. files: `src/cli.ts`. est: 5-10 min — one source file, one focused CLI verify, no installs/network. acceptance: exit 2 at/above threshold, 0 below, 1 on usage/run errors. verify: `node -e "const {spawnSync}=require('child_process');const run=s=>spawnSync(process.execPath,['src/cli.ts','scan','--target','targets/owasp-lab','--plugin','lab','--format','json','--output','/tmp/openscan-a6.json','--fail-on',s]).status;process.exit(run('critical')===0&&run('high')===2?0:1)"`
47. **A7.1 · README delta.** depends on: A6.3, A7.8, A7.9, A7.10. files: `README.md`. est: 10-14 min — one markdown file, one node check, no installs/network. acceptance: three-command quick start, layman flowchart, glossary, pointers, value-add table, coverage matrix, known limitations, wording "maps to OWASP Top 10:2025" (never certified/standard), links SECURITY/CONTRIBUTING. verify: `node -e "const r=require('fs').readFileSync('README.md','utf8');const ok=['flowchart','Coverage matrix','Known limitations','maps to OWASP Top 10:2025','--sort','--explain','--fail-on','SECURITY.md','CONTRIBUTING.md'].every(s=>r.includes(s));process.exit(ok?0:1)"`
48. **A7.2 · Architecture docs delta.** depends on: A6.3. files: `docs/architecture.md`. est: 10-14 min — one markdown file, one node check, no installs/network. acceptance: pipeline flowchart, trace sequence diagram naming `plugin-unavailable` and `run-end`, "What OpenScan adds" table, report formats, Node permission model not a sandbox. verify: `node -e "const a=require('fs').readFileSync('docs/architecture.md','utf8');const ok=['flowchart','sequenceDiagram','plugin-unavailable','run-end','What OpenScan adds','not a sandbox'].every(s=>a.includes(s));process.exit(ok?0:1)"`
49. **A7.3 · Plugins authoring docs delta.** depends on: A6.3. files: `docs/plugins.md`. est: 10-14 min — one markdown file, one node check, no installs/network. acceptance: Authoring checklist, Worked example, `links`/`valueAdd`/`remediation`, `ctx.trace`, version probe, semgrep Semgrep Rules License caveat, Opengrep alternative, Node permission model not a sandbox. verify: `node -e "const p=require('fs').readFileSync('docs/plugins.md','utf8');const ok=['Authoring checklist','Worked example','links','valueAdd','remediation','ctx.trace','version probe','Semgrep Rules License','Opengrep','not a sandbox'].every(s=>p.includes(s));process.exit(ok?0:1)"`
50. **A7.4 · Design doc pointer line.** depends on: none. files: `docs/openscan-design.md`. est: 5 min — one Markdown file, one node check, no installs/network. acceptance: one top pointer line says the addendum extends the design and supersedes Plugin contract, FindingSchema and RunContext snippets where they differ. verify: `node -e "const d=require('fs').readFileSync('docs/openscan-design.md','utf8');const ok=['addendum','supersede','FindingSchema','RunContext'].every(s=>d.includes(s));process.exit(ok?0:1)"`
51. **A7.5 · Template manifest links.** depends on: A1.2. files: `templates/plugin/plugin.json`. est: 5 min — one JSON file, one node check, no installs/network. acceptance: template manifest shows `links` and `valueAdd`. verify: `node -e "const m=JSON.parse(require('fs').readFileSync('templates/plugin/plugin.json','utf8'));process.exit(m.links&&m.valueAdd?0:1)"`
52. **A7.6 · Template plugin trace and remediation.** depends on: A2.1. files: `templates/plugin/index.ts`. est: 5 min — one TS file, one node substring check, no installs/network. acceptance: calls `ctx.trace` and sets `remediation` on a raw finding. verify: `node -e "const s=require('fs').readFileSync('templates/plugin/index.ts','utf8');process.exit(s.includes('ctx.trace')&&s.includes('remediation')?0:1)"`
53. **A7.7 · Template README checklist.** depends on: A7.5, A2.1. files: `templates/plugin/README.md`. est: 5 min — one markdown file, one node check, no installs/network. acceptance: authoring checklist and trace notes. verify: `node -e "const s=require('fs').readFileSync('templates/plugin/README.md','utf8');process.exit(s.includes('Authoring checklist')&&s.includes('ctx.trace')?0:1)"`
54. **A7.8 · SECURITY.md.** depends on: none. files: `SECURITY.md`. est: 5 min — one markdown file, one node check, no installs/network. acceptance: vulnerability reporting path and ≤14-day response target. verify: `node -e "const s=require('fs').readFileSync('SECURITY.md','utf8');process.exit(s.includes('14-day')&&s.toLowerCase().includes('vulnerability')?0:1)"`
55. **A7.9 · CONTRIBUTING.md.** depends on: none. files: `CONTRIBUTING.md`. est: 5 min — one markdown file, one node check, no installs/network. acceptance: DCO sign-off and plugin-over-core rule. verify: `node -e "const s=require('fs').readFileSync('CONTRIBUTING.md','utf8');process.exit(s.includes('DCO')&&s.includes('plugin-over-core')?0:1)"`
56. **A7.10 · THIRD-PARTY-NOTICES.md.** depends on: A1.3, A1.4, A1.5, A1.6, A1.7, A1.8. files: `THIRD-PARTY-NOTICES.md`. est: 5-10 min — one markdown file, one node check, no installs/network. acceptance: semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei each with name, URL, SPDX id, and the statement OpenScan invokes locally installed binaries and redistributes nothing. verify: `node -e "const s=require('fs').readFileSync('THIRD-PARTY-NOTICES.md','utf8');const ok=['SPDX','redistributes nothing','semgrep','https://semgrep.dev','LGPL-2.1-only','gitleaks','https://gitleaks.io','trivy','https://trivy.dev','Apache-2.0','MIT','osv-scanner','https://google.github.io/osv-scanner/','pnpm-audit','https://pnpm.io/cli/audit','nuclei','https://docs.projectdiscovery.io/opensource/nuclei/overview'].every(x=>s.includes(x));process.exit(ok?0:1)"`
57. **A7.11 · AGENTS.md status update.** depends on: A6.3, A1.12. files: `AGENTS.md`. est: 5-10 min — one markdown file, one node check, no installs/network. acceptance: the "Status: mid-migration" section names `docs/openscan-v2-addendum.md`, the atomic-task convention (atomic tasks with `depends on:` edges), the 58 atomic tasks, a pointer to `TASKS.md` for the current row state (`TASKS.md row 4.1`), and replaces the stale claim with `no runtime module imports them`, without restating facts owned by other files. verify: `node -e "const s=require('fs').readFileSync('AGENTS.md','utf8');process.exit(s.includes('openscan-v2-addendum')&&s.includes('atomic')&&s.includes('58 atomic tasks')&&s.includes('TASKS.md row 4.1')&&s.includes('no runtime module imports them')?0:1)"`
58. **A8.1 · Final v2 gate and TASKS statuses.** depends on: A1.12, A2.5, A2.6, A2.7, A5.7, A5.8, A6.2, A7.1, A7.2, A7.3, A7.4, A7.5, A7.6, A7.7, A7.8, A7.9, A7.10, A7.11. files: `TASKS.md`. est: 5-10 min — one markdown file plus one focused gate command, no installs/network. acceptance: rows 4.1–4.8 `**done**` with gate output (4.8 before running plan-state); AGENTS.md carries only the pointer to `TASKS.md` (updated if the pointer is stale); all suites and state checker pass. verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
