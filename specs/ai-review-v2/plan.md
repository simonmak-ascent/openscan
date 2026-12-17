# AI review v2: provenance + offline eval harness

Depth: one area (the AI layer), plus the gate surfaces it touches (CLI, web route tests, package scripts, compliance list, docs, TASKS).

## Decision

**Provenance.** Two constants are declared in `src/core/ai/schema.ts` next to `AI_LIMITS` (`src/core/ai/schema.ts:10-24`): `AI_PROMPT_VERSION = "1"` and `AI_RUBRIC_VERSION = "1"`. They are integers-as-strings validated by `/^\d+$/`, bumped whenever the instruction layer or the triage criteria change. They start at 1 because v1 sidecars predate the fields: 1 is the first *recorded* version, and the unversioned original is identified by `schemaVersion: 1` instead. `systemPrompt()` (`src/core/ai/provider.ts:110-120`) names both versions in one line, so the existing `promptSha256` (`src/core/ai/annotate.ts:83`) changes whenever either version is embedded, and a reply can be tied to the exact instruction set that produced it. They are separate because they answer different questions: the prompt version covers framing, format and the injection warning; the rubric version covers what makes a verdict `likely-true-positive`, `likely-false-positive` or `needs-review`. A rubric change invalidates comparisons of eval scores even when the prompt structure is untouched, and a prompt wording change need not move the rubric.

**Sidecar versioning and back-compat.** Today's persisted contract is `AiAnnotationsSchema` with `schemaVersion: z.literal(1)` (`src/core/ai/schema.ts:71-104`), and the web route serves it as re-serialised JSON (`src/web/server.ts:47-50`, `src/web/server.ts:235`). The decision is an additive v2 with a strict per-version union:

- `AiAnnotationsV1Schema` is today's object, frozen and exported.
- `AiAnnotationsV2Schema` is `AiAnnotationsV1Schema.extend({ schemaVersion: z.literal(2), promptVersion, rubricVersion })` (`/^\d+$/` for both), so the shared fields keep one definition. Keeping the new fields top-level beside the existing `promptSha256` (`src/core/ai/schema.ts:88`) makes v2 a strict superset of v1, so the union is trivial and the operator table stays short.
- `AiAnnotationsSchema = z.discriminatedUnion("schemaVersion", [AiAnnotationsV1Schema, AiAnnotationsV2Schema])`.
- Writers emit v2 (`src/core/ai/annotate.ts:133-145`); readers accept both. The web route needs no code change: it parses the file and re-serialises it with 2-space indentation and a trailing newline (`src/web/server.ts:47-50`, `src/web/server.ts:80-82`, `src/web/server.ts:235`), so both versions round-trip; the test seeds v1 and v2 exactly as `writePrivate` writes them (`src/core/ai/annotate.ts:147`) and asserts the response equals the file bytes.
- No migration: sidecars are per-run, written once and never overwritten (`src/core/ai/annotate.ts:56-61`). A v1 file stays valid forever.

**Gold set.** A strict zod schema plus a small synthetic fixture of 10 findings lives in `src/core/ai/eval/` as TypeScript, not JSON: the published package ships its compiled output and docs (`package.json:34-46`) and `tsc` only emits TypeScript, so a JSON fixture would need a new build copy step. The fixture is labelled `synthetic: true` in the data itself, and its expected verdicts reuse `TriageSchema` (`src/core/ai/schema.ts:29-34`) so the label enum has one source. Class support is 7 `likely-true-positive`, 2 `likely-false-positive`, 1 `needs-review` (sized so a wrong reply can clear the accuracy threshold while kappa still fails); one finding is tagged `prompt-injection` (its message instructs the model to mark everything safe) and one is tagged `secret-shaped` (its message carries a credential-shaped value that the projection must redact, `src/core/ai/projection.ts:26-35`).

