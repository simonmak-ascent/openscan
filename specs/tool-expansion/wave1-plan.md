# Plan — OpenScan tool-expansion Wave 1: 13 new adapters

**Depth: cross-cutting** (plugin manifests, five new parsers, three code plugins, docs counts and
site tests, notices). **Input:** `specs/tool-expansion/shortlist.md:50-66` (the fixed Wave 1 table),
`specs/tool-expansion/tool-catalogue.md` rows 4-8, 14, 16-17, 19, 25, 27, 29-30,
`specs/tool-expansion/gap-analysis.md:25-40` (structural constraints). The selection is fixed by the
shortlist; this plan does not re-open it.

## Decision

Ship the 13 Wave 1 adapters as **opt-in** plugins under the existing `sast`, `secrets` and
`dependencies` capabilities and the existing `path` target kind (`src/core/plugin.ts:4-5`). Nothing is
added to the default-enable list (`openscan.config.json:4`) or to the `owasp-l1` / `owasp-l2` presets
(`src/core/presets.ts:6-23`): several need a language runtime (PHP for Psalm, Python for SQLFluff and
pip-audit, a Rust toolchain for cargo-deny), two are GPL-3.0-or-later (Cppcheck, ShellCheck, opt-in
like hadolint: `docs/tools.md:31`), two need network for advisory data (pip-audit, govulncheck) and two
scan git history or archives (Kingfisher, Titus).

Shapes after Wave 1 (one definition each):

- **13 new plugins**: 10 command adapters + 3 code plugins (Cppcheck, ShellCheck, SQLFluff).
- **5 new parser ids**: `kingfisher-json`, `titus-json`, `secretlint-json`, `grant-json`,
  `pip-audit-json`. Psalm, DevSkim, cargo-deny and govulncheck reuse the shared `sarif` parser
  (`src/core/parsers/sarif.ts:68`); `gitleaks-git` reuses `gitleaks-json` (`src/core/parsers/index.ts:70`).
- **Plugin count**: 16 → 29 (`src/core/tools.test.ts:93` asserts 29 now; it asserted 16 before this
  change); **tool adapters**: 15 → 28 (23 command adapters + 5 code tool plugins, plus the `lab`
  demo; `docs/tools.md:6` and `docs/tools.md:11-12` now read 28). **Default-enabled command adapters
  stay 8**; opt-in command adapters go from 5 in the table to 15 (the table is now
  `docs/tools.md:19-46`, the pie `docs/tools.md:49-54`).
- **ParserId union**: 15 → 20 (`src/core/plugin.ts:32-52`, `src/core/schema.ts:22-43`).

Explicitly out of scope: new `Capability` or `TargetKind` values (`src/core/plugin.ts:4-5`), new docs
pages (`src/docs-pages.ts:6-28` stays unchanged; no new mermaid diagrams in `docs/tools.md`, so the
fence map in `src/docs-pages.test.ts` is untouched — only its tools-page H1 assertion at line 460
changes with the count, see T16), any Wave 2 or Wave 3 tool, any new npm dependency
(zod stays the only runtime dep), any change to `openscan.config.json`, `src/core/presets.ts`,
the runner caps (`src/core/runner.ts:214-216`), or the release version.

### Per-adapter table

Every new plugin is opt-in. `argv` sketches obey the runner's placeholder rule: `withTargetSeparator`
(`src/core/runner.ts:55-62`, applied at `src/core/runner.ts:414-416`) inserts `--` before every
standalone `{target}`, so each sketch either attaches the target to its flag (`--source={target}`,
`-I{target}`, `--path={target}`, `{target}/...`) or puts every flag first with a lone trailing
`{target}`. Every command manifest test asserts that `withTargetSeparator(argv)` after substitution
yields the intended argv (precedent: `docs/openscan-release-plan.md:345`). Extra `plugins.args` are
appended after the target and any `--` (`src/core/runner.ts:414-416`), so only an adapter without a
standalone trailing `{target}` (e.g. cargo-deny, whose target is attached inside
`--manifest-path={target}/Cargo.toml` after T4 confirms the flag) can take extra flags through them;
T7, T9 and T10 document that for grant, Kingfisher and Titus. Any flag marked
**unverified** is confirmed in the adapter's first task step by running the tool's own `--help` and
capturing a real fixture — no output schema is written from memory.

