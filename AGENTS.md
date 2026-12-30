# AGENTS.md — OpenScan

OpenScan 1.2.0 is a local, plugin-driven security scanner over open-source tools
(`package.json` name `@simonmak-ascent/openscan`, MIT licence in `LICENSE`). Node >= 24, pnpm only
(`pnpm@10.30.3`), `zod` is the only runtime dependency. Never use npm/yarn.

## Commands

```bash
pnpm install
pnpm test                      # vitest run — root suite (framework, adapters, web, CLI)
pnpm typecheck                 # tsc --noEmit        (no lint/format config)
pnpm --filter owasp-lab test   # the 21 lab tests — unchanged contract
pnpm test:e2e                  # offline release end-to-end check on targets/owasp-lab
pnpm run check:pack            # pnpm pack → tarball assertions → runs the packed bin via a symlink
pnpm run check:versions        # container/versions.json vs Dockerfile/docs/package/installed tools
pnpm run check:marketing       # claim guard over the docs/README (no unverifiable claims)
pnpm run check:ai-eval         # offline AI triage harness self-test (fake provider, no network)
pnpm run test:container        # bash scripts/container-smoke.sh (builds and checks the image)
pnpm run build                 # compile runtime TS to dist/ (also runs via prepack)
node src/cli.ts doctor [--json]
node src/cli.ts serve          # read-only loopback UI on 127.0.0.1:3001
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
pnpm exec vitest run src/core/runner.test.ts -t "never spawns"   # single file / test pattern
pnpm run bench                 # bench sweep: every gate + the self-test (prints BENCH_SELFTEST_OK)
pnpm run bench -- --gate rss   # one gate (inventory|rss|deadline|batch|cache)
pnpm run bench -- --self-test  # proves the harness can pass AND fail (doubled sleep fails 1.5x)
CONTRACT_UPDATE=1 pnpm test:e2e   # rewrite goldens after a deliberate contract/PDF change
node scripts/generate-example-reports.mjs   # rebuild docs/examples from a real lab scan
```

- CI (`.github/workflows/ci.yml`) runs typecheck, the root suite, the lab suite, e2e, pack,
  versions, docs smoke, marketing and example-report checks on every PR; the container job runs
  only on `workflow_dispatch`. No lint/format step exists.
- `pnpm test <paths>` filters to matching files, but `pnpm test -- <paths>` forwards the `--`: vitest
  then stops treating the paths as file filters and the whole root suite runs. For one file:
  `pnpm exec vitest run <file>`.
- Workspace: `pnpm-workspace.yaml` owns `targets/*` (the lab is its own package). Root vitest and
  tsconfig exclude `targets`; root tsconfig includes `src`, `plugins`, `templates`, `vitest.config.ts`.
- File-size ratchet (`src/structure/file-size.test.ts`): 400 lines per source file. `ALLOWLIST`
  pins pre-existing debt by exact size (`docs-pages.ts` 770, `docs-pages.test.ts`, `cli.test.ts`);
  a new oversized file fails, and a file that drops to 400 lines or fewer must have its entry
  removed in the same change. Split by concern, never by bumping the allowlist.
- TypeScript settings that bite: `allowImportingTsExtensions` (source imports carry `.ts`),
  `verbatimModuleSyntax` (type-only imports need `import type`), `erasableSyntaxOnly` (no enums,
  namespaces, constructor parameter properties), `strict`, no `any`.

## Architecture facts worth knowing

- Node runs `.ts` directly in a checkout, but **Node refuses type-stripping inside `node_modules`**;
  the published `bin.openscan` is compiled `dist/src/cli.js`. `prepack` runs `scripts/build.mjs`
  (`tsc -p tsconfig.build.json` → `dist/`, copies each `plugins/*/plugin.json` rewriting a `.ts`
  code entry to `.js`, copies `src/web/public` → `dist/src/web/public` and `templates` →
  `dist/templates`, chmods the bin). `dist/` is gitignored; never ship `src/`, `plugins/`, tests,
  `targets/`, `.openscan/`, `evidence/` or `.env*`.