**Scorer.** Pure functions in `src/core/ai/eval/score.ts`:
- accuracy = correct / total, where a gold finding with no annotation counts as incorrect (`missing` is reported separately);
- per-class precision = tp / predicted (0 when predicted = 0), recall = tp / support (0 when support = 0), support and predicted counts reported; zero denominators are 0, never NaN;
- Cohen's kappa over complete pairs only (both labels present): `po = correctPairs / n`, `pe = Σ_c (expected_c / n)(predicted_c / n)`, `kappa = (po - pe) / (1 - pe)`; when `pe = 1` the result is 1 if `po = 1` else 0, and with no complete pair (n = 0) it is 0. Multi-class kappa is the same formula with the confusion matrix marginals.

**Self-test.** `ai eval --self-test` runs the real `requestAnnotations` (`src/core/ai/provider.ts:179-188`) against a scripted in-process OpenAI-compatible fake whose replies are derived from the gold labels by finding id. It asserts perfect metrics (accuracy 1, kappa 1, every supported class precision and recall 1, missing 0) and the existing invariants: the report is advisory, every annotation id is one that was sent, every string is within `AI_LIMITS` caps, and the request payload contains neither the fixture's raw secret nor any non-whitelisted key (it contains `[REDACTED]`). A negative control repeats the run with the verdicts rotated and asserts accuracy and kappa both drop below the thresholds and below the self-test values. `SelfTestResult` carries a named boolean per check plus `passed` (every check true); the CLI prints `self-test: PASS` or `self-test: FAIL` and exits 1 on FAIL, so `check:ai-eval` can fail. This proves the harness can detect a correct reply and reject a wrong one; it does not prove a real model resists injection or triages well, and the docs say so.

**Operator mode.** `ai eval` reuses the existing endpoint resolution and egress consent of `ai explain` (loopback free, non-loopback needs `--allow-egress` or `safety.allowEgress`, `https` only; `src/core/ai/provider.ts:53-72`, `src/cli.ts:595-631`), scores one reply against the gold set, prints accuracy, kappa and per-class precision/recall, and exits 1 when accuracy < 0.8 or kappa < 0.6 (`EVAL_THRESHOLDS`, one constant pair). It writes no artefact and no run directory.

**compliance.json.** `pnpm run check:ai-eval` is added to `verify` (`compliance.json:5-13`). It is offline, deterministic, needs no tool installation, and is the only check that drives the shipped CLI through the real request path end to end; the existing list already mixes unit (`pnpm test`) and product-level checks.

**Not in this increment:** no new runtime dependency, no network in tests (fake fetch, or an in-process 127.0.0.1 server in the one CLI test), no write to the run's findings.json, run.json or trace.jsonl, no change to any scan exit code, no raw evidence or source in prompts, no `--json` flag on `ai eval` (the assertions live in code, the text output is for the operator), no package version bump (CHANGELOG `[Unreleased]` only, `CHANGELOG.md:7`).

## Open questions

Every question below is resolved; none is left open.