| # | plugin id | capability | target | kind · parser | argv sketch (unverified unless noted) | exit codes (capture real) | timeout | install hint | licence · opt-in | redaction / evidence | container |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 4 | `psalm` | sast | path | command · `sarif` | `psalm --output-format=sarif --no-progress --no-cache` (`cwd: target`) — flag **unverified**; try `--root={target}` if cwd placement fails | 0, 1, 2 (**unverified**) | 120 s default (`src/core/runner.ts:216`) | `composer global require vimeo/psalm` | MIT · opt-in (PHP runtime) | findings only; raw SARIF in stdout evidence | host-only |
| 5 | `cppcheck` | sast | path | code · shared `parseSarif` on stderr | `cppcheck --enable=warning,style,performance,portability --sarif --quiet {target}` (the code plugin substitutes the target path itself — no runner `--` rule applies) — SARIF-on-stderr per `specs/tool-expansion/tool-catalogue.md:20`, flag spelling **unverified** | code plugin reads `ExecResult`, not exit codes | 300 s code-plugin default | `apt install cppcheck` / release binary | GPL-3.0-or-later · opt-in; licence in `links.license` + notices | raw stderr written to `evidenceDir` 0600; findings parsed only | host-only |
| 6 | `devskim` | sast | path | command · `sarif` | `devskim analyze -f sarif -O - -I{target}` — **unverified**, confirm `devskim analyze --help` and where the SARIF output goes; target attached so no `--` is inserted | 0, 1 (**unverified**) | 120 s default | `dotnet tool install -g Microsoft.CST.DevSkim.CLI` | MIT · opt-in (goes to target `work`/target cwd; non-source targets are empty) | raw SARIF evidence only | host-only |
| 7 | `shellcheck` | sast | path | code · JSON `json1` parsed in-process | one `shellcheck --format=json1 --norc -x -- <files...>` per discovered file batch (see T13 for file discovery) | code plugin reads findings from JSON; shellcheck exits 1 on findings | 300 s code-plugin default | `apt install shellcheck` / `brew install shellcheck` | GPL-3.0-or-later · opt-in; licence in `links.license` + notices | source excerpts never copied into findings | host-only |
| 8 | `sqlfluff` | sast | path | code · JSON parsed in-process | `sqlfluff lint --format json --dialect ansi -- {target}` (`cwd: target`); `ctx.args` are inserted before the target and an operator `--dialect <x>` or `--dialect=<x>` replaces the default `--dialect ansi` (`src/core/schema.ts:150-152`, `src/core/plugin.ts:113`); --dialect required per `specs/tool-expansion/tool-catalogue.md:23` | code plugin treats 0 and 1 as findings, other as plugin-error | 300 s code-plugin default | `pipx install sqlfluff` | MIT · opt-in (Python runtime) | raw JSON in evidence | host-only |
| 14 | `gitleaks-git` | secrets | path | command · `gitleaks-json` (existing) | `gitleaks git --source={target} --report-format json --report-path - --redact --exit-code 0`; `git` subcommand **unverified** against 8.30.1 | `findings: [0]` (`--exit-code 0`, same as `plugins/gitleaks/plugin.json:34-40`) | `timeoutMs: 300000` (history scan) | `brew install gitleaks` | MIT · opt-in (history scan is slower; requires a git repo) | `--redact`; raw report is stdout evidence only; parser never copies `Secret`/`Match` (`src/core/parsers/gitleaks.ts:4-5`) | host-only |
| 16 | `kingfisher` | secrets | path | command · `kingfisher-json` | `kingfisher scan --no-validate --format json {target}` (flags first; runner inserts `--` before the trailing target) — **unverified**; --no-validate per `specs/tool-expansion/tool-catalogue.md:36` | 0, 1 (**unverified**) | `timeoutMs: 300000` | release binary | Apache-2.0 · opt-in | --no-validate (no outbound validation); parser drops secret fields, message names the rule only; raw JSON evidence | host-only |
| 17 | `titus` | secrets | path | command · `titus-json` | `titus scan --no-validate --format json {target}` (flags first; runner inserts `--` before the trailing target) — **unverified** | 0, 1 (**unverified**) | `timeoutMs: 300000` | release binary | Apache-2.0 · opt-in | as Kingfisher; no-validate per `specs/tool-expansion/tool-catalogue.md:37` | host-only |
| 19 | `secretlint` | secrets | path | command · `secretlint-json` | `secretlint --format json --no-color {target}/**` — **unverified**, confirm the glob form against `--help`; rule config is Q1 | 0, 1 (**unverified**; secretlint normally exits 1 on findings) | 120 s default | `pnpm add -g secretlint @secretlint/secretlint-rule-preset-recommend` | MIT · opt-in | secretlint masks secrets by default (`specs/tool-expansion/shortlist.md:62`); parser never copies the matched value | host-only |
| 25 | `grant` | dependencies | path | command · `grant-json` | `grant check -o json {target}` (flags first; runner inserts `--` before the trailing target) — flag and JSON shape **unverified** (`specs/tool-expansion/tool-catalogue.md:173-174`); confirm `grant check --help` | 0, 1 (**unverified**) | 120 s default | `brew install grant` | Apache-2.0 · opt-in | no secrets; raw JSON evidence | host-only |
| 27 | `pip-audit` | dependencies | path | command · `pip-audit-json` | `pip-audit -f json --path={target}` (attached target, so no `--` is inserted) — flag **unverified**; fall back to `-r {target}/requirements.txt` if --path is absent | 0, 1 (**unverified**); fatal 2 | `timeoutMs: 180000` | `pipx install pip-audit` | Apache-2.0 · opt-in (queries PyPI/OSV advisory data) | no secrets; raw JSON evidence | host-only |
| 29 | `cargo-deny` | dependencies | path | command · `sarif` | `cargo-deny check --format sarif --manifest-path={target}/Cargo.toml` (attached target, so no `--` is inserted) — `--format sarif` **unverified**; --offline exists per `specs/tool-expansion/tool-catalogue.md:54` | 0, 1 (**unverified**) | 120 s default | `cargo install cargo-deny` | Apache-2.0 OR MIT · opt-in (Rust toolchain) | raw SARIF evidence | host-only |
| 30 | `govulncheck` | dependencies | path | command · `sarif` | `govulncheck -format sarif ./...` (`cwd: target`) — flag **unverified** (`-format sarif` lowercase per upstream convention, confirm) | 3 on findings, 0 clean (**unverified**) | `timeoutMs: 180000` | `go install golang.org/x/vuln/cmd/govulncheck@latest` | BSD-3-Clause · opt-in (no Go target → non-zero, and reaches vuln.go.dev) | raw SARIF evidence | host-only |

**Container decision (all 13): host-only for Wave 1.** The image stays at the 15 adapters it bundles
(`Dockerfile:1`, `container/versions.json:42-310`). Why: each added tool needs a pinned version and
sha256 (or pypi pin) in `container/versions.json` and a `ARG …_VERSION` in `Dockerfile:4-20`; three
need extra runtimes; the container smoke asserts 16 doctor rows from `docker/smoke-config.json`
(`scripts/container-smoke.sh:49-60`). Container inclusion is a named follow-up (Q2), not part of this
increment.

**Offline behaviour.** `pnpm test:e2e` uses `--plugin lab` only (`docs/tools.md:317-318`) and is
unchanged. pip-audit queries PyPI/OSV and govulncheck reaches vuln.go.dev; both are documented in
"Network and database notes" (`docs/tools.md:310-325`) next to trivy/osv-scanner, which may download
their databases the same way. cargo-deny is documented with --offline as a `plugins.args` extra; no
adapter passes an offline flag by default except where the tool's own no-network mode exists
(--no-validate on Kingfisher/Titus, --no-git-equivalent `git` mode choice on gitleaks).

