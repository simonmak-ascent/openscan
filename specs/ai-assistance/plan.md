# Plan — the first AI-assistance increment: opt-in post-scan `openscan ai explain`

**Depth: cross-cutting** (core module, CLI, web API/UI, e2e, docs).
**Branch:** `feat/ai-explain`, based on `origin/main`.
**Research input:** `docs/ai-assistance-research.md`; the fixed decision is its section 9 (`docs/ai-assistance-research.md:132-149`).

## Decision

Ship one opt-in, advisory, post-scan command over an existing run:

`openscan ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>] [--allow-egress] [--max-findings <n>]`

It reads the run's findings.json and (when present) run.json, projects every finding to a redacted whitelist, sends one batched request to an explicitly configured OpenAI-compatible endpoint over global `fetch`, validates the reply with zod, and writes two sidecars into the run directory:

- `.openscan/runs/<runId>/ai/annotations.json` (mode 0600): advisory flag, per-finding triage (`likely-true-positive` / `likely-false-positive` / `needs-review`), rationale, remediation draft, confidence, cross-finding correlations, an executive summary, provenance (provider kind, base URL, model) and stats.
- `.openscan/runs/<runId>/ai/summary.md`: deterministic markdown rendered from the JSON.

A read-only route (`GET /api/runs/:id/ai`) serves the JSON and the web UI renders it with `textContent`. Nothing in the scan path changes: the command never touches a Finding's id, severity, rule, location or confidence, the baseline, `--fail-on`, or a scan's exit code.

What ships:

- `src/core/ai/` with five modules: contracts, projection, provider, orchestration, summary rendering.
- An optional `ai` block in `openscan.config.json` and `safety.allowEgress` (both off by default; no existing config breaks).
- The CLI command, its help text, and its tests.
- The read-only web route, its evidence-listing exclusion, and an AI panel in the UI.
- E2E coverage with a fake loopback provider, and docs.