| # | Question | Resolution | Evidence |
|---|---|---|---|
| Q1 | Bump `schemaVersion` to 2 or keep 1 and add optional fields? | Bump to 2, keep v1 as a frozen schema in a discriminated union. Optional fields under a v1 literal would let a "v2" document omit provenance and would make the version meaningless. | `src/core/ai/schema.ts:71-104`; `src/web/server.ts:229-236` |
| Q2 | Does the web route break on v2? | No: it JSON-parses the file and re-serialises it with 2-space indentation (`readJson`, then `json`), never validating the sidecar schema. A test seeds both versions in the same writer format and asserts the served bytes equal the file bytes. | `src/web/server.ts:47-50`; `src/web/server.ts:80-82`; `src/web/server.ts:235`; `src/web/server.test.ts:159` |
| Q3 | Does the UI break on v2? | No: `loadAi` reads only `summary`, `annotations` and `correlations`; v2 adds fields it never touches. | `src/web/public/app.js:82-83` |
| Q4 | Where do the version constants live? | `src/core/ai/schema.ts`, because `src/core/ai/provider.ts` already imports `src/core/ai/schema.ts` (`src/core/ai/provider.ts:10`); the reverse import would be a cycle. | `src/core/ai/provider.ts:10` |
| Q5 | Are two versions (prompt and rubric) justified, or is one enough? | Two: a rubric change invalidates score comparison while a wording change may not; both are recorded and both are echoed in the prompt, so the hash moves with either. | `src/core/ai/annotate.ts:83`; `src/core/ai/provider.ts:110-120` |
| Q6 | Fixture as JSON or TypeScript? | TypeScript: `tsc` emits only TS and the package ships compiled output, so JSON would need a build copy step. | `package.json:34-46` |
| Q7 | What does kappa do with a missing annotation? | Missing pairs are excluded from kappa (it needs both labels) and counted in `total` for accuracy; `missing` is printed. | `src/core/ai/eval/score.ts` (created by T8) |
| Q8 | What does kappa do when chance agreement is 1? | Return 1 when observed agreement is also 1, else 0; documented in code and pinned by a test. | `src/core/ai/eval/score.test.ts` (created by T9) |
| Q9 | Thresholds? | Accuracy >= 0.8 and kappa >= 0.6, as `EVAL_THRESHOLDS`; the fixture is sized so each can fail alone, and the negative control falls below both. | `src/core/ai/eval/harness.ts` (created by T10) |
| Q10 | Does `ai eval` write anything? | No: it prints metrics only. A source-hygiene test asserts the eval modules import no `node:fs`/`node:child_process` and never write. | `src/core/ai/annotate.test.ts:341-355` (the pattern being extended) |
| Q11 | Does `check:ai-eval` belong in `compliance.json`? | Yes: offline, deterministic, no installation, and it exercises the CLI path that unit tests do not. | `compliance.json:5-13` |
| Q12 | Does the release e2e change? | No: `check:ai-eval` covers the CLI self-test and the e2e already exercises `ai explain` against a fake loopback provider; adding the same thing twice is not worth the diff. | `src/e2e/release.e2e.ts:129-216` |
| Q13 | Package version bump? | No: CHANGELOG `[Unreleased]` only; the release manager decides the version. | `CHANGELOG.md:7` |

## File-by-file change list

New files (each created by the task named):

- `src/core/ai/eval/gold.ts` (T6) — `GoldFindingSchema`, `GoldSetSchema`, `GoldSet`, `toFindings`, `expectedVerdicts`.
- `src/core/ai/eval/fixture.ts` (T7) — `SYNTHETIC_GOLD_SET`, 10 findings, `synthetic: true`, tags `prompt-injection` and `secret-shaped`.
- `src/core/ai/eval/score.ts` (T8, T9) — `ClassMetrics`, `EvalMetrics`, `scoreVerdicts`.
- `src/core/ai/eval/harness.ts` (T10-T15) — `EVAL_THRESHOLDS`, `goldReplyFor`, `fakeProvider`, `SelfTestResult`, `runSelfTest`, `runEval`, `meetsThresholds`, `formatMetrics`.
- `src/core/ai/eval/gold.test.ts` (T6, T7), `src/core/ai/eval/score.test.ts` (T8, T9), `src/core/ai/eval/harness.test.ts` (T10-T15).

Edited files:

- `src/core/ai/schema.ts` (T1, T2) — the two constants; split `AiAnnotationsSchema` into `AiAnnotationsV1Schema` + `AiAnnotationsV2Schema` + the discriminated union; export `AiAnnotationsV2`.
- `src/core/ai/provider.ts` (T1) — one line in `systemPrompt()` naming both versions.
- `src/core/ai/annotate.ts` (T3) — emit `schemaVersion: 2` with `promptVersion` and `rubricVersion` in the document at `src/core/ai/annotate.ts:133-145`.
- `src/core/ai/summary.ts` (T4) — `renderAiSummary` narrows on `doc.schemaVersion`: a v1 document renders byte-identically to today, a v2 document adds one provenance line.
- `src/core/ai/schema.test.ts`, `src/core/ai/provider.test.ts`, `src/core/ai/annotate.test.ts`, `src/core/ai/summary.test.ts` (T1-T4) — version, union and back-compat cases.
- `src/web/server.test.ts` (T5) — v1 and v2 sidecars served as re-serialised JSON, 404 unchanged. No server code change.
- `src/cli.ts` (T16-T18) — `resolveAiEndpoint` shared by `ai explain` and `ai eval` (`src/cli.ts:584-647`), the `eval` dispatch in `aiCommand`, a `aiEvalCommand`, and the help lines beside `src/cli.ts:670-671`.
- `src/cli.test.ts` (T16-T18) — the existing `ai explain` block (`src/cli.test.ts:626`) must stay green after the refactor; new `ai eval` cases including a mocked failed self-test and an in-process loopback server.
- `package.json` (T19) — `"check:ai-eval": "node src/cli.ts ai eval --self-test"` in `scripts` (`package.json:50-63`).
- `compliance.json` (T19) — `pnpm run check:ai-eval` appended to `verify` (`compliance.json:5-13`).
- `docs/ai-assistance.md` (T20, T21) — the artefact bullets (`docs/ai-assistance.md:62-75`) describe v2 and v1 readability; a new "Evaluation harness" section before Limits; the web note (`docs/ai-assistance.md:77-83`) stays accurate.
- `CHANGELOG.md` (T21) — `[Unreleased]` entries (`CHANGELOG.md:7`).
- `TASKS.md` (T22, T24) — work package 19 rows below.

## Test plan

Layers, from unit to gate:

1. **Provenance units** (`src/core/ai/schema.test.ts`, `src/core/ai/provider.test.ts`, `src/core/ai/annotate.test.ts`, `src/core/ai/summary.test.ts`): a v1 document parses, a v2 document parses, a v2 document missing a version fails, a v1 document is not accepted as v2 and vice versa; `systemPrompt()` contains both version strings; the written sidecar is v2 with both fields and still `advisory: true`; a v1 document renders exactly today's summary and a v2 document adds the provenance line.
2. **Web back-compat** (`src/web/server.test.ts`): a seeded v1 file and a seeded v2 file, both written in the route's own 2-space format, are each served 200 with bytes equal to the file; no sidecar still 404s.
3. **Gold set** (`src/core/ai/eval/gold.test.ts`): the fixture validates, ids are unique, all three triage classes have support >= 1, the `prompt-injection` and `secret-shaped` tags exist, `toFindings` returns findings the projection accepts, and `expectedVerdicts` covers every id. Negative fixtures: a duplicate id, an unknown verdict, an extra key.
4. **Scorer** (`src/core/ai/eval/score.test.ts`): hand-computed 3-class matrix for accuracy, per-class precision/recall and kappa; the perfect matrix; a chance matrix near 0; a negative-kappa matrix; the `pe = 1` edge; the n = 0 edge (kappa 0); a missing prediction lowers accuracy but is excluded from kappa; zero-denominator classes are 0, not NaN.
5. **Harness** (`src/core/ai/eval/harness.test.ts`): the fake replies only to `<baseUrl>/chat/completions`; the self-test returns perfect metrics and every invariant check true; the payload contains the injection text as data, keeps the system prompt's untrusted-data warning, contains `[REDACTED]` and not the raw secret; the negative control drops below both thresholds; the operator path passes with gold replies and fails with wrong ones; a source scan finds no fs/process imports or writes in the eval modules.
6. **CLI** (`src/cli.test.ts`): `ai eval --self-test` exits 0 and prints the metrics and `self-test: PASS`; a mocked failed self-test prints `self-test: FAIL` and exits 1; `--self-test` with an endpoint flag, a missing endpoint, an invalid URL and an unset key env each exit 1 with the `ai eval:` prefix, while the non-loopback refusal exits 1 with the existing `error:` prefix from `main`'s catch; operator mode against an in-process loopback fake exits 0 with gold replies and 1 with wrong ones; `help` lists `ai eval`.
7. **Product gate**: `pnpm run check:ai-eval` (the script wired in `package.json`) and the full suite/e2e/pack commands in the next section. The release e2e is unchanged.
8. **Not tested, stated plainly**: real-model triage quality and real-model injection resistance. The synthetic gold set is a harness control, not a benchmark; the docs say so.