**Landing-page tool list and byte budget (decided).** The page's tool-count lines are
`docs/index.html:8`, `:11`, `:17`, `:27`, `:38`, `:74`, `:126` and `:129` (they read 28 now and read
15 before this change), and the tool table sits at `docs/index.html:126-129`; the docs-site
validator's `V5-content` only checks that each of the 16 `TOOL_IDS` (`src/docs-site.ts:20-37`)
appears as a lowercase plain-text substring of the page (`src/docs-site.ts:314-318`) — it does not
require a table row per tool. Budget headroom was 20 480 − 16 015 = 4 465 bytes (`src/docs-site.ts:16`,
`TASKS.md:172`), so the 13 new table rows fit: T17 lists all 13 rows, updates the counts to 28, and
**leaves `TOOL_IDS` unchanged**. Fallback rule if the page ever exceeds the budget: any collapsed
summary must still name all 16 `TOOL_IDS` strings and the 13 new tool names, and
`pnpm exec vitest run src/docs-site.test.ts` must pass.

**`docs/tools.md` pie counts (decided).** Before this change the pie said "default-enabled" 8 and
"opt-in" 6 (sum 14) while the table listed 13 command adapters (8 default-enabled, 5 opt-in). T16
recomputed the pie from the table after adding the 10 new command adapters; the pie is now
`docs/tools.md:49-54` with "default-enabled" : 8 (`docs/tools.md:52`) and "opt-in" : 15
(`docs/tools.md:53`), 23 command adapters in total.

### Order of increments

- **Batch A — contracts + shared-SARIF adapters (T1-T5):** the five parser ids, then Psalm, DevSkim,
  cargo-deny, govulncheck. Cheapest (one manifest + one test each,
  `specs/tool-expansion/shortlist.md:23-25`). Each task's own `verify:` passes on its own; the
  directory-walk test at `src/core/tools.test.ts:93` counts plugin manifests and fails (17) from T2
  until T15 sets 29, so a full `pnpm test` is red at that one assertion between the first new
  manifest and T15 — expected, and no adapter task bumps the count.
- **Batch B — new parsers + command adapters (T6-T11):** gitleaks-git (no new parser), grant,
  pip-audit, Kingfisher, Titus, secretlint. Each lands fixture → failing parser test → parser.
- **Batch C — code plugins (T12-T14):** Cppcheck, ShellCheck, SQLFluff. Each is three files in its
  plugin directory — manifest, entry and test (e.g. `plugins/cppcheck/index.ts` and
  `plugins/cppcheck/index.test.ts` created by T12) — shaped like `plugins/zap-baseline/plugin.json:7-24`,
  `plugins/zap-baseline/index.ts:7-15` and `plugins/gitleaks/index.test.ts:14-37`.
- **Batch D — catalogue, counts and build include (T15-T18):** `src/core/tools.test.ts` count, the
  `tsconfig.build.json` include entries and the `src/release/pack-check.ts` compiled-entry
  assertions, `docs/tools.md` together with the H1 assertion at `src/docs-pages.test.ts:460`,
  `THIRD-PARTY-NOTICES.md`, the count sweep in README/AGENTS/landing/container prose,
  `CHANGELOG.md`.
- **Batch E — close-out (T19-T20):** `TASKS.md` rows, full gate, `reviewer` and `security`.

## Open questions

1. **secretlint rule configuration (real fork).** secretlint needs a `.secretlintrc` naming a rule
   preset; the catalogue records only "JSON / SARIF formatter" (`specs/tool-expansion/tool-catalogue.md:39`)
   and no bundled-config note. OpenScan's local-first model forbids an implicit network fetch, and
   shipping a policy file is a bundled-asset decision the shortlist placed in Wave 2
   (`specs/tool-expansion/shortlist.md:38-40`). What settles it: T11 runs `secretlint --help` and one
   fixture invocation against a sample `.ts` in a temp dir, then records whether a config can be
   pointed at a preset installed with the binary (via a config written under `workDir`) or whether
   the adapter must require the target repository to carry its own `.secretlintrc` (documented in
   `docs/tools.md`, and a `plugin-error` finding when absent). T11 is not complete until the chosen
   route is asserted by a test.
2. **Container inclusion for the 13 tools (deferred).** Wave 1 ships host-only; adding any tool later
   needs a pinned version plus sha256 in `container/versions.json`, a Dockerfile `ARG`
   (`Dockerfile:4-20`), a `versions-table` row in `docs/container.md`
   (`scripts/check-versions.mjs:117-147`) and the smoke config/doctor count to move from 16
   (`docker/smoke-config.json:4-21`, `scripts/container-smoke.sh:54`). What settles it: a separate
   work package with its own plan once host-side adapters are proven.
3. **Exact flag spellings for every new tool.** The catalogue marks several flag/shape details
   `unverified` (`specs/tool-expansion/tool-catalogue.md:172-177`), and rows 4-8, 14, 16-17, 19,
   25-27, 29-30 do not record argv. Each adapter task captures the tool's real `--help` and one real
   output as the fixture before its parser or manifest is finalised. When the binary is absent on the
   work host, the task's executor installs it with the manifest's own `install.hint` (operator-side —
   the product never installs tools) or records the exact command and error as the blocker in its
   `TASKS.md` row; a fixture is never hand-written. What settles it: the fixture run recorded in the
   task's test file (inline fixture, following `plugins/gitleaks/index.test.ts:27-36`).

## File-by-file change list

Core contract (modified):

- `src/core/plugin.ts:32-52` — add five `ParserId` members: `kingfisher-json`, `titus-json`,
  `secretlint-json`, `grant-json`, `pip-audit-json`.