- `src/cli.ts` `isMain` compares `fs.realpathSync` of `process.argv[1]` and `import.meta.filename`
  because package managers install the bin as a symlink; don't revert to `path.resolve` equality.
- Plugin discovery: `registryFromConfig` prepends `builtinPluginsDir()` (`plugins/` in a checkout,
  `dist/plugins/` in the package) unless the configured `pluginDirs` already include it (so setting
  `pluginDirs` does not replace the built-ins); `resolvePluginDirs` treats `dist/plugins` and its
  sibling `plugins` as the same set, so a compiled CLI inside the checkout doesn't double-load.
  Duplicate plugin ids need `plugins.override`.
  `plugins init` finds the template package-relatively (`dist/templates` when compiled), and the
  template in `templates/plugin/` is intentionally self-contained (no imports from `src/core`).
- Contract: `PluginManifest` in `src/core/plugin.ts`, Zod strict schemas in `src/core/schema.ts`
  (`schemaVersion: 1`). Command adapters declare `argv`, a parser id and `exitCodes`; code plugins
  default-export `{ run(ctx) }` from `index.ts`. Adding a parser id means updating `ParserId`,
  `ParserIdSchema` and `PARSERS` (`src/core/parsers/index.ts`).
- Argv rules: no shell ever. The runner itself inserts `--` before a standalone `{target}` (an
  explicit `--` in the manifest is not duplicated), so manifests may use a standalone `{target}`
  with or without their own `--` (e.g. `bandit ... -- {target}`), or an attached form when the
  target is attached to a flag (`--directory={target}`, `dir:{target}`, `-t{target}`);
  `{target}`/`{host}`/`{workDir}`/`{evidenceDir}`/`{pluginDir}` substitution is single-pass.