Explicitly out of scope (the research's deliberate list, `docs/ai-assistance-research.md:148-149`): scan-time AI, model-authored findings, autofix application, tool execution from model output, relevance-order changes, new plugin capabilities, provider SDKs. Also out: streaming, multi-turn chat, embeddings, automatic retries (a re-run is the retry), and any write to run.json.

Fixed parameters, stated once: the default finding cap is 40 and the accepted maximum is 200; projected messages are capped at 500 characters, titles at 200, remediation at 300, model rationales at 1000, remediation drafts at 2000, the executive summary at 4000, and correlation notes at 500; at most 50 correlations with at most 20 finding ids each; the response body is capped at 1 MiB and the request aborts after 120 s. No new runtime dependency: zod stays the only one (`package.json:50-52`).

## Open questions

1. **Module boundaries and file names.** Decided: five modules under `src/core/ai/` (contracts in `src/core/ai/schema.ts`, projection in `src/core/ai/projection.ts`, provider in `src/core/ai/provider.ts`, orchestration in `src/core/ai/annotate.ts`, markdown in `src/core/ai/summary.ts`), run-store helpers in `src/core/evidence.ts`, and thin wiring in `src/cli.ts` and `src/web/server.ts`. The CLI already delegates one concern per core module rather than growing logic inline (`src/cli.ts:16-25`).
2. **How the run directory is located.** Decided: a `runDirectory(root, runId)` helper in `src/core/evidence.ts` validates the id with the same pattern the `compare` command uses, resolves `<root>/.openscan/runs/<runId>`, and requires the directory and its findings.json to exist. run.json is optional (an interrupted scan has no run.json) and target metadata falls back to `{ id, kind }` the way the web report does (`src/web/server.ts:137-148`). The run-id rule and the missing-run error mirror `src/cli.ts:370-373`; the runs root is `src/core/evidence.ts:14-15`.
3. **Error semantics and exit codes.** Decided: exit 0 only after both sidecars are written (including the empty-findings case); exit 1 for a usage error, an unknown run, refused egress, a named key env that is unset, an HTTP error, a timeout, an invalid model response, or an existing sidecar. There is no exit 2 because the command has no `--fail-on` path, and errors go to stderr while stdout carries only the rendered summary (or the annotations document with `--json`). This follows the documented exit-code contract (`src/cli.ts:5`) and the one place that returns 2 (`src/cli.ts:247-260`).
4. **One batched request or per-finding, and the default cap.** Decided: one request per invocation. Findings are ordered by severity rank then id, the first 40 are sent by default (`--max-findings` or `ai.maxFindings` raises it to at most 200), and the remainder is counted in `stats.omitted`. One request keeps latency, cost and egress bounded and makes validation atomic; per-finding requests would multiply the outbound payloads for no extra safety. Severity ordering reuses the existing rank function (`src/core/findings.ts:87-89`), and the client shape follows the integration pattern (`docs/ai-assistance-research.md:99-108`).
5. **Does run.json record AI metadata?** No. run.json is written through `writePrivate`, which opens with `O_EXCL` and refuses an existing path, so a post-scan rewrite would need a new, riskier API. Provenance (provider kind, base URL, model) lives in the annotations document instead; the API key is never recorded anywhere. The write path is `src/core/evidence.ts:91-110`.
6. **How the e2e exercises a fake loopback provider without network.** Decided: extend `src/e2e/release.e2e.ts` with an in-process `node:http` server bound to an ephemeral loopback port that answers the chat-completions path, and drive the CLI through an async `spawn` helper while that server listens. The existing helper uses `spawnSync`, which blocks the event loop, so a fake provider in the same process could never answer the child (`src/e2e/release.e2e.ts:22-28`).
7. **Egress consent and loopback detection.** Decided: a URL is loopback when its hostname is `localhost`, `::1` (also bracketed) or starts with `127.`; anything else requires `--allow-egress` or `safety.allowEgress: true`, checked before any fetch. This extends the web server's exact loopback set (`src/web/server.ts:29`) by also accepting any `127.*` address, and follows the existing safety-block shape (`src/core/schema.ts:115-121`). The API key comes from the environment variable named by the flag or config, read at use time and never stored; the config has no env indirection today (`docs/ai-assistance-research.md:66-72`).
8. **What happens to invalid or partial model output?** Decided: the whole reply is zod-validated (strict objects, enums, length caps); an invalid reply is a hard exit 1 with nothing persisted. Annotations naming ids that were not sent are dropped and counted in `stats.dropped`; sent findings the model omitted leave `stats.annotated` below `stats.sent`. An existing sidecar is never replaced (`O_EXCL`), and if the second write fails the first file is unlinked, so a re-run after a failed attempt is clean; a re-run after success needs the operator to remove the sidecar. The output contract is the must-never list (`docs/ai-assistance-research.md:117-130`) and the exclusive write is `src/core/evidence.ts:85-106`.

## File-by-file change list

- `src/core/schema.ts` (change): add a strict optional `AiConfigSchema` (`baseUrl`, `model`, `apiKeyEnv`, `maxFindings`) and the top-level `ai` key; add `allowEgress` (default false) to the safety object. Anchor: `src/core/schema.ts:94-123`.
- `src/core/evidence.ts` (change): add `runDirectory(root, runId)` and `aiDirectory(runDir)`. Anchor: `src/core/evidence.ts:14-15`.
- `src/core/ai/schema.ts` (new): `TriageSchema`, `ModelFindingAnnotationSchema`, `ModelOutputSchema`, `AiAnnotationsSchema`, the cap constants and inferred types. Strict everywhere; `advisory` is the literal `true`; `schemaVersion` is the literal 1.
- `src/core/ai/projection.ts` (new): `redactSecrets(text)` (private-key blocks, known token prefixes, `password`/`secret`/`token`/`api_key` assignments, control characters stripped), `projectFinding(finding)` (only id, plugin, rule, title, severity, message, location, owasp, cwe, remediation, confidence) and `selectFindings(findings, max)` returning `{ selected, omitted }`.
- `src/core/ai/provider.ts` (new): `isLoopbackUrl(url)`, `AiProviderError` (kind: `egress-refused` | `http` | `timeout` | `invalid-response` | `too-large`), and `requestAnnotations(options)` that builds the system+user messages, sends `response_format: { type: "json_object" }`, applies the timeout and byte cap, and returns a zod-validated `ModelOutput`.
- `src/core/ai/annotate.ts` (new): `AiExplainOptions`, `AiExplainResult`, `runAiExplain(options)`. Locates the run, loads findings, enforces consent and key rules, selects and projects, skips the provider when there are no findings, merges the reply with provenance and stats, and writes both sidecars through `writePrivate`; if the second write throws it unlinks the first so no half pair remains.
- `src/core/ai/summary.ts` (new): `renderAiSummary(annotations)` producing stable markdown (fixed field order, findings sorted by id, table cells escaped).
- `src/cli.ts` (change): `aiCommand(args, root)` with the `explain` subcommand, flag parsing and config defaults; `case "ai"` in the dispatcher; help lines. Anchors: grammar `src/cli.ts:44-67`, help `src/cli.ts:451-477`, dispatch `src/cli.ts:479-524`.
- `src/web/server.ts` (change): the route regex gains `ai`; the branch serves the annotations document or a 404; `evidenceOf` excludes the `ai` directory like `work`. Anchors: `src/web/server.ts:107-124`, `src/web/server.ts:219-268`.
- `src/web/public/index.html` (change): an "AI review (advisory)" panel with `id="ai"` after the Overview panel. Anchor: `src/web/public/index.html:23-31`.
- `src/web/public/app.js` (change): `loadAi(runId)` fetches the route, renders the summary, triage rows and correlations with `textContent` only, shows a muted line on 404, and is called from `openRun`. Anchors: `src/web/public/app.js:10-15`, `src/web/public/app.js:70-100`.
- `src/core/schema.test.ts` (change): config cases for the `ai` block and `allowEgress`.
- `src/core/evidence.test.ts` (change): run-directory helper cases.
- `src/core/ai/schema.test.ts` (new): valid document accepted; unknown key, bad enum and over-cap summary rejected; `advisory` must be true.
- `src/core/ai/projection.test.ts` (new): redaction fixtures, whitelist keys, cap lengths, deterministic selection.
- `src/core/ai/provider.test.ts` (new): loopback matrix, consent refusal with no fetch, request shape, auth header, response validation, byte cap, timeout, no retry.
- `src/core/ai/annotate.test.ts` (new): sidecar writing and mode, empty-findings path, findings.json unchanged, unknown/missing ids counted, existing artefact refused, provider failure leaves no files, no key in output.
- `src/core/ai/summary.test.ts` (new): determinism, escaping, advisory label.
- `src/cli.test.ts` (change): `ai explain` usage errors, egress refusal, and a happy path against an in-process loopback server.
- `src/web/server.test.ts` (change): ai route guard/404/200, evidence exclusion, and static assertions on the UI files.
- `src/e2e/release.e2e.ts` (change): async spawn helper, fake loopback provider, happy-path assertions, egress-refusal case and payload-key assertion. Anchor: `src/e2e/release.e2e.ts:22-28`.
- `docs/ai-assistance.md` (new): usage, provider configuration, egress and key handling, the artefact schema, and the advisory/threat notes.
- `README.md` (change): one short section pointing at the new doc and the command.
- `TASKS.md` (change): the 14.x work-package rows.
- `docs/ai-assistance-research.md` (add): the untracked research synthesis this plan cites; commit it with the branch so its citations resolve on a fresh checkout.

No change to `package.json` (no dependency), `openscan.config.json` (the new keys are optional), `src/release/pack-check.ts` (docs are packed wholesale at `src/release/pack-check.ts:82` and the build compiles new `src/` modules automatically) or `docs/release.md`.

## Test plan

Unit and integration, all offline:

- Contracts: valid/invalid documents through `AiAnnotationsSchema` and `ModelOutputSchema` (strict keys, enum, caps).
- Projection: a fixture finding carrying a GitHub token, a private-key block and a `password=` assignment is redacted; the projected object has exactly the whitelisted keys; long fields are capped; selection is deterministic across input permutations and reports the omitted count.
- Provider: a loopback matrix; a non-loopback endpoint without consent rejects before the injected fetch is called; the request URL, method, headers (auth only when a key is supplied), body shape and single call; a valid reply is parsed; non-JSON, schema-invalid, HTTP-error, oversized and timed-out replies each raise the right error kind.
- Orchestration: a temp run directory with run.json and findings.json; a fake fetch returns annotations for the sent ids; the sidecars exist with mode 0600 and the expected advisory/provenance/stats fields; a second invocation is refused; a provider failure leaves no sidecar; findings.json and trace.jsonl are byte-identical before and after; a target directory fixture is untouched; the request body never contains a key or an evidence file.
- CLI: missing run id, unknown run, missing endpoint, egress refusal; happy path against an in-process loopback server with `--json` parsing.
- Web: 403 when the API header is absent, 200 when it is present, 404 when the sidecar is absent, evidence listing excludes `ai`; app.js contains no `innerHTML` and index.html has the panel.
- E2E: the real CLI produces a run, then the fake loopback provider returns one annotation per projected id; the sidecars exist, findings.json is unchanged, the payload keys are whitelisted, and a non-loopback endpoint without consent exits 1 without any artefact.

Invariant → proof:

| must-never | proof |
|---|---|
| No call without consent | provider "refuses a non-loopback endpoint without consent"; e2e refusal case |
| No raw evidence or secret in the payload | projection redaction tests; annotate request-body test; e2e payload-key assertion |
| Model text is data, never instructions | provider system-prompt test; source check for no child process in `src/core/ai/` |
| Never mutates findings or baseline | annotate byte-identity test; the command imports no finding mutator |
| Advisory, never changes a scan result | no `--fail-on` path; exit is 0 or 1 only |
| No write to the target tree | annotate target-fixture test |
| zod-validated before persistence | contracts and provider tests |
| Timeout, byte cap, no raw model text in the trace | provider tests; annotate asserts trace.jsonl is unchanged |
| Artefacts name provider and model, never a key | annotate provenance test asserting the serialized JSON lacks the key |
| Web stays textContent, CSP and nosniff | server static assertions; the route returns JSON only |

## Verification commands

1. `pnpm test`
2. `pnpm typecheck`
3. `pnpm --filter owasp-lab test`
4. `node src/cli.ts plugins validate templates/plugin`
5. `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-lab.json` (expect 12 findings, 11 OWASP ids)
6. `pnpm test:e2e`
7. `pnpm run check:pack`
8. `python3 ~/.config/opencode/bin/pre-review.py --base origin/main`
9. `python3 ~/.config/opencode/bin/plan-gate.py specs/ai-assistance/plan.md` (plan artefact)
10. `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` (expected rc 1 until row 14.7 is done, rc 0 after)
11. Manual, operator: `node src/cli.ts serve`, open a run, check the AI panel; and `node src/cli.ts ai explain <runId> --base-url <local endpoint> --model <model> --json`.

No container change, so `pnpm run check:versions` and `pnpm run test:container` are not run this time.

## Risks and rollback

Risks:

- **Data egress.** The payload is the redacted whitelist only; raw logs, work files and source excerpts are never read by the AI module. Tests assert the request keys and the absence of the key.
- **Prompt injection from scanned text.** The system prompt states that finding fields are untrusted data, the model output is only a validated JSON document, and no model string is executed or used as a path or command. Proved by the provider test on the system prompt and the source check that `src/core/ai/` imports no `node:child_process`.
- **Model text reaching the UI or a report.** The route returns JSON, the UI uses `textContent`, and no model text enters findings.json, SARIF or the PDF.
- **Provider quirks.** Local servers vary; the client uses the portable `json_object` mode, validates with zod, sends no retry loop, and reports the HTTP status and any `Retry-After` value in the error.
- **Flaky e2e.** The fake provider binds port 0 on loopback and is closed in a `finally`; the async spawn keeps the event loop free.

Rollback: there is no irreversible step. The increment deploys nothing, migrates nothing, and writes only generated sidecars inside an existing run directory. To abandon it, close the PR and delete the branch; the tree returns to `origin/main`. To drop generated output, delete the run's `ai/` directory (the run itself stays valid). After a merge, `git revert` the merge commit; the npm package and container image are unchanged by this increment.

## Tasks

1. **T1 · Config contract: optional `ai` block and `safety.allowEgress`.** Add failing cases to `src/core/schema.test.ts` (a default config yields `allowEgress: false` and no `ai`; a full `ai` block parses; an unknown key inside `ai`, a zero `maxFindings`, a 201 value and a non-integer are rejected, since the field is `.int().min(1).max(200)`), confirm they fail, then extend `src/core/schema.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/schema.test.ts`
2. **T2 · Run-store helpers.** Write failing cases in `src/core/evidence.test.ts` for `runDirectory` (valid id returns the run dir; `../escape` and a missing run are rejected) and `aiDirectory`, then implement them in `src/core/evidence.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/evidence.test.ts`
3. **T3 · AI contracts.** Create `src/core/ai/schema.test.ts` with a minimal valid annotations document plus unknown-key, bad-enum and over-cap cases; then create `src/core/ai/schema.ts` with the strict schemas and cap constants.
   blocked by: none
   verify: `pnpm exec vitest run src/core/ai/schema.test.ts`
4. **T4 · Redacted projection.** In `src/core/ai/projection.test.ts` write the redaction fixtures and the whitelist test; run it to see it fail; then implement `redactSecrets` and `projectFinding` in `src/core/ai/projection.ts`.
   blocked by: T3
   verify: `pnpm exec vitest run src/core/ai/projection.test.ts`
5. **T5 · Deterministic selection and cap.** Extend `src/core/ai/projection.test.ts` with the selection test (mixed severities, permuted input, omitted count); implement `selectFindings` in `src/core/ai/projection.ts` using `severityRank`.
   blocked by: T4
   verify: `pnpm exec vitest run src/core/ai/projection.test.ts`
6. **T6 · Consent and loopback rule.** In `src/core/ai/provider.test.ts` write the loopback matrix and the refusal test with a fetch spy that must not be called; implement `isLoopbackUrl` and the consent check in `src/core/ai/provider.ts`.
   blocked by: T3
   verify: `pnpm exec vitest run src/core/ai/provider.test.ts`
7. **T7 · Provider request and response.** Extend `src/core/ai/provider.test.ts` with request-shape, auth, valid-reply, invalid-JSON, schema-invalid, HTTP error, oversized body, timeout and single-call cases; assert the system prompt marks finding fields as untrusted data; implement `requestAnnotations` and `AiProviderError` in `src/core/ai/provider.ts`.
   blocked by: T6
   verify: `pnpm exec vitest run src/core/ai/provider.test.ts`
8. **T8 · Summary renderer.** Create `src/core/ai/summary.test.ts` (determinism, escaping, advisory label); implement `renderAiSummary` in `src/core/ai/summary.ts`.
   blocked by: T3
   verify: `pnpm exec vitest run src/core/ai/summary.test.ts`
9. **T9 · Annotate: write the sidecars.** Create `src/core/ai/annotate.test.ts` with a temp run and a fake fetch; assert both sidecars, mode 0600, advisory/provenance/stats, and that the empty-findings path skips fetch; implement `runAiExplain` in `src/core/ai/annotate.ts`.
   blocked by: T5, T7, T8
   verify: `pnpm exec vitest run src/core/ai/annotate.test.ts`
10. **T10 · Annotate: the safety guards.** Extend `src/core/ai/annotate.test.ts` with byte-identity of findings.json and trace.jsonl, an untouched target fixture, dropped and missing id counts, a refused second write, a provider failure that leaves no sidecar, a serialized output with no key, a pre-created summary file alone that refuses before any write, and a source check that the `src/core/ai/` modules import no `node:child_process` and create files only under the run's `ai/` directory through `writePrivate`, plus a case where a dangling symlink at the summary path (invisible to the absence pre-check, refused by `O_NOFOLLOW`) makes the second write fail and the first file is unlinked; implement the guards in `src/core/ai/annotate.ts`.
    blocked by: T9
    verify: `pnpm exec vitest run src/core/ai/annotate.test.ts`
11. **T11 · CLI wiring.** Write failing cases in `src/cli.test.ts` (missing run id, unknown run, missing endpoint, egress refusal, a `--max-findings` value above 200, zero, negative, fractional or non-numeric as usage exit 1, happy path against an in-process loopback server with `--json`); implement `aiCommand`, the dispatch case and the help lines in `src/cli.ts`.
    blocked by: T10, T1
    verify: `pnpm exec vitest run src/cli.test.ts`
12. **T12 · Web route and evidence exclusion.** In `src/web/server.test.ts` seed a run with an annotations document and assert 403 without the header, 200 with it, 404 when absent, and no `ai` entry in the evidence listing; implement the route and the exclusion in `src/web/server.ts`.
    blocked by: T2, T9
    verify: `pnpm exec vitest run src/web/server.test.ts`
13. **T13 · Web panel.** Add the static assertion test named "the AI panel renders with textContent only" to `src/web/server.test.ts` (app.js has `loadAi`, fetches the ai route, contains no `innerHTML`; index.html has `id="ai"`), then add the panel to `src/web/public/index.html` and `loadAi` to `src/web/public/app.js`.
    blocked by: T12
    verify: `pnpm exec vitest run src/web/server.test.ts`
14. **T14 · E2E: fake loopback provider, happy path.** Add the async spawn helper and the in-process provider to `src/e2e/release.e2e.ts`; after the existing lab scan, run `ai explain` and assert both sidecars exist and every finding id is annotated.
    blocked by: T11
    verify: `pnpm test:e2e`
15. **T15 · E2E: refusal and payload keys.** Extend `src/e2e/release.e2e.ts`: run a second `scan --format json` to get a fresh runId with no sidecar, point `ai explain` at a non-loopback endpoint and assert it exits 1 with no sidecar under that fresh run and no request reaching the fake provider; also assert in the fake provider that every projected finding has only whitelisted keys and that no key material appears in the body.
    blocked by: T14
    verify: `pnpm test:e2e`
16. **T16 · Docs.** Write `docs/ai-assistance.md` (usage, config, egress/key handling, artefact schema, advisory limits) and add a short README section pointing at it.
    blocked by: T11
    verify: `node -e "const fs=require('fs');const d=fs.readFileSync('docs/ai-assistance.md','utf8');for(const w of ['--allow-egress','--api-key-env','annotations.json'])if(!d.includes(w))process.exit(1);const r=fs.readFileSync('README.md','utf8');for(const w of ['ai explain','docs/ai-assistance.md'])if(!r.includes(w))process.exit(1)"`
17. **T17 · TASKS.md rows.** Append the 14.x work-package table below to `TASKS.md` with 14.1-14.6 already `done` and 14.7 `ready`; each done row's gate cell is completed with the measured output from that run, following the existing rows' `→ 22 passed` style (`TASKS.md:163`). Rows are updated as each gate passes, as work package 4 records (`TASKS.md:51-52`).
    blocked by: T15, T16, T13
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`
18. **T18 · Full gate over the final bytes.** Run verification commands 1-8, then record the outputs.
    blocked by: T1, T10, T13, T15, T17
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && python3 ~/.config/opencode/bin/pre-review.py --base origin/main`
19. **T19 · Review gates and closing 14.7.** Run the plan gate on this file and dispatch the `reviewer` (and `security`, because the change touches secrets/credentials and network egress) over the review packet; record both verdicts in row 14.7 and mark it `done`.
    blocked by: T18
    verify: `python3 ~/.config/opencode/bin/plan-gate.py specs/ai-assistance/plan.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

### Work-package rows for TASKS.md

Append as a new work package; the plan is `specs/ai-assistance/plan.md`. Rows are updated as each gate passes, as work package 4 records (`TASKS.md:51-52`): T17 appends them in the state below (14.1-14.6 done with their measured gate output, 14.7 ready), and T19 records the review verdicts and marks 14.7 done.

| # | task | gate that was run | status |
|---|---|---|---|
| 14.1 | AI config contract (optional `ai` block, `safety.allowEgress`) and run-store helpers (T1-T2) | `pnpm exec vitest run src/core/schema.test.ts src/core/evidence.test.ts` | **done** |
| 14.2 | AI contracts, redacted projection and deterministic selection (T3-T5) | `pnpm exec vitest run src/core/ai/schema.test.ts src/core/ai/projection.test.ts` | **done** |
| 14.3 | OpenAI-compatible provider: loopback/consent rule, request, zod validation, caps (T6-T7) | `pnpm exec vitest run src/core/ai/provider.test.ts` | **done** |
| 14.4 | Annotation orchestration and deterministic summary, with the safety guards (T8-T10) | `pnpm exec vitest run src/core/ai/annotate.test.ts src/core/ai/summary.test.ts` | **done** |
| 14.5 | CLI `ai explain`, read-only web route, evidence exclusion and UI panel (T11-T13) | `pnpm exec vitest run src/cli.test.ts src/web/server.test.ts` | **done** |
| 14.6 | E2E fake loopback provider, refusal/payload assertions and docs (T14-T16) | `pnpm test:e2e` | **done** |
| 14.7 | TASKS rows, full verification gate and review gates (T17-T19) | `python3 ~/.config/opencode/bin/plan-gate.py specs/ai-assistance/plan.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` | **ready** |