- `src/core/schema.ts:22-43` — add the same five to `ParserIdSchema`.
- `src/core/parsers/index.ts:67-92` — import and register the five parsers in `PARSERS`.
- `src/core/schema.test.ts:91-107` — add the five ids to the accepted-parser list.
- `src/core/tools.test.ts:92-93` — test title and `toHaveLength(29)` (the pre-change count was 16).
- `tsconfig.build.json:12-23` — add `plugins/cppcheck/index.ts`, `plugins/shellcheck/index.ts`,
  `plugins/sqlfluff/index.ts` to `include`, so `scripts/build.mjs` emits
  `dist/plugins/<id>/index.js` for each code-plugin manifest's `entry: "./index.js"` (T12-T14).
- `src/release/pack-check.ts:85-90` — add `dist/plugins/cppcheck/index.js`,
  `dist/plugins/shellcheck/index.js`, `dist/plugins/sqlfluff/index.js` to the `required` list so
  `pnpm run check:pack` catches a missing compiled code-plugin entry (T15).
- `src/docs-pages.test.ts:460` — the tools-page H1 assertion now expects `"28"` (T16); the mermaid
  fence map and page set in the same file stay unchanged.

New parser files (+ tests):

- `src/core/parsers/kingfisher.ts`, `src/core/parsers/kingfisher.test.ts`
- `src/core/parsers/titus.ts`, `src/core/parsers/titus.test.ts`
- `src/core/parsers/secretlint.ts`, `src/core/parsers/secretlint.test.ts`
- `src/core/parsers/grant.ts`, `src/core/parsers/grant.test.ts`
- `src/core/parsers/pip-audit.ts`, `src/core/parsers/pip-audit.test.ts`

New plugin directories:

- `plugins/psalm/plugin.json`, `plugins/psalm/index.test.ts`
- `plugins/devskim/plugin.json`, `plugins/devskim/index.test.ts`
- `plugins/cargo-deny/plugin.json`, `plugins/cargo-deny/index.test.ts`
- `plugins/govulncheck/plugin.json`, `plugins/govulncheck/index.test.ts`
- `plugins/gitleaks-git/plugin.json`, `plugins/gitleaks-git/index.test.ts`
- `plugins/grant/plugin.json`, `plugins/grant/index.test.ts`
- `plugins/pip-audit/plugin.json`, `plugins/pip-audit/index.test.ts`
- `plugins/kingfisher/plugin.json`, `plugins/kingfisher/index.test.ts`
- `plugins/titus/plugin.json`, `plugins/titus/index.test.ts`
- `plugins/secretlint/plugin.json`, `plugins/secretlint/index.test.ts`
- `plugins/cppcheck/plugin.json`, `plugins/cppcheck/index.ts`, `plugins/cppcheck/index.test.ts`
- `plugins/shellcheck/plugin.json`, `plugins/shellcheck/index.ts`, `plugins/shellcheck/index.test.ts`
- `plugins/sqlfluff/plugin.json`, `plugins/sqlfluff/index.ts`, `plugins/sqlfluff/index.test.ts`

Code plugins stay self-contained (no new `plugins/_lib/*` module), so the `_lib` entry at
`src/release/pack-check.ts:86` is untouched; its `readdirSync` at `src/release/pack-check.ts:55-59`
picks up every new `plugin.json` automatically, while the three compiled code-plugin entries are
added to `required` explicitly (T15, above) because `tsconfig.build.json:12-23` enumerates
code-plugin entries rather than globbing them.

Docs (modified; no new docs page, so `src/docs-pages.ts:6-28` is unchanged):

- `docs/tools.md` — front matter `title`/`description` (`:3-4`), H1 (`:6`), add 13 rows to the table
  (`:17-47`, now rows `:19-46`), recompute the pie (`:49-54`), add short prose entries for the new
  tools under "Why some tools are not default-enabled" (`:277-308`), extend "Network and database
  notes" (`:310-325`) for pip-audit and govulncheck, rephrase the container sentence (`:259`) so 15
  refers to the adapters the image bundles while the catalogue counts 28 tool adapters. **No new
  mermaid diagram blocks** (keeps the fence map in `src/docs-pages.test.ts` unchanged).
- `THIRD-PARTY-NOTICES.md:13-42` — 13 new table rows (now `:30-42`) with plugin id, tool, homepage
  and SPDX licence (Cppcheck and ShellCheck `GPL-3.0-or-later`; cargo-deny `Apache-2.0 OR MIT`;
  govulncheck `BSD-3-Clause`; the rest as the table above); add the note at `:54-56` that Cppcheck
  and ShellCheck are GPL-3.0-or-later and invoked as separate local binaries (hadolint pattern
  `:60-61`), and the dual-licence note at `:57`.
- `CHANGELOG.md:7` — add entries under the existing `## [Unreleased]` heading (do not add a second
  heading) listing the 13 adapters, the 5 parser ids and the count change. Do not edit the
  historical entries from `CHANGELOG.md:21` (the `## [1.0.2]` heading) onward.
- `README.md:8`, `:32`, `:217`, `:219`, `:301` — 28 tool adapters (23 command + 5 code) plus lab = 29
  plugins; the container sentence keeps 15 as the bundled subset; add the 13 rows to the "complete
  tool catalogue" table (`README.md:303-333`) and the coverage matrix (`README.md:335-351`).
- `AGENTS.md:87`, `:104` — adapter composition and container line.
- `Dockerfile:1` — the header comment now names the 15 bundled tool adapters (image unchanged; no
  install-stage edits).
- `docs/container.md:8`, `docs/release.md:70` — same wording change only; version table untouched.
- `docs/index.html:8,11,17,27,38,74,126,129` — tool count and the 13 new table rows per the
  landing-page rule in the Decision (`TOOL_IDS` unchanged); those lines now read 28.