- Runner (`src/core/runner.ts`): env allowlist (`PATH`/`HOME`/`LANG`/`TMPDIR` + manifest `env` +
  `OPENSCAN_*`); a code plugin may pass per-call `env` entries to `ctx.exec`, merged over that
  allowlist, caps 10 MiB stdout / 1 MiB stderr, timeout kills the process group (SIGTERM then
  SIGKILL), code plugins time out at 300 s by default (`scan.codeTimeoutMs` configures it) and are interruptible (CLI wires SIGINT/SIGTERM). A
  missing binary produces one `plugin-unavailable` finding quoting `install.hint` and **never
  spawns** — OpenScan never installs tools. DAST plugins need `--allow-active`; non-loopback URLs
  need `--allow-remote`. A `--authorization` record is an additional bound (host/port/path/window
  enforced; methods/rate recorded only), never a bypass: the flags stay mandatory. Preflight rejects hostile target names and symlinks escaping the target
  (only links into the target's own ancestor pnpm workspace store are allowed); JSON depth cap 64;
  evidence files 0600 (`O_EXCL|O_NOFOLLOW`) in 0700 dirs.
- Secrets: secret-scanner findings never contain the secret value (gitleaks/trufflehog redact into
  findings; bandit B105/B106/B107 and `hardcoded_password*` messages are redacted; bandit `code`
  excerpts are never copied). Note `plugin-error` findings quote the last 2 KB of raw stderr and
  code-plugin exceptions are interpolated into `plugin-error`, so tools/plugins must not print
  secrets to stderr. Parser errors throw fixed strings with no `String(error)`/raw-output excerpt so
  raw stdout cannot leak into findings or `trace.jsonl`. Never read or commit `.env*`; `.openscan/`
  and `evidence/` are gitignored generated data.
- Findings (`src/core/findings.ts`): one schema, per-tool severity table, CWE → OWASP Top 10:2025
  (`A05:2025`; raw overrides may be bare or year-qualified), fingerprint dedupe (max severity,
  unioned cwe/evidence, corroboration sums). Relevance is a documented lexicographic order
  (severity → confidence → corroboration → fixable → newSinceBaseline), not a composite score;
  tool-status findings (`plugin-*` rules and `scope-refused`) sort last regardless of severity.
  Baseline is the latest completed run matching the full target locator (`id`+`kind`+`path`/`url`);
  `newSinceBaseline` is omitted when no baseline exists.
- Run store `.openscan/runs/<runId>/`: `run.json` (tools[], reportFormats[], plugin manifest
  SHA-256), `findings.json`, `trace.jsonl` (500-char data cap, no raw stdout, `plugin-checkpoint`
  with `data.name = plugin:<event>`), per-plugin logs and `work/<plugin>/`. `scan` passes
  `reportFormats: [format]`.
- Incremental cache (`scan.cache`, default off; `src/core/cache.ts`): an exact seven-part key, a
  bounded LRU store, and entries that never outlive the run store (`pruneCacheDir` in
  `src/core/cache.ts`, called via `pruneRootCache` in `src/core/run/run-scan.ts`, drops entries
  older than the oldest kept run). A command adapter that can emit raw secret values **must**
  declare `capabilities: ["secrets"]`: that declaration is the only thing excluding it from the
  cache, so a missing one persists secrets in `.openscan/cache` after the evidence is pruned.
- PDF report (`src/core/report/pdf.ts` layout + `pdf-writer.ts` writer): deterministic and
  zero-dependency (no creation date, sorted inputs, uncompressed streams so tests read the text
  back). It has contents/outline/metadata/header-footer, a severity dashboard, numbered findings
  with an index, scope-and-method and a glossary. `src/e2e/golden/lab-report.pdf.sha256` hashes a
  normalised render (`src/e2e/contract.ts` `pinReportForRender`/`normalisePdf`): after a deliberate
  layout change run `CONTRACT_UPDATE=1 pnpm test:e2e` and regenerate `docs/examples/`, and never
  leave a printed field unpinned (a path-length or run-history difference changes the hash).
- CLI layout: `src/cli.ts` is the dispatcher + `help`; command bodies live in `src/cli/`
  (`scan-command.ts`, `ai-command.ts`). Tests import `{ main, parseArgs, aiEvalCommand }` from
  `cli.ts`, so keep those re-exports.
- Web UI (`src/web/server.ts`): loopback bind, read-only (405 on non-GET), every `/api/*` requires
  loopback `Host` + same-origin/absent `Origin`/`Sec-Fetch-Site` **and** `x-openscan-request: 1`;
  CSP `object-src 'none'` and `nosniff` on every response; static files live in `src/web/public`
  (compiled to `dist/src/web/public`); UI renders with `textContent`. Keep it read-only — a
  state-changing route would need a per-launch token.
- AI assistance (`src/core/ai/`): opt-in and advisory only. `ai explain <runId>` projects a
  redacted finding whitelist (never evidence, logs or source) to an OpenAI-compatible endpoint and
  writes `ai/annotations.json` (schema v2 with prompt/rubric versions; v1 stays readable) plus
  `summary.md` under the run directory; it never touches findings, severity, baseline or exit
  codes. Loopback `http(s)` needs no consent, any other host needs `https` and `--allow-egress`
  (or `safety.allowEgress`), and the key is named by `--api-key-env`, never stored. `ai eval
  --self-test` is the offline harness gate; `docs/ai-assistance.md` is the operator contract.
- Adapters: 45 command adapters + the `zap-baseline`, `zap-full`, `kics`, `wapiti`, `nikto`, `kubescape`, `kube-score`, `spotbugs`, `cppcheck`, `shellcheck`, `sqlfluff`, `syft`, `cdxgen`, `cyclonedx`, `schemathesis`, `yara-x`, `attack` and `capa` code plugins + the `lab` code plugin (62 tool adapters, 64 plugins). Default enable list (`openscan.config.json`):
  semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit, njsscan. Opt-in ones have real
  reasons: gosec exits non-zero on non-Go targets, hadolint needs a root `Dockerfile`, trufflehog
  is heavy/AGPL, grype/checkov/zap-baseline need network/Docker assets. Adapter tests use a
  synthetic fixture plus an integration test skipped when `!binaryAvailable(bin)`; zap-baseline is
  DAST (`exclusive`, URL-only, `-h` not `--version`); gosec reuses the `sarif` parser.
- Docs pages: every new `docs/*.md` page must be registered in `EXPECTED_DOC_PAGES`, the
  sitemap-false set and the fence-count map in `src/docs-pages.ts` / `src/docs-pages.test.ts`, and
  carry `layout`, `title` and `description` front matter, or `pnpm test` fails on D1-frontmatter.
  `docs/index.html` is the landing hub since #63; the tool catalogue table lives in
  `docs/tools.md` (rendered as `tools.html`) — do not add it back to the landing page.
- Shipping in this environment goes through the review gate: `pre-review.py --base HEAD` must
  print PASS, then a `reviewer` (and `security` for auth/secrets/dependencies) reviews a packet
  built by `review-packet.py`; any later write voids the verdict. Estate rules:
  `~/.config/opencode/AGENTS.md`; the plugin is `~/.config/opencode/plugins/review-gate`.
- Planning/state: `TASKS.md` rows must use the legend (`done` · `applied` · `ready` · `blocked by
  <row>` · `awaiting you` · `yours`); check with
  `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`. Historical
  plans are `docs/openscan-design.md`, `docs/openscan-v2-addendum.md`, `docs/openscan-release-plan.md`;
  `docs/tools.md` is the current tool catalogue; `docs/release.md` is the release checklist.
- Release: npm package is scoped `@simonmak-ascent/openscan` (the unscoped `openscan` belongs to
  another publisher) while the installed binary stays `openscan`. Publishing credentials are
  operator-owned — never put a token in the repo or transcript (use the `NODE_AUTH_TOKEN` env
  indirection). GitHub release tags are protected/immutable (`v1.0.0`, `v1.0.2` today); `main` requires PRs
  (`compliance.json`, deploy kind `none` — local-only tool).
- Container: `container/versions.json` is the single source of dependency versions; the Dockerfile
  enforces it via `scripts/check-versions.mjs` and installs the pinned tools it lists (25 of the 64
  plugins today, including `lab`: the container set; KICS, Kubescape and the adapters added later are not
  bundled) plus the lab runtime into a non-root image (`docs/container.md`; smoke: `scripts/container-smoke.sh`,
  `pnpm run test:container`). The Docker image is published to
  `ghcr.io/simonmak-ascent/openscan`; the npm package version and the image tag are kept identical
  (`1.2.0`), so a release bumps both together. OWASP ASVS 5.0 L1/L2 coverage and presets are in
  `docs/owasp-asvs.md` (`--preset owasp-l1` / `--preset owasp-l2`); the trust model and SSDF
  mapping are in `docs/threat-model.md`. `src/core/data/` holds the vendored ASVS data (derived
  crosswalk labelled as such).

## Lab target — deliberately vulnerable, do not fix

- `targets/owasp-lab/` is the demo target and its 21 tests are its contract; it is excluded from
  the npm tarball. Never deploy or expose it: the lab binds `127.0.0.1:3000` only, and the repo is
  public, so its source and flags are visible. Do not "fix" its deliberate weaknesses
  (`targets/owasp-lab/src/challenges.ts` documents each). A05-CMD and A03 really execute shell
  commands/install scripts as your user; A08 mutates `Object.prototype` until restart. Flags are
  in source (`targets/owasp-lab/src/{server,db,llm}.ts`).
- No framework: `targets/owasp-lab/src/server.ts` holds all routes; `challenges.ts` is the
  catalogue; `db.ts` uses `node:sqlite` in memory; `llm.ts` is a deterministic scripted ShopBot;
  `public/` is the UI. `ROOT` comes from `targets/owasp-lab/src/progress.ts:5`, so the whole lab
  tree moves together. Every `/api/*` and `/debug/*` request needs loopback Host + same-origin
  Origin/Sec-Fetch-Site (`crossSiteReason`) + `x-lab-request: 1`; raw curl must send the header.
- `evidence/` is gitignored generated output; tests share one server/module state and write real
  `evidence/` files; keep the `afterEach` cleanup of `Object.prototype.role`; use `resetForTests()`
  from `progress.ts`. `registry/analytics-helper.json` and `wordlist.txt` are challenge inputs, not
  test data.
