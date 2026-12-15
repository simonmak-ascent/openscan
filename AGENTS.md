# AGENTS.md — OpenScan

**OpenScan 1.0.0** is a local, plugin-driven security scanner over open-source tools
(`package.json` name `@simonmak-ascent/openscan`, MIT licence in `LICENSE`).

## Status: 1.0.0 release

- The framework is implemented and released: `src/core/` (contract, schemas, config, registry,
  runner, findings, trace, doctor, parsers, reports), `src/cli.ts`, `src/web/`, `plugins/*` (14
  command adapters plus the `lab` code plugin) and `templates/plugin/`.
- `docs/tools.md` is the complete tool catalogue; `node src/cli.ts doctor [--json]` reports every
  tool's availability, version and install hint and never installs anything.
- `docs/openscan-release-plan.md` is the 1.0.0 release plan (36 atomic tasks, rows 6.1–6.6 in
  `TASKS.md`); `docs/openscan-design.md` and `docs/openscan-v2-addendum.md` hold the earlier design
  and v2 addendum. `TASKS.md` is the only place the current row state lives, and its statuses must
  use the legend: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`.
- The OWASP lab lives unchanged in `targets/owasp-lab/` as the deliberately vulnerable demo target
  (21 tests); it is excluded from the npm package. Never create a `cyber-security` repo or move the
  clone again.
- Release checks: `pnpm test`, `pnpm typecheck`, `pnpm --filter owasp-lab test`,
  `pnpm run check:pack`, `pnpm test:e2e`; the checklist is `docs/release.md`.

## Safety (the lab is intentionally insecure)

- The GitHub repo is public by operator decision (2026-12-14), so the lab's source and flags are
  visible. Never deploy or expose the lab as a running service: it binds `127.0.0.1:3000` only.
  Do not "fix" the lab's deliberate weaknesses (`src/challenges.ts` documents each one) — they are
  the exercise.
- The A05-CMD and A03 challenges really execute shell commands and install scripts as your user; run in
  a throwaway environment if you need isolation. The A08 challenge mutates `Object.prototype` until the
  server is restarted.
- Flags are intentionally in source (`src/server.ts` `FLAGS`, plus `src/db.ts` and `src/llm.ts`).
  Grep `FLAG{` if you need spoilers.

## Commands

Requires Node >= 24 and pnpm (`packageManager: pnpm@10.30.3`). Never use npm/yarn. In a checkout
Node runs the TypeScript directly; the published package is compiled to `dist/` by `pnpm run build`
(also run automatically by `prepack`) because Node refuses `.ts` inside `node_modules`.

```bash
pnpm install
pnpm test                  # vitest run — root suite (framework, adapters, web, CLI)
pnpm typecheck             # tsc --noEmit
pnpm --filter owasp-lab test   # the 21 lab tests
pnpm test:e2e              # offline release end-to-end check against the lab target
pnpm run check:pack        # pnpm pack + tarball contents + run the packed bin
pnpm run build             # compile src/ + lab plugin to dist/ (prepack)
node src/cli.ts doctor     # tool availability, version and install hint
node src/cli.ts serve      # loopback UI on http://127.0.0.1:3001
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
```

There is no lint/format config and no CI workflow yet; verification is `pnpm test && pnpm typecheck`
plus the lab, e2e and pack checks. `vitest.config.ts` excludes `**/targets/**` and `**/.openscan/**`.

TypeScript settings that bite: `allowImportingTsExtensions` (imports carry `.ts` in source; the
build rewrites them to `.js`), `verbatimModuleSyntax` (type-only imports must use `import type`),
`erasableSyntaxOnly` (no enums, namespaces or constructor parameter properties).

## Lab architecture and gotchas

- No framework: one `node:http` server in `targets/owasp-lab/src/server.ts` holds all routes. `targets/owasp-lab/src/challenges.ts` is the
  challenge catalogue; `targets/owasp-lab/src/db.ts` is the in-memory store + real SQLite (`node:sqlite`); `targets/owasp-lab/src/llm.ts` is
  a deterministic scripted ShopBot (no model); `targets/owasp-lab/public/` is the browser UI.
- `ROOT` is derived from the source file location (`targets/owasp-lab/src/progress.ts:5`), not the process cwd. Paths for
  the UI (`public/`), A03 registry (`registry/<name>.json`), A04 `targets/owasp-lab/wordlist.txt` and `evidence/` all
  resolve from it, so the whole tree must move together.
- Every `/api/*` and `/debug/*` request requires a loopback `Host`, a same-origin/absent
  `Origin`/`Sec-Fetch-Site` (via `crossSiteReason`), **and** `x-lab-request: 1`. Static files need no
  header. Raw `curl` calls must send `-H 'x-lab-request: 1'` (README has worked examples).
- `evidence/` is gitignored generated output written by exploits and tests (`src/progress.ts`). Never
  commit it. Application state is in memory: restart to reset.
- Tests run one server on an ephemeral port and share module state; they write into real `evidence/`
  files (A05-CMD creates `cmd-proof-<timestamp>.txt`). `afterEach` clears the A08
  `Object.prototype.role` pollution — keep that cleanup if you add tests. Use `resetForTests()` from
  `src/progress.ts` for evidence state; the in-memory SQLite/application state resets only on restart.
- `registry/analytics-helper.json` and `wordlist.txt` are challenge inputs (A03 install-script payload,
  A04 crack list), not test data; keep real, non-empty values there.
- Framework-facing contracts to preserve while building OpenScan: `RawFinding`/`SecurityPlugin` in
  `src/core/plugin.ts`, OWASP catalogue in `src/core/owasp.ts`, and the loopback + custom-header guard
  pattern (`x-openscan-request: 1` for the future 3001 UI). No auto-install of tools — a missing binary
  becomes an `unavailable` finding quoting `install.hint`; the design requires a test asserting this.