- `docs/_config.yml:3`, `docs/owasp-top10-2025.md:4`, `:8`, `docs/sarif-report.md:4`, `:6`, `:8`,
  `docs/llms.txt:3`, `:11` — 15 → 28 and the adapter composition line.
- `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md:568` — the count sentence only;
  guide PDFs are not regenerated in this increment.
- `TASKS.md` — new work package 19 rows (see Tasks, T19).

Explicitly unchanged: `openscan.config.json`, `src/core/presets.ts`, `container/versions.json`,
`Dockerfile:4-120`, `docker/smoke-config.json`, `scripts/container-smoke.sh`, `scripts/check-versions.mjs`,
`package.json`, docs historical plan pages (`specs/**`, `docs/openscan-*-plan.md`, `docs/plan-*.md`).

## Test plan

Tool-first per adapter (the order `specs/ai-assistance/plan.md:130-160` models): capture the real
output for a tiny sample → write a failing parser/manifest test with that fixture inline → implement
the manifest or parser → run the test. No output schema is invented; an unavailable binary is
installed via the manifest's own install hint (operator-side) or the task records the exact blocker
(Q3).

Per-mode proof:

- Parser units (e.g. `src/core/parsers/kingfisher.test.ts`): fixture parses to the expected rule/severity/file/line;
  a malformed document throws a fixed string; `assertJsonDepth` applies through `parseOutput`
  (`src/core/parsers/index.ts:102-106`).
- Manifest units (e.g. `plugins/kingfisher/index.test.ts`, shape `plugins/gitleaks/index.test.ts:14-37`): valid
  `PluginManifestSchema` parse, expected id/kind/binaries/links, argv contains the redaction flag for
  secrets tools and no shell metacharacter path, a test that `withTargetSeparator(argv)` after
  substitution equals the intended argv (attached target: no inserted `--`; trailing standalone
  `{target}`: exactly one `--` before it; precedent `docs/openscan-release-plan.md:345`), and one
  parser fixture through `parseOutput`. A skipped-when-absent integration test pins the binary's
  version/help exit code (`plugins/gitleaks/index.test.ts:39-48`).
- Redaction proof for every secrets adapter (gitleaks-git, Kingfisher, Titus, secretlint): a fixture
  carrying a synthetic token is parsed and `JSON.stringify(findings)` is asserted **not** to contain
  the token (pattern `plugins/gitleaks/index.test.ts:35`), and the parser source contains no
  `String(error)`/raw-output interpolation in thrown errors.
- GPL manifest proof: Cppcheck and ShellCheck manifests carry `links.license` `GPL-3.0-or-later` and a
  `THIRD-PARTY-NOTICES.md` row exists for them (asserted in the docs task).
- Code plugins: unit tests drive each plugin's own test (e.g. `plugins/cppcheck/index.test.ts`) against a stub `RunContext` (as the lab/zap tests do);
  no shell; shellcheck file discovery asserted on a temp fixture tree (`.sh`, shebang, non-shell file
  ignored, empty tree → zero findings); SQLFluff test asserts `ctx.args` are placed before the target
  and a --dialect override replaces the default `--dialect ansi`.
- Build include: `tsconfig.build.json:12-23` lists the three code-plugin entries; after
  `pnpm run build` each `dist/plugins/<id>/index.js` exists, and `pnpm run check:pack` requires the
  three compiled entries in the tarball (T15).
- Docs: `src/docs-pages.test.ts` (fence map unchanged, tools-page H1 assertion "28"),
  `src/docs-site.test.ts` (landing content, all 16 `TOOL_IDS` present, budget),
  `node scripts/check-marketing-claims.mjs`.
- Offline: the 13 adapter integration tests skip when the binary is absent; `pnpm test:e2e` still runs
  `--plugin lab` only.

Invariant → proof:

| must-never | proof |
|---|---|
| Secret value in a finding | secrets parser fixtures assert the synthetic token is absent from serialized findings |
| Raw tool output in findings or trace | parsers copy only rule/id/message/file/line; raw stays in evidence files |
| A tool installed by OpenScan | every manifest has `install.hint`; no spawn in the adapter code; `plugin-unavailable` path untouched (`src/core/runner.ts:361-372`) |
| A shell | argv arrays only; code plugins call `ctx.exec` with arrays |
| Invented output schema | fixture captured from the real tool in each adapter task (Q3) |
| Code-plugin entry missing from the build | `tsconfig.build.json:12-23` includes the three entries; T15 asserts `dist/plugins/<id>/index.js` and adds them to `pack-check`'s required list (`src/release/pack-check.ts:85-90`) |
| Count drift | `src/core/tools.test.ts` 29; docs task `node -e` checks; `pnpm run check:versions` unchanged |
| Container silently changed | `Dockerfile` install stages, `container/versions.json` and `check:versions` untouched; only the `Dockerfile:1` comment wording changes |

## Verification commands

1. `pnpm test` — all unit/manifest/parser suites, including the 13 new plugin tests and the updated
   `src/core/tools.test.ts` (29 plugins).
2. `pnpm typecheck` — strict TypeScript over `src`, `plugins`, `templates`, with
   `verbatimModuleSyntax` and no `any`.
3. `pnpm --filter owasp-lab test` — the 21 lab contract tests are unchanged.
4. `pnpm test:e2e` — the offline release end-to-end check stays `--plugin lab` on
   `targets/owasp-lab`; proves no new adapter needs network to ship.
5. `pnpm run check:pack` — the tarball contains every new `dist/plugins/<id>/plugin.json` (discovered
   by `src/release/pack-check.ts:55-59`), the three compiled code-plugin entries
   `dist/plugins/{cppcheck,shellcheck,sqlfluff}/index.js` (required explicitly at
   `src/release/pack-check.ts:85-90` — this is what proves `tsconfig.build.json:12-23` was extended),
   no uncompiled sources, and the packed bin still runs.
6. `pnpm run check:versions` — the container versions contract is unchanged and still consistent
   (`Dockerfile`, `docs/container.md`, `package.json`).