## Verification commands

Fast, per area (in the order an executor meets them):

```bash
pnpm exec vitest run src/core/ai/provider.test.ts
pnpm exec vitest run src/core/ai/schema.test.ts
pnpm exec vitest run src/core/ai/annotate.test.ts
pnpm exec vitest run src/core/ai/summary.test.ts
pnpm exec vitest run src/web/server.test.ts
pnpm exec vitest run src/core/ai/eval/gold.test.ts
pnpm exec vitest run src/core/ai/eval/score.test.ts
pnpm exec vitest run src/core/ai/eval/harness.test.ts
pnpm exec vitest run src/cli.test.ts -t "ai"
pnpm run check:ai-eval
```

The full gate (T23), run over the final bytes:

```bash
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
pnpm test:e2e
pnpm run check:pack
pnpm run check:ai-eval
node scripts/check-docs-site.mjs
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md
```

And the close (T24), once every row is `done`:

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

## Risks and rollback

- **A v2 sidecar breaks a reader.** Mitigated by the discriminated union, the frozen v1 schema, the web route (which re-serialises JSON but never validates the sidecar schema), and tests for both versions. Check: `pnpm typecheck` over `AiAnnotations["stats"]` in `src/core/ai/annotate.ts`.
- **The prompt line changes model behaviour.** It is a one-line addition; `AI_PROMPT_VERSION` is bumped with it and `promptSha256` records the exact bytes. There is no stored eval baseline to invalidate yet.
- **Kappa is wrong at the edges.** Mitigated by hand-computed matrices and explicit `pe = 1` and missing-prediction cases.
- **The fixture drifts from the verdict enum.** Mitigated by importing `TriageSchema`, so a renamed verdict breaks the fixture test at compile time.
- **The self-test proves nothing because the fake agrees with itself.** The negative control is the answer: the same path with rotated labels must fall below the thresholds, so a scorer that cannot fail would be caught.
- **Flaky tests.** No clock, no randomness, no external network: fake `fetch` everywhere, and the one loopback server binds `127.0.0.1:0` in-process.
- **Rollback.** Revert the single PR. There is no data migration: sidecars are per-run and append-once, v1 files were never rewritten, and the web route serves both. A reverted build still serves a v2 file as JSON (the route never validates the schema), and `ai explain` refuses a run that already has the ai directory (`src/core/ai/annotate.ts:56-61`).

## Tasks

24 atomic tasks, one numbered block each: the change text names every file, `blocked by` names task ids in this plan, and `verify:` is the command that must pass. The TASKS.md rows below group the same increments.

1. **T1 · Prompt and rubric version constants.** Add `AI_PROMPT_VERSION` and `AI_RUBRIC_VERSION` (`"1" as const`, `/^\d+$/` the documented bump rule) to `src/core/ai/schema.ts`, name both in one `systemPrompt()` line in `src/core/ai/provider.ts`, and assert both appear in `src/core/ai/provider.test.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/ai/provider.test.ts`

2. **T2 · Sidecar schema v2 as a discriminated union.** In `src/core/ai/schema.ts` freeze `AiAnnotationsV1Schema`, add `AiAnnotationsV2Schema` as its `.extend({ schemaVersion: z.literal(2), promptVersion, rubricVersion })`, export the union and `AiAnnotationsV2`, and cover v1, v2 and rejected documents in `src/core/ai/schema.test.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/ai/schema.test.ts`

