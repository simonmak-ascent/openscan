# AGENTS.md — OpenScan

This repo is being built into **OpenScan**, a local plugin-driven security scanner. The current tree is
still the **OWASP Lab 2025** application (`package.json` name `owasp-lab`): a deliberately vulnerable
Node app whose 21 tests are its contract.

## Status: mid-migration

- `docs/openscan-design.md` is the approved design, contract and file-by-file plan; `TASKS.md` tracks the
  work-package rows. Read the design before changing structure. Do not start the migration piecemeal:
  row 3.2 (review the plan) is `ready` and 3.3+ are blocked on it.
- `docs/openscan-v2-addendum.md` extends the design for the seven operator objectives and supersedes its
  duplicated interface snippets where they differ. Its work is 58 atomic tasks: each names `depends on:`
  edges, the files it touches, an `est:` under 15 minutes, acceptance criteria and a `verify:` command
  that can fail. Execute them in dependency order, never a milestone as one blob; `TASKS.md row 4.1` is
  the first of the rows they satisfy, and `TASKS.md` is the only place the current row state lives.
- Only `src/core/plugin.ts` and `src/core/owasp.ts` exist of the framework so far; their tests exercise
  the contract, but no runtime module imports them yet. The design doc duplicates the plugin contract —
  keep the two in sync, and treat the design doc as authoritative on intended shape.
- The plan moves the lab unchanged to `targets/owasp-lab/`; its 21 tests must stay green through the move.
  The GitHub repo and local clone are already `openscan`; T20 is the in-tree rename only. Do not create
  a `cyber-security` repo or move the clone again. Until T8 creates `pnpm-workspace.yaml`, there is no
  `owasp-lab` workspace package, so run `pnpm test` at the root.
- `TASKS.md` statuses must use the legend (`done` / `applied` / `ready` / `blocked by <row>` / …):
  `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`.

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

Requires Node >= 24 (TypeScript is run directly by Node type stripping; there is no build step) and
pnpm (`packageManager: pnpm@10.30.3`). Never use npm/yarn.

```bash
pnpm install
pnpm start                 # node src/server.ts → http://127.0.0.1:3000
pnpm test                  # vitest run — 27 tests (21 lab in src/server.test.ts + 6 core)
pnpm typecheck             # tsc --noEmit
pnpm exec vitest run src/server.test.ts -t "A01"   # single test / pattern
```

There is no lint/format config and no CI workflow yet; verification is `pnpm typecheck && pnpm test`.
`vitest.config.ts` already excludes `**/targets/**` and `**/.openscan/**` ahead of the framework move.

TypeScript settings that bite: `allowImportingTsExtensions` (imports carry `.ts`, e.g.
`./progress.ts`), `verbatimModuleSyntax` (type-only imports must use `import type`),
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