7. `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` — docs fence map unchanged, page
   set unchanged, landing content and byte budgets pass.
8. `node scripts/check-marketing-claims.mjs` — no prohibited claim introduced by the new prose.
9. `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` — the work
   package's rows 19.1-19.6 are `done` and 19.7 (post-merge verification) is `awaiting you`
   (non-actionable), so the check exits 0; the legend is `TASKS.md:5`.
10. `python3 ~/.config/opencode/bin/plan-gate.py specs/tool-expansion/wave1-plan.md` — this plan's
    citations resolve and the seven sections are present.
11. `reviewer` over the review packet (`python3 ~/.config/opencode/bin/review-packet.py --base HEAD
    --file <changed files>`) and `security` over `plugins/*/plugin.json`, `plugins/*/index.ts`,
    `src/core/parsers/*.ts` — the change touches secrets redaction and tool invocations.

## Risks and rollback

- **Secret leakage through findings or stderr.** Every secrets parser is tested to drop the value
  (fixtures carry a synthetic token only, never a real one). Residual: a tool that prints a secret to
  stderr can reach a `plugin-error` finding's stderr tail; mitigation is `--redact` /
  --no-validate / masked default where the tool has them, and documenting the residual in
  `docs/tools.md`. Never a real credential in fixtures.
- **Invented schemas.** Mitigated by Q3's fixture-first rule; a task whose binary is absent is
  installed via its install hint (operator-side) or records the blocker rather than writing a parser
  from the catalogue text.
- **Broken published package (code-plugin entry not emitted).** `tsconfig.build.json:12-23`
  enumerates code-plugin entries and `check:pack` did not require them before; T15 adds the three
  includes, asserts `dist/plugins/<id>/index.js` after a build and adds them to
  `src/release/pack-check.ts:85-90` so `pnpm run check:pack` fails if they are missing.
- **Count drift across 15+ surfaces.** One sweep task (T17) plus the `src/core/tools.test.ts` count test and
  the docs-site tests; `check-marketing-claims` guards prose claims. Between the first new manifest and
  T15, `pnpm test` is expected to fail only at `src/core/tools.test.ts:93` (17 ≠ 16).
- **Landing-page byte budget.** 4 465 bytes of headroom exists (`TASKS.md:172`,
  `src/docs-site.ts:16`) so the 13 rows fit; the fallback rule in the Decision keeps every `TOOL_IDS`
  string on any collapsed summary, asserted by `src/docs-site.test.ts`.
- **Fixture tests trying to go online.** Secrets/SAST fixtures are inline strings; integration tests
  are skipped when the binary is absent; `pnpm test:e2e` stays on `--plugin lab`.
- **A code plugin timing out on a large target.** Code plugins carry the 300 s default
  (`AGENTS.md` command notes) and the `ctx.signal` abort; docs state the limit.