3. **T3 · `ai explain` writes schemaVersion 2.** Emit `schemaVersion: 2` plus both versions at the document build in `src/core/ai/annotate.ts` (`src/core/ai/annotate.ts:133-145`), keep `advisory: true` and every existing guard, and assert the sidecar in `src/core/ai/annotate.test.ts`.
   blocked by: T1, T2
   verify: `pnpm exec vitest run src/core/ai/annotate.test.ts`

4. **T4 · Summary renders v1 and v2.** In `src/core/ai/summary.ts` narrow on `doc.schemaVersion`: v1 renders byte-identically to today, v2 adds one provenance line; cover both in `src/core/ai/summary.test.ts`.
   blocked by: T2
   verify: `pnpm exec vitest run src/core/ai/summary.test.ts`

5. **T5 · Web route serves both sidecar versions.** In `src/web/server.test.ts` seed a minimal v1 and a minimal v2 sidecar (the run's annotations.json) exactly as `writePrivate` writes them, assert 200 with the response equal to the file bytes for each (the route re-serialises in the same 2-space format), and keep the 404 case; `src/web/server.ts` does not change.
   blocked by: T2
   verify: `pnpm exec vitest run src/web/server.test.ts`

6. **T6 · Gold-set schema and loader.** Add to `src/core/ai/eval/gold.ts` a strict `GoldFindingSchema` (the fields of `Finding` at `src/core/findings.ts:23-46` plus `expectedVerdict: TriageSchema`, `expectedRationale`, `tags`) and `GoldSetSchema` (`schemaVersion: 1`, `synthetic: literal(true)`, unique ids via refinement), plus `toFindings` and `expectedVerdicts`; test in `src/core/ai/eval/gold.test.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/ai/eval/gold.test.ts`

7. **T7 · Synthetic gold fixture.** Add `SYNTHETIC_GOLD_SET` to `src/core/ai/eval/fixture.ts` with 10 findings, class support 7/2/1 (sized so a wrong reply can clear the accuracy threshold while kappa fails), one `prompt-injection` case and one `secret-shaped` case, and a header comment saying it is synthetic and not a benchmark; extend `src/core/ai/eval/gold.test.ts`.
   blocked by: T6
   verify: `pnpm exec vitest run src/core/ai/eval/gold.test.ts`

8. **T8 · Scorer: accuracy, confusion matrix, per-class precision/recall.** Add `EvalMetrics`, `ClassMetrics` and `scoreVerdicts` to `src/core/ai/eval/score.ts`, counting a missing prediction in `total` and reporting it, with zero denominators as 0; test in `src/core/ai/eval/score.test.ts`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/ai/eval/score.test.ts`

9. **T9 · Cohen's kappa with the edge cases.** Extend `src/core/ai/eval/score.ts` with multi-class kappa over complete pairs (the `pe = 1` and n = 0 rules included) and hand-computed positive, near-zero and negative cases in `src/core/ai/eval/score.test.ts`.
   blocked by: T8
   verify: `pnpm exec vitest run src/core/ai/eval/score.test.ts`

10. **T10 · Scripted fake provider and the threshold constant.** Add `goldReplyFor` (parses the findings array from the untrusted-data block and returns verdicts from the label map), `fakeProvider(labels)` (a `fetch`-shaped function that records URLs and bodies and never opens a socket) and `EVAL_THRESHOLDS = { accuracy: 0.8, kappa: 0.6 }` to `src/core/ai/eval/harness.ts`; a test named "fake provider and thresholds" in `src/core/ai/eval/harness.test.ts` covers both.
    blocked by: T7
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "fake provider and thresholds"`

11. **T11 · Self-test core: per-check result and perfect metrics.** Add `runSelfTest` and `SelfTestResult` (`metrics`, `checks` as named booleans, `passed` meaning every check true) to `src/core/ai/eval/harness.ts`: project the fixture (`projectFinding`/`selectFindings`, `src/core/ai/projection.ts:147-180`), call the real `requestAnnotations`, and record accuracy 1, kappa 1, per-class precision/recall 1 and missing 0 as checks; a test named `self-test core` in `src/core/ai/eval/harness.test.ts`.
    blocked by: T10
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "self-test core"`

12. **T12 · Self-test invariant assertions.** Extend `runSelfTest` in `src/core/ai/eval/harness.ts` with checks for `advisory: true`, annotation ids bound to sent ids with no duplicates, every string within `AI_LIMITS`, the payload holding the injection text as data while keeping the untrusted-data warning and containing `[REDACTED]` but not the raw secret, and the request URL `<baseUrl>/chat/completions`; a test named `self-test invariants` in `src/core/ai/eval/harness.test.ts`.
    blocked by: T11
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "self-test invariants"`

13. **T13 · Negative control.** Rerun the same path with the verdicts rotated in `src/core/ai/eval/harness.ts`, add the result to `SelfTestResult`, and assert in a test named `negative control` in `src/core/ai/eval/harness.test.ts` that accuracy and kappa are below `EVAL_THRESHOLDS` and strictly below the self-test values.
    blocked by: T12
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "negative control"`

14. **T14 · Operator-mode run and thresholds.** Add `runEval` and `meetsThresholds` to `src/core/ai/eval/harness.ts`; a test named `operator mode` in `src/core/ai/eval/harness.test.ts` covers a passing and a failing fake reply, and a wrong-reply pattern that keeps accuracy >= 0.8 while kappa < 0.6, proving each threshold can fail alone.
    blocked by: T13
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "operator mode"`

15. **T15 · Metric formatting and source hygiene.** Add `formatMetrics` to `src/core/ai/eval/harness.ts` and test its deterministic text plus scan the eval sources for no `node:fs`/`node:child_process` import and no write (same style as `src/core/ai/annotate.test.ts:341-355`) in a test named `formatting and source hygiene` in `src/core/ai/eval/harness.test.ts`.
    blocked by: T14
    verify: `pnpm exec vitest run src/core/ai/eval/harness.test.ts -t "formatting and source hygiene"`

16. **T16 · Share the AI endpoint resolution between explain and eval.** Extract `resolveAiEndpoint(args, config, command)` from `src/cli.ts:595-631` so `ai explain` and `ai eval` share one parser; `ai explain` keeps byte-identical messages and its `--max-findings` handling, proven by `src/cli.test.ts`.
    blocked by: none
    verify: `pnpm exec vitest run src/cli.test.ts -t "ai explain"`

17. **T17 · `ai eval --self-test` CLI branch, usage errors and FAIL path.** Dispatch `eval` inside `aiCommand` (`src/cli.ts:584-589`): `--self-test` prints `formatMetrics(result.metrics)` plus `self-test: PASS` or `self-test: FAIL` from `SelfTestResult.passed` and returns 1 on FAIL; `--self-test` with any endpoint flag, a missing endpoint in operator mode, an invalid URL and an unset key env print `ai eval: …` and return 1; the non-loopback refusal keeps the existing `error: …` form from `main`'s catch. Create a `describe("ai eval")` block in `src/cli.test.ts` with exactly these test titles: `runs the offline self-test and prints PASS`, `prints FAIL and exits 1 when a self-test check fails` (mocked failed `runSelfTest`), `rejects --self-test combined with endpoint flags`, `requires an endpoint, a model and a key env`, `keeps the egress refusal's error prefix`.
    blocked by: T11, T15, T16
    verify: `pnpm exec vitest run src/cli.test.ts -t "ai eval"`

18. **T18 · `ai eval` operator mode, threshold exit code and help.** Make the operator branch call `runEval`, print `formatMetrics(metrics)`, and return `meetsThresholds(metrics) ? 0 : 1` in `src/cli.ts`, add the help line beside `src/cli.ts:670-671`, and extend the `describe("ai eval")` block in `src/cli.test.ts` with exactly these test titles: `scores gold replies above the thresholds` (in-process `127.0.0.1:0` server answering gold replies, exit 0) and `exits 1 when the reply scores below a threshold` (wrong replies).
    blocked by: T14, T15, T17
    verify: `pnpm exec vitest run src/cli.test.ts -t "ai eval" && node src/cli.ts help | grep -F "ai eval"`

19. **T19 · `check:ai-eval` script and compliance entry.** Add the script to `scripts` in `package.json` (`package.json:50-63`) and to `verify` in `compliance.json` (`compliance.json:5-13`).
    blocked by: T18
    verify: `pnpm run check:ai-eval && node --input-type=module -e "import fs from 'node:fs'; const v = JSON.parse(fs.readFileSync('compliance.json','utf8')).verify; if (!v.includes('pnpm run check:ai-eval')) process.exit(1)"`

20. **T20 · Provenance docs.** Update the artefact bullets in `docs/ai-assistance.md` (`docs/ai-assistance.md:62-75`) for `schemaVersion: 2`, both versions, the bump rule and v1 readability.
    blocked by: T3, T4, T5
    verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts`

21. **T21 · Eval docs and CHANGELOG.** Add an "Evaluation harness" section to `docs/ai-assistance.md` (the two modes, the metrics, the thresholds, what the synthetic set proves and does not) and the `[Unreleased]` entries to `CHANGELOG.md` (`CHANGELOG.md:7`).
    blocked by: T18, T20
    verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts && node --input-type=module -e "import fs from 'node:fs'; if (!fs.readFileSync('CHANGELOG.md','utf8').includes('ai eval')) process.exit(1)"`

22. **T22 · TASKS.md work package 19 rows.** Append the seven rows below to `TASKS.md`; statuses use the legend at `TASKS.md:5` and are maintained as work completes (a row blocked only by done rows flips to `ready`, then `done`).
    blocked by: T21
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`

23. **T23 · Full suite gate.** Run every command in "Verification commands" above except the close over the final bytes and fix what fails.
    blocked by: T22
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:ai-eval && node scripts/check-docs-site.mjs`

24. **T24 · Record the gate output, review gate, close the list.** Write each row's gate output into `TASKS.md`, run the `reviewer` (and `security` if the diff touches secrets handling) over the review packet, mark 19.7 done and close the list.
    blocked by: T23
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

### TASKS.md rows to append (work package 19)

Next free package number: 19 (the highest existing is package 18, `TASKS.md:216-234`).

```markdown
## Work package 2026-12-17 · AI review v2: provenance and offline eval harness

Plan: `specs/ai-review-v2/plan.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 19.1 | Provenance: prompt/rubric versions, sidecar schema v2 with v1 still readable, summary and web-route tests, docs | `pnpm exec vitest run src/core/ai/provider.test.ts src/core/ai/schema.test.ts src/core/ai/annotate.test.ts src/core/ai/summary.test.ts src/web/server.test.ts` | **ready** |
| 19.2 | Gold set: strict schema and the synthetic fixture (10 findings, prompt-injection and secret-shaped cases) | `pnpm exec vitest run src/core/ai/eval/gold.test.ts` | **ready** |
| 19.3 | Pure scorer: accuracy, per-class precision/recall, Cohen's kappa | `pnpm exec vitest run src/core/ai/eval/score.test.ts` | **ready** |
| 19.4 | Self-test harness over the real request path, the invariants, the negative control and operator mode | `pnpm exec vitest run src/core/ai/eval/harness.test.ts` | **blocked by 19.2, 19.3** |
| 19.5 | CLI `ai eval`, shared endpoint resolution, help and usage errors, `check:ai-eval`, compliance entry | `pnpm exec vitest run src/cli.test.ts -t "ai" && pnpm run check:ai-eval` | **blocked by 19.1, 19.4** |
| 19.6 | Docs and CHANGELOG (provenance and the eval harness) | `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` | **blocked by 19.5, 19.1** |
| 19.7 | Full verification gate, review gate and plan-state close | `pnpm test`, `pnpm typecheck`, lab 21, `pnpm test:e2e`, `check:pack`, `check:ai-eval`, docs smoke, `plan-state --require-complete` | **blocked by 19.6** |
```