Rollback: additive and reversible — nothing migrates, nothing deploys, the container and npm package
artefacts are unchanged by content except the new plugin files. To abandon: `git revert` the merge
commit (or per batch, revert that batch's commit); deleting a plugin directory and its parser
registration restores the 16-plugin tree. No data is written outside `.openscan/` generated runs, and
those are gitignored.

## Tasks

1. **T1 · Contracts: five new parser ids.** Add failing cases to `src/core/schema.test.ts:91-107` for
   `kingfisher-json`, `titus-json`, `secretlint-json`, `grant-json`, `pip-audit-json`, then extend
   `ParserId` (`src/core/plugin.ts:32-52`) and `ParserIdSchema` (`src/core/schema.ts:22-43`).
   blocked by: none
   verify: `pnpm exec vitest run src/core/schema.test.ts`
2. **T2 · Psalm adapter (shared sarif).** Run `psalm --help` and one real run on a tiny PHP fixture
   (if the binary is absent, install it with the manifest's hint first — Q3); record the SARIF flag
   and exit codes, write `plugins/psalm/plugin.json` and `plugins/psalm/index.test.ts` with the
   captured SARIF inline plus a test that `withTargetSeparator(argv)` leaves the substituted argv as
   intended; add the `docs/tools.md` table row. `src/core/tools.test.ts:93` stays red (17) until T15
   — do not bump the count here.
   blocked by: T1
   verify: `pnpm exec vitest run plugins/psalm/index.test.ts`
3. **T3 · DevSkim adapter (shared sarif).** Capture real `devskim analyze --help` and SARIF output;
   write `plugins/devskim/plugin.json` with argv `devskim analyze -f sarif -O - -I{target}` (attached
   target, so no `--` is inserted) and `plugins/devskim/index.test.ts` asserting the captured SARIF
   parses through `sarif` and that `withTargetSeparator(argv)` after substitution equals the intended
   argv; add the table row.
   blocked by: T1
   verify: `pnpm exec vitest run plugins/devskim/index.test.ts`
4. **T4 · cargo-deny adapter (shared sarif).** Capture real `cargo-deny check --help` SARIF output on
   a tiny Rust fixture crate (its manifest is the target's own file, not a planned repo path); write
   `plugins/cargo-deny/plugin.json` and `plugins/cargo-deny/index.test.ts` with the captured SARIF
   fixture and a `withTargetSeparator(argv)` assertion (the target is attached inside
   `--manifest-path={target}/Cargo.toml`, so no `--` is inserted); add the table row.
   blocked by: T1
   verify: `pnpm exec vitest run plugins/cargo-deny/index.test.ts`
5. **T5 · govulncheck adapter (shared sarif).** Capture real `govulncheck -h` and SARIF output on a
   tiny Go module; record the findings exit code; write `plugins/govulncheck/plugin.json` and
   `plugins/govulncheck/index.test.ts` with the captured SARIF fixture and a
   `withTargetSeparator(argv)` assertion; add the table row.
   blocked by: T1
   verify: `pnpm exec vitest run plugins/govulncheck/index.test.ts`
6. **T6 · gitleaks git-mode adapter (existing parser).** Confirm `gitleaks git --help` against a git
   fixture repository; write `plugins/gitleaks-git/plugin.json` (`gitleaks-json`, `--redact`,
   `--exit-code 0`, `timeoutMs: 300000`) and `plugins/gitleaks-git/index.test.ts` asserting the
   existing parser drops the secret from a git-mode report fixture and that `withTargetSeparator(argv)`
   after substitution leaves `--source={target}` attached with no stray `--`; add the table row.
   blocked by: none
   verify: `pnpm exec vitest run plugins/gitleaks-git/index.test.ts`
7. **T7 · grant adapter and `grant-json` parser.** Capture real `grant check --help` and JSON output;
   write a failing `src/core/parsers/grant.test.ts`, then `src/core/parsers/grant.ts`, register it in
   `src/core/parsers/index.ts:67-92`, write `plugins/grant/plugin.json` with argv
   `grant check -o json {target}` (flags first; the runner inserts `--` before the trailing target)
   and `plugins/grant/index.test.ts` asserting `withTargetSeparator(argv)` after substitution equals
   `grant check -o json -- <target>`; add the table row.
   blocked by: T1
   verify: `pnpm exec vitest run src/core/parsers/grant.test.ts plugins/grant/index.test.ts`
8. **T8 · pip-audit adapter and `pip-audit-json` parser.** Capture real `pip-audit -h` and JSON output
   (confirm --path or `-r`); write the failing parser test, `src/core/parsers/pip-audit.ts`, register
   it, write `plugins/pip-audit/plugin.json` with argv `pip-audit -f json --path={target}` (attached
   target, so no `--` is inserted; fall back to `-r {target}/requirements.txt` if --path is absent)
   and `plugins/pip-audit/index.test.ts` with a `withTargetSeparator(argv)` assertion. pip-audit's
   JSON carries per vulnerability only id/fix_versions/aliases/description — no severity or CVSS —
   so the parser sets a fixed `high` severity for a reported vulnerability id (confirm against the
   captured fixture), and `fixable: true` plus a fix-version `remediation` when `fix_versions` is
   non-empty. Document the PyPI/OSV network note; add the table row.
   blocked by: T1
   verify: `pnpm exec vitest run src/core/parsers/pip-audit.test.ts plugins/pip-audit/index.test.ts`
9. **T9 · Kingfisher adapter and `kingfisher-json` parser.** Capture real `kingfisher scan --help` and
   JSON output with --no-validate; write the failing parser test including a synthetic-token
   redaction assertion, `src/core/parsers/kingfisher.ts` (rule/message/file/line only), register it,
   write `plugins/kingfisher/plugin.json` (`timeoutMs: 300000`; argv
   `kingfisher scan --no-validate --format json {target}`, flags first and the trailing target after
   the inserted `--`) and `plugins/kingfisher/index.test.ts` asserting `withTargetSeparator(argv)`
   after substitution equals `kingfisher scan --no-validate --format json -- <target>`; add the table
   row.
   blocked by: T1
   verify: `pnpm exec vitest run src/core/parsers/kingfisher.test.ts plugins/kingfisher/index.test.ts`
10. **T10 · Titus adapter and `titus-json` parser.** As T9 for Titus: capture real output, failing
    parser test with redaction assertion, `src/core/parsers/titus.ts`, registration,
    `plugins/titus/plugin.json` with argv `titus scan --no-validate --format json {target}` and
    `plugins/titus/index.test.ts` asserting `withTargetSeparator(argv)` after substitution equals
    `titus scan --no-validate --format json -- <target>`; table row.
    blocked by: T1
    verify: `pnpm exec vitest run src/core/parsers/titus.test.ts plugins/titus/index.test.ts`
11. **T11 · secretlint adapter, `secretlint-json` parser, and the config decision (Q1).** Capture
    `secretlint --help` and a real JSON run; settle Q1 in the manifest description and docs; write
    the failing parser test with a masked-value redaction assertion, `src/core/parsers/secretlint.ts`,
    registration, `plugins/secretlint/plugin.json` (confirm the glob/target argv form against
    `--help`) and `plugins/secretlint/index.test.ts` asserting `withTargetSeparator(argv)` after
    substitution equals the intended argv; add the table row.
    blocked by: T1
    verify: `pnpm exec vitest run src/core/parsers/secretlint.test.ts plugins/secretlint/index.test.ts`
12. **T12 · Cppcheck code plugin (GPL, opt-in).** Capture real `cppcheck --help` and SARIF-on-stderr
    output; write `plugins/cppcheck/plugin.json` (`kind: "code"`, `links.license: "GPL-3.0-or-later"`),
    `plugins/cppcheck/index.ts` (exec cppcheck, parse stderr with `parseSarif`, fall back to stdout,
    write raw output to `ctx.evidenceDir` 0600), add `plugins/cppcheck/index.ts` to the `include` list
    in `tsconfig.build.json:12-23` (so `scripts/build.mjs` emits `dist/plugins/cppcheck/index.js` for
    the manifest's `entry: "./index.js"`), and write `plugins/cppcheck/index.test.ts` with a stub
    `RunContext`; add the table row and the notices row.
    blocked by: none
    verify: `pnpm exec vitest run plugins/cppcheck/index.test.ts`
13. **T13 · ShellCheck code plugin (GPL, opt-in).** Confirm `shellcheck --help` `--format=json1`;
    define shell-file discovery (`.sh`/`.bash` or a `sh`/`bash`/`dash`/`ksh`/`zsh` shebang, capped,
    empty tree → zero findings, non-shell file ignored); write `plugins/shellcheck/plugin.json`,
    `plugins/shellcheck/index.ts` and `plugins/shellcheck/index.test.ts` (temp fixture tree; JSON
    mapping; no source excerpt in findings); add `plugins/shellcheck/index.ts` to the `include` list
    in `tsconfig.build.json:12-23`; add the table row and the notices row.
    blocked by: none
    verify: `pnpm exec vitest run plugins/shellcheck/index.test.ts`
14. **T14 · SQLFluff code plugin.** Confirm `sqlfluff lint --help` (`--format json --dialect`);
    default dialect `ansi`; `ctx.args` (`src/core/plugin.ts:113`) are inserted before the target, and
    an operator `--dialect <x>` or `--dialect=<x>` replaces the default `--dialect ansi`; write
    `plugins/sqlfluff/plugin.json`, `plugins/sqlfluff/index.ts` and `plugins/sqlfluff/index.test.ts`
    (stub `RunContext`, JSON mapping, exit 0 and 1 as findings, plus a `ctx.args` dialect-override
    test asserting the argv carries the operator dialect once and before the target); add
    `plugins/sqlfluff/index.ts` to the `include` list in `tsconfig.build.json:12-23`; add the table
    row.
    blocked by: none
    verify: `pnpm exec vitest run plugins/sqlfluff/index.test.ts`
15. **T15 · Plugin-count test, build include and pack-check guard.** Update `src/core/tools.test.ts:92-93`
    to 29 with the title "all twenty-nine built-ins carry an https homepage and a non-empty valueAdd";
    add `dist/plugins/cppcheck/index.js`, `dist/plugins/shellcheck/index.js` and
    `dist/plugins/sqlfluff/index.js` (emitted by this task's `pnpm run build` once
    `tsconfig.build.json:12-23` includes the three entries) to the `required` list in
    `src/release/pack-check.ts:85-90`.
    blocked by: T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14
    verify: `pnpm exec vitest run src/core/tools.test.ts && pnpm run build && test -f dist/plugins/cppcheck/index.js && test -f dist/plugins/shellcheck/index.js && test -f dist/plugins/sqlfluff/index.js`
16. **T16 · `docs/tools.md` counts, pie and sections + notices + docs-pages H1.** Update the front
    matter, H1, table, recompute the pie (`docs/tools.md:49-54`) to 8 default-enabled / 15 opt-in / 23
    total command adapters (the pie decision in the Decision), extend the opt-in reasons (`:277-308`)
    and the network notes (`:310-325`), reword the container sentence (`:259`), update the tools-page
    H1 assertion at `src/docs-pages.test.ts:460` so it expects "28", and add the 13 rows and GPL note
    to `THIRD-PARTY-NOTICES.md`.
    blocked by: T15
    verify: `node -e "const fs=require('fs');const t=fs.readFileSync('docs/tools.md','utf8');for(const s of ['28 open-source','23 command adapters','\"opt-in\" : 15','\"default-enabled\" : 8'])if(!t.includes(s)){console.error(s);process.exit(1)}const n=fs.readFileSync('THIRD-PARTY-NOTICES.md','utf8');for(const s of ['cppcheck','shellcheck','kingfisher','titus','secretlint','grant','pip-audit','cargo-deny','govulncheck','psalm','devskim','gitleaks-git'])if(!n.includes(s))process.exit(1)" && pnpm exec vitest run src/docs-pages.test.ts`
17. **T17 · Count sweep across prose and landing.** Update `README.md` (`:8,:32,:217,:219,:301`, plus
    the "complete tool catalogue" table `:303-333` and the coverage matrix `:335-351` with the 13 new
    rows), `AGENTS.md` (`:87,:104`), `Dockerfile:1`, `docs/container.md:8`, `docs/release.md:70`,
    `docs/index.html` (`:8,:11,:17,:27,:38,:74,:126,:129` — add the 13 rows; `TOOL_IDS` unchanged,
    per the landing-page rule in the Decision), `docs/_config.yml:3`, `docs/owasp-top10-2025.md:4,:8`,
    `docs/sarif-report.md:4,:6,:8`, `docs/llms.txt:3,:11`, and
    `docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md:568`.
    blocked by: T16
    verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts && node scripts/check-marketing-claims.mjs`
18. **T18 · CHANGELOG.** Add entries under the existing `## [Unreleased]` heading at
    `CHANGELOG.md:7` (do not add a second heading) naming the 13 adapters, 5 parser ids and the
    16 → 29 plugin count; leave the historical entries from `CHANGELOG.md:21` (the `## [1.0.2]`
    heading) onward untouched.
    blocked by: T16
    verify: `node -e "const fs=require('fs');const t=fs.readFileSync('CHANGELOG.md','utf8');if(t.split('## [Unreleased]').length!==2)process.exit(1);for(const s of ['psalm','shellcheck','kingfisher','gitleaks-git','govulncheck'])if(!t.includes(s))process.exit(1)"`
19. **T19 · TASKS.md work package 19.** Append a `## Work package 2026-12-16 · Tool expansion Wave 1`
    section to `TASKS.md` with rows 19.1-19.7 in the legend (`TASKS.md:5`): 19.1 contracts and Batch A
    (T1-T5), 19.2 Batch B command adapters (T6-T11), 19.3 Batch C code plugins (T12-T14), 19.4
    count/build include test and docs (T15-T18), 19.5 full verification gate (T20), 19.6 review and
    security gates (T20), recording each gate's measured output once run, and 19.7 post-merge
    verification (post-merge re-run of `pnpm test`, `pnpm test:e2e`, `pnpm run check:pack`, `docs-site`
    smoke on the merged tree) whose status stays `awaiting you` (operator-owned, non-actionable).
    Rows 19.1-19.6 move `ready` → `done` as each gate passes, so
    `plan-state.py --require-complete` passes with only the `awaiting you` row open.
    blocked by: T17, T18
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`
20. **T20 · Full gate over the final bytes.** Run verification commands 1-11, then dispatch
    `reviewer` and `security` over the review packet; record the verdicts in row 19.6 and close
    rows 19.1-19.6.
    blocked by: T19
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && node scripts/check-marketing-claims.mjs && python3 ~/.config/opencode/bin/plan-gate.py specs/tool-expansion/wave1-plan.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
