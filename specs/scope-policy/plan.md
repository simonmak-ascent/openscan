# Authorization scope policy

Depth: one area (the authorization path through `src/core`, run metadata and the CLI), plus the docs and TASKS surfaces it touches.

## Decision

**An additional bound, never a bypass.** `scan --authorization <file>` loads an authorization record. The `--allow-active` / `--allow-remote` flags (or their `safety` config) stay mandatory: consent is the flags AND (no record or a record whose `decide` allows), so a record can only narrow a run, never widen it. With no record the behaviour is today's, byte for byte, including the `scope-unconfirmed` trace (`src/core/runner.ts:361-369`). An out-of-scope, expired or malformed record refuses the scan even with both flags passed, and an in-scope record never replaces either flag. Loopback targets are always exempt from the record (`src/core/target.ts:26`). DAST gating keys on `capabilities.includes("dast")`, never on a plugin name (`src/cli.ts:178-179`). `--scope-note` / `--scope-owner` stay as they are (`src/cli.ts:198-203`), and a path target refuses `--authorization` because there is no network peer to authorize.

**The record** lives in `src/core/scope.ts`, strict zod at every object level (the boundary convention at `src/core/schema.ts:1-6`, the `schemaVersion: z.literal(1)` form at `src/core/schema.ts:127`): `schemaVersion: 1`; `owner`, `engagement`, optional `contact`, optional `note`; `hosts` (1..64 entries); optional `rate {rps, burst}`; exactly one of `window {from, to}` or `expiresAt`; optional `evidence {ref, sha256?}`. Each host entry is strict: `host` (an exact hostname, an IP, a CIDR block using the `HostSchema` rules at `src/core/schema.ts:29-44`, or a leading `*.` wildcard), optional `ports` (default `{80, 443}` when omitted), optional `anyPort` (a target that names no port is allowed only when the matched entry sets it), optional `pathPrefixes` (default `/`), optional `methods`. Bare `*` and `**` are rejected, as is any `*` that is not the leading label. There are no signing or PKI fields: OpenScan has no local trust anchor to verify a signature with, so the record carries `evidence.ref` (and an optional `sha256` of that evidence) and the recorded wording is "recorded authorisation ref", never "verified authorised". Timestamps use `z.iso.datetime({ offset: true })` (zod 4; `package.json:69`). `window` requires both bounds and `from` before `to`.

**Matching (`decide(target, record, now)`, pure, `now` injected).**

- host: lowercased, IPv6 brackets stripped (URL hostnames keep them, `src/core/target.ts:26`). `*.example.com` matches subdomains at any depth by dot boundary (so `a.example.com` and `a.b.example.com`, never the apex and never `evil-example.com`); otherwise exact. A CIDR entry matches an IP target inside it with the stdlib `net.BlockList` (no new dependency; `pnpm typecheck` proves the API against the installed `@types/node`). A CIDR-valued host target is a range, so it matches only an identical CIDR entry (normalised address and prefix); against any other entry it is refused with the named reason "CIDR containment is not evaluated; list the exact block".
- port: for a URL, the explicit port or the scheme default (http 80, https 443); for a host target, the port from `splitHostPort` (`src/core/target.ts:50-56`). A target that names no port (a host or CIDR target) is refused unless the matched entry sets `anyPort: true`, with the reason "port cannot be proven for a host target; address host:<name>:<port>" (or "for a CIDR target"): the default set `{80, 443}` is never assumed for an unknown port. When a port is known it must be in the entry's effective set.
- path: only URL targets have one; `url.pathname` is compared raw (no percent-decoding), and a pathname containing an encoded separator (`%2f` or `%5c`, case-insensitive) is refused with the named reason "path contains an encoded separator; it cannot be proven inside the prefix", whatever the prefix (including the default `/`). Otherwise it must match on a segment boundary (`/app` matches `/app` and `/app/x`, not `/apple`). One trailing slash on an entry prefix is normalised away (`/app/` is `/app`), and `ports` / `pathPrefixes` require at least one element because an empty array would silently match nothing. The default prefix `/` matches everything else. A non-default prefix cannot match a host target, because the path cannot be proven.
- any entry may match; the refusal reason names the entry and the failing dimension (host, port, path or window), and unit tests pin each reason.

**Time.** `window` and `expiresAt` are mutually exclusive; the effective end is `window.to` or `expiresAt`. The bounds are inclusive (`from <= now <= end`): at exactly `expiresAt` the record is still valid, one millisecond later it is refused, and the same holds for `window.from` and `window.to`. The decision is made once at run start (preflight), not mid-run: a run that starts inside the window is not aborted when it closes (stated limit).

**Enforcement points.**

1. CLI `scan()`: resolve the target first with today's safety flags (unchanged), then, when `--authorization` is present, load the record (resolved against the config root like `report`'s targets file, `src/cli.ts:455`; a bare `--authorization` parses as `true`, `src/cli.ts:66-72`, and is reported as `scan: --authorization needs a file`), refuse a path target, call `decide`, and refuse a negative decision with `scan: authorization: <reason>`. The record never changes the safety flags, so a remote target without `--allow-remote` still fails at the target check (`src/core/target.ts:41-78`) even when the record covers it. Refusing before `runScan` means no run directory and no plugin process. `ScopeError` is printed by `main`'s catch as `error: <message>` (`src/cli.ts:769-780`). `report` passes `--authorization` through (`src/cli.ts:489-492`).
2. Runner preflight, before spawn: `RunnerOptions` gains `authorization?: LoadedScope` and `now?: Date` (one evaluation time per run). `runPlugin` evaluates `decide` again before starting a plugin; a refusal writes a new `scope-refused` trace event (added to the union at `src/core/trace.ts:23`), returns the new `PluginOutcome` value `"scope-refused"` (`src/core/runner.ts:171`) with one `scope-refused` finding quoting the reason, and never spawns. `scan` exits 1 on that outcome, beside the existing error/timeout/parse-error check (`src/cli.ts:282-291`). A record also suppresses `scope-unconfirmed` when no note exists, so the checkpoint condition gains `options.authorization === undefined`.
3. The run's run.json: the summary below.

**Metadata.** The existing `RunMeta.scope` (`src/core/evidence.ts:47`) is extended, not duplicated: `note` becomes optional in both `RunMeta.scope` and `RunnerOptions.scope`, `owner` stays for `--scope-owner`, and `authorization?: AuthorizationSummary` is added. The summary is `{ref, engagement, owner, hosts, ports?, pathPrefixes?, methods?, expiresAt?, window?, recordSha256, schemaVersion, evaluatedAt, outcome, reason?}`: `ref` is `evidence.ref` when the record declares evidence, else the record file path; `ports` / `pathPrefixes` / `methods` are the union across host entries and appear only when some entry declares them (the per-entry detail lives in the record file, identified by `recordSha256`, the SHA-256 of the exact bytes parsed); `evaluatedAt` is `now` in ISO form; `outcome` is `allowed` or `refused`. `runScan` writes the `scope` block when `options.scope !== undefined || options.authorization !== undefined` (`src/core/runner.ts:773`), so a `--authorization`-only run still records the summary; `scan()` passes `scope` when either the note or the record is present (`src/cli.ts:219-221`). `recordedAt` is still stamped by the runner (`src/core/runner.ts:773`). No new UI or report section.

**Honest limits, documented in the page and in the summary's own field names.** `methods` and `rate` are recorded, not enforced: the runner cannot see or throttle requests inside an external tool, and a limiter around a process we do not control would be a fake control. Redirects and tool-internal requests may leave the authorized host set. Code plugins are trusted in-process code, not sandboxed. Mid-run expiry is not enforced (preflight only). What is enforced is the target's host, port and initial path prefix.

**Not in this increment.** No signing/PKI, no report renderer section, no config key (a standing record in `openscan.config.json` would silently widen every run; the record is per-run), no new docs page (`docs/architecture.md` and `docs/container.md` are updated in place, so `EXPECTED_DOC_PAGES` at `src/docs-pages.ts:6` and the fence map at `src/docs-pages.test.ts:147` are untouched), no landing-page change (`src/docs-site.ts:121` requires the literal `--allow-active`, still true), no web UI change, no package version bump. `CHANGELOG.md` gets an `[Unreleased]` entry (`CHANGELOG.md:7`).

## Open questions

Every question is resolved; none is left open.

| # | Question | Resolution | Evidence |
|---|---|---|---|
| Q1 | Flag name, and does it disturb the existing scope flags? | `--authorization <file>`; `--scope-note` / `--scope-owner` are unchanged. | `src/cli.ts:198-203`; `src/cli.ts:708-709` |
| Q2 | Does the record replace the allow flags? | Never: the flags stay mandatory and the record is checked in addition (consent = flags AND (no record or `decide` allows)), so it can only narrow a run. | `src/cli.ts:177-188`; `src/core/target.ts:41-78` |
| Q3 | Does a record bound loopback? | No: loopback is always exempt; a record for `example.com` does not refuse a `127.0.0.1` target. | `src/core/target.ts:26` |
| Q4 | Where does the decision run? | Twice: CLI `scan()` for the bound and an early refusal, and runner preflight per plugin as defence in depth. | `src/cli.ts:177-188`; `src/core/runner.ts:360-369` |
| Q5 | Where does the summary live? | In the existing `RunMeta.scope` as `authorization`, never a second key. | `src/core/evidence.ts:47` |
| Q6 | `window` and `expiresAt` together? | Mutually exclusive, exactly one required; the schema rejects both and neither, and the bounds are inclusive. | (created by T2) |
| Q7 | Wildcard semantics? | `*.suffix` = subdomains at any depth by dot boundary, never the apex; bare `*` / `**` rejected. | (created by T2, T3) |
| Q8 | Port when the entry lists none? | `{80, 443}` for a known port; `ports` requires at least one element; a target that names no port (host or CIDR) is refused unless the entry sets `anyPort: true`, with a reason naming the missing port, never assumed. | `src/core/target.ts:50-56`; (created by T3) |
| Q9 | Path semantics? | Raw `url.pathname`; an encoded separator (`%2f` / `%5c`) is refused with the named reason whatever the prefix; segment-boundary prefix, one trailing slash normalised, default `/`; `pathPrefixes` requires at least one element. | (created by T3) |
| Q10 | How is a CIDR entry matched? | `net.BlockList` for an IP target; a CIDR target matches only an identical CIDR entry, else the named refusal reason; no new dependency. | `src/core/schema.ts:29-44` |
| Q11 | Are `methods` and `rate` enforced? | No: recorded in the summary and documented as recorded-only. | `src/core/runner.ts:228-318` |
| Q12 | Is DAST gating tied to plugin names? | No: it keys on `capabilities.includes("dast")`. | `src/cli.ts:178-179` |
| Q13 | Path target with `--authorization`? | Usage error before `runScan`; `decide` itself treats a path target as having no network scope. | `src/cli.ts:97-124` |
| Q14 | Which existing docs pages? | `docs/architecture.md` Trust model (the living contract) and the `docs/container.md` scope record (which today says scope is only recorded); the DAST plan stays historical. | `docs/architecture.md:164-180`; `docs/container.md:122-126`; `docs/openscan-dast-plan.md:91-95` |
| Q15 | Does the landing page change? | No: `--allow-active` stays required text and `--authorization` is additive. | `src/docs-site.ts:121` |
| Q16 | Package number for the TASKS rows? | 21: the highest existing package is 20 (rows 20.x), so the next free is 21. | `TASKS.md:255-267`; `TASKS.md:261` |
| Q17 | Version bump or CHANGELOG? | No version bump; an `[Unreleased]` entry only. | `CHANGELOG.md:7` |
| Q18 | Why no signature on the record? | No local trust anchor exists to verify one; the record keeps `evidence.ref` and an optional `sha256`, and the wording is "recorded", never "verified". | `src/core/scope.ts` (created by T2); `CHANGELOG.md:7` |

## File-by-file change list

New files (each created by the task named):

- `src/core/target.test.ts` (T1) — `splitHostPort`, `isLoopbackHostname` and the unchanged `assertTargetAllowed` messages.
- `src/core/scope.ts` (T2, T3) — `AuthorizationRecordSchema` and its sub-schemas, `ScopeError`, `LoadedScope`, `loadScope`, `ScopeDecision`, `decide`, `AuthorizationSummary`, `summarizeScope`.
- `src/core/scope.test.ts` (T2, T3) — schema, loader, matching, time and loopback cases.

Edited files:

- `src/core/target.ts` (T1) — export `splitHostPort` (the existing bracket/port parsing at `src/core/target.ts:50-56`), `isLoopbackHostname` (over the set at `src/core/target.ts:26`) and `resolveTargetDescriptorPath` (the path resolution at `src/core/target.ts:85-88`); `assertTargetAllowed` and `loadTarget` use them with no behaviour change.
- `src/core/evidence.ts` (T4) — `RunMeta.scope` becomes `{ note?: string; owner?: string; recordedAt: string; authorization?: AuthorizationSummary }` at `src/core/evidence.ts:47`; the writer/reader at `src/core/evidence.ts:149-155` are unchanged.
- `src/core/runner.ts` (T4, T5) — `RunnerOptions` gains `authorization?: LoadedScope` and `now?: Date`, and `scope` becomes `{ note?: string; owner?: string }`, at `src/core/runner.ts:166`; the scope block is written when `options.scope !== undefined || options.authorization !== undefined` at `src/core/runner.ts:773`; `PluginOutcome` gains `"scope-refused"` (`src/core/runner.ts:171`); the preflight refusal sits before the availability check (`src/core/runner.ts:360-394`).
- `src/core/trace.ts` (T5) — `scope-refused` added to the event-name union at `src/core/trace.ts:23`.
- `src/core/runner.test.ts` (T4, T5) — extend the `describe("scope")` block (`src/core/runner.test.ts:394`): a note plus a summary writes both and `recordedAt`; an authorization-only run writes the summary with no note; an out-of-scope record yields outcome `scope-refused`, the trace event, and the finding; the existing note-owner test (`src/core/runner.test.ts:399`) stays green.
- `src/cli.ts` (T6, T7) — `scan()` loads `--authorization` after target resolution, decides, refuses, and passes the summary into `runScan` (`src/cli.ts:219-221`); `--authorization` is added to the help (`src/cli.ts:708-709`, `src/cli.ts:714`) and to the `report` pass-through value flags (`src/cli.ts:489-492`); the exit-code check covers the new outcome (`src/cli.ts:282-291`).
- `src/cli.test.ts` (T6, T7) — a new `describe("authorization scope")` block; the existing scope tests (`src/cli.test.ts:349`) stay green and the url fixture pattern at `src/cli.test.ts:442-460` is reused.
- `docs/architecture.md` (T8) — one Trust model bullet and a short "Authorization scope" subsection (`docs/architecture.md:164-180`); no new mermaid fence, so the count stays 7 (`src/docs-pages.test.ts:150`).
- `docs/container.md` (T8) — the "Scope record" section (`docs/container.md:122-126`) says a supplied record is a bound, never a bypass, keeps "the note is never blocked", and shows `scope.authorization` beside the note.
- `README.md` (T8) — the command block (`README.md:254-257`) and one bullet after `--allow-active` (`README.md:276`).
- `CHANGELOG.md` (T8) — one `[Unreleased]` Added entry (`CHANGELOG.md:7`).
- `AGENTS.md` (T9) — one sentence in the Runner bullet (`AGENTS.md:62-69`): consent is the flags AND (no record or an in-scope record); a record is an additional bound, never a bypass; host/port/path enforced, methods/rate recorded only.
- `TASKS.md` (T10) — work package 21 rows (the six rows below), statuses maintained with the legend at `TASKS.md:5`.

Unchanged on purpose: `src/core/schema.ts` (no config key), `src/docs-pages.ts` / `src/docs-pages.test.ts` (no new page), `src/docs-site.ts`, `src/web/server.ts`, `src/e2e/release.e2e.ts`, `docs/openscan-dast-plan.md` (historical), `package.json`, `compliance.json`.

## Test plan

Layers, from unit to gate:

1. **Host helpers** (`src/core/target.test.ts`): `splitHostPort` on `example.com`, `example.com:443`, `[::1]`, `[::1]:3000`, `::1` and `10.0.0.0/8`; `isLoopbackHostname` on the set's members; `assertTargetAllowed` still refuses a remote URL and a remote host without consent with the `pass --allow-remote` message, still allows loopback and `127.0.0.0/8`, and still accepts a bracketed IPv6 loopback.
2. **Record schema** (`src/core/scope.test.ts`): a minimal record (`schemaVersion`, `owner`, `engagement`, one host, `expiresAt`) parses; accepts a CIDR host, `evidence: {ref}` and `evidence: {ref, sha256}`; rejects an unknown key, `schemaVersion: 2`, empty `hosts`, empty `ports`, empty `pathPrefixes`, `*`, `**`, `a.*.b`, a host carrying a port, port 0 or 65536, a pathPrefix without `/`, a lowercase method, both `window` and `expiresAt`, neither, and a window with `from` >= `to`.
3. **Loader** (`src/core/scope.test.ts`): a missing file, invalid JSON and a schema-invalid object each throw `ScopeError` naming the file; `sha256` is the hash of the file's bytes; `source` is the path as given.
4. **Matching** (`src/core/scope.test.ts`): exact and case-insensitive; IPv6 brackets stripped; `*.example.com` matches two depths, not the apex, not `evil-example.com`; CIDR v4 match and miss, CIDR v6 match, CIDR against a hostname no match, a CIDR target against the identical entry allowed and against a different CIDR refused with the named reason; default ports `{80, 443}` (8080 refused unless listed, https defaults 443); a host or CIDR target that names no port is refused unless the entry sets `anyPort: true` (with the named reason otherwise), one with `:8080` is refused when not listed and passes when listed; path boundary `/app` vs `/apple`; a `/app/` entry normalised to `/app` matching `/app` and `/app/x`; default `/`; an encoded separator (`%2f` and `%5c`, either case) is refused with the named reason even against the default `/`; `methods` do not change the decision.
5. **Time** (`src/core/scope.test.ts`): one millisecond after `expiresAt` refused; at exactly `expiresAt` allowed; one millisecond before `window.from` refused and at exactly `window.from` allowed; at exactly `window.to` allowed; fixed injected dates, no wall clock.
6. **Loopback exemption** (`src/core/scope.test.ts`): a record for `example.com` allows a `127.0.0.1` target; an expired record still allows loopback.
7. **Path target** (`src/core/scope.test.ts`): `decide` reports no network scope; the CLI refuses the flag.
8. **Metadata and runner preflight** (`src/core/runner.test.ts`): a run with a note and `authorization` writes both plus `recordedAt`; an authorization-only run writes the summary (`ref`, `recordSha256`, `outcome: "allowed"`, `evaluatedAt`) with no note; an out-of-scope record yields outcome `scope-refused`, a `scope-refused` trace event, one finding, and no `exec` trace event for that plugin (the trace proves nothing was spawned).
9. **CLI** (`src/cli.test.ts`): an in-scope loopback URL with `--allow-active` (the fixture is DAST) runs (exit 0) and its run.json carries the summary; a record for `192.0.2.10` **without** `--allow-remote` still exits 1 at the target check; the same remote target with `--allow-active --allow-remote` and an in-scope record runs (the fixture plugin never connects, so no network); with `--allow-remote` but an out-of-scope record it exits 1; an expired record exits 1; a malformed or missing file exits 1 with `error:`; a path target with `--authorization` exits 1; a bare `--authorization` exits 1; an explicit DAST URL plugin with an in-scope record but no `--allow-active` still exits 1; `report --authorization` over a remote target with `--allow-remote`, `--allow-active` and an out-of-scope record returns 1 with every row's exit code 1.
10. **Not tested, stated plainly**: per-request methods and rate inside external tools (not enforceable), redirect escape, mid-run expiry, and any real remote peer (no network in tests).

## Verification commands

Fast, per area (in the order an executor meets them):

```bash
pnpm exec vitest run src/core/target.test.ts
pnpm exec vitest run src/core/scope.test.ts
pnpm exec vitest run src/core/runner.test.ts -t "scope"
pnpm exec vitest run src/cli.test.ts -t "authorization"
pnpm run check:marketing
```

The full gate (T11), over the final bytes:

```bash
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
pnpm test:e2e
pnpm run check:pack
pnpm run check:versions
node scripts/generate-example-reports.mjs --check
node scripts/check-docs-site.mjs
```

And the close, once every row is `done`:

```bash
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

The plan itself is gated with `python3 ~/.config/opencode/bin/plan-gate.py specs/scope-policy/plan.md`; this planning session has no shell tool, so the orchestrator runs it.

## Risks and rollback

- **A record is read as a bypass.** Mitigated by consent being the flags AND (no record or `decide` allows), and by the CLI tests that a record without its flag still exits 1 and that an out-of-scope record refuses even with both flags; loopback is exempt by rule, not by record.
- **A wildcard over-matches.** Dot-boundary matching, apex excluded, pinned by the `evil-example.com` case.
- **A port is assumed.** The entry default is `{80, 443}` and a target that names no port is refused unless the entry sets `anyPort: true` (never assumed), both documented and tested.
- **A path prefix over-matches.** Segment-boundary matching is pinned by `/app` vs `/apple`, and `/app/` is normalised.
- **CIDR matching is wrong.** It uses stdlib `net.BlockList` for an IP target; a hostname against a CIDR never matches; a CIDR target matches only an identical entry, a deliberate conservative refusal with a named reason; `pnpm typecheck` proves the API.
- **A new outcome breaks a consumer.** `PluginOutcome` is a union consumed by the exit-code check (`src/cli.ts:282-291`) and the report layer; `pnpm typecheck` enumerates every consumer, and the ASVS coverage set deliberately does not count the new outcome.
- **A new trace event breaks the union.** `scope-refused` is added beside `scope-unconfirmed` (`src/core/trace.ts:23`) and the trace test covers the round-trip.
- **The metadata type change breaks existing readers.** `note` becomes optional and `authorization` is additive; existing tests use `toMatchObject` (`src/cli.test.ts:349`, `src/core/runner.test.ts:399`) and `readRunMeta` is a plain JSON cast (`src/core/evidence.ts:153-155`), so old run.json files stay readable and old code ignores the new field.
- **Wall-clock flakiness.** `decide` takes `now`; runner tests inject it and CLI tests use far-future or past bounds, with the inclusive-boundary cases pinned by unit tests.
- **Docs drift.** No new page and no new fence, so architecture stays at 7 (`src/docs-pages.test.ts:150`); `check:marketing` guards the README wording, and the container page is updated with the policy.
- **Rollback.** Revert the single PR. There is no data migration: run.json is per-run and the new field is optional, so a reverted build reads every existing run and ignores `authorization`.

## Tasks

11 atomic tasks, one numbered block each: the change text names every file, `blocked by` names task ids in this plan, and `verify:` is the command that must pass. The TASKS.md rows below group the same increments.

1. **T1 · Host and target-path helpers.** In `src/core/target.ts` export `splitHostPort` (bracket and single-colon port parsing, exactly the logic at `src/core/target.ts:50-56`), `isLoopbackHostname` (over `src/core/target.ts:26`) and `resolveTargetDescriptorPath` (`src/core/target.ts:85-88`), and rewrite `assertTargetAllowed` and `loadTarget` to use them with no behaviour change; create `src/core/target.test.ts` with test layer 1.
   blocked by: none
   verify: `pnpm exec vitest run src/core/target.test.ts`

2. **T2 · Authorization record schema and loader.** Create `src/core/scope.ts` with the strict `AuthorizationRecordSchema` (host entries with CIDR and `*.` wildcard, `ports` default documented as `{80, 443}` and `ports` / `pathPrefixes` `.min(1)`, `pathPrefixes` default `/`, `methods`, `rate`, the mutually exclusive `window` / `expiresAt` with inclusive bounds, `evidence {ref, sha256?}`, `note`), the no-PKI comment, `ScopeError`, `LoadedScope` and `loadScope` (one read, SHA-256 of the same bytes); create `src/core/scope.test.ts` with test layers 2 and 3.
   blocked by: T1
   verify: `pnpm exec vitest run src/core/scope.test.ts`

3. **T3 · Pure decision and summary.** Add `ScopeDecision`, `decide(target, record, now)` (loopback exemption, host/wildcard/CIDR with the identical-block rule, port defaults, path boundary with trailing-slash normalisation, inclusive window), `AuthorizationSummary` and `summarizeScope` to `src/core/scope.ts`; extend `src/core/scope.test.ts` with test layers 4 to 7.
   blocked by: T2
   verify: `pnpm exec vitest run src/core/scope.test.ts`

4. **T4 · Run metadata.** Extend `RunMeta.scope` in `src/core/evidence.ts:47` (`note` optional, `authorization?: AuthorizationSummary`) and `RunnerOptions` in `src/core/runner.ts:166` (`scope` note optional, `authorization?: LoadedScope`, `now?: Date`); evaluate once in `runScan`, write the scope block when `options.scope !== undefined || options.authorization !== undefined`, and spread the summary at `src/core/runner.ts:773`; add the note-plus-summary and the authorization-only cases to `src/core/runner.test.ts:394` (test layer 8, allowed part).
   blocked by: T3
   verify: `pnpm exec vitest run src/core/runner.test.ts -t "scope"`

5. **T5 · Runner preflight refusal.** Add `scope-refused` to the union at `src/core/trace.ts:23`, `"scope-refused"` to `PluginOutcome` (`src/core/runner.ts:171`), and the preflight check before spawn at `src/core/runner.ts:360-394`: refusal writes the trace event and one finding and never spawns; extend the `scope-unconfirmed` condition with `options.authorization === undefined`; extend the exit-code check at `src/cli.ts:282-291`; add the refusal case to `src/core/runner.test.ts:394`.
   blocked by: T4
   verify: `pnpm exec vitest run src/core/runner.test.ts -t "scope"`

6. **T6 · CLI authorization bound.** In `scan()` (`src/cli.ts:97-296`), after target resolution, read `--authorization`, refuse a path target, call `decide`, refuse with `scan: authorization: <reason>`, and pass the summary to `runScan` without touching the safety flags; add `[--authorization <file>]` to the scan help (`src/cli.ts:708-709`); add the in-scope, record-without-flag, out-of-scope-with-flags, expired and metadata cases to `src/cli.test.ts` under `describe("authorization scope")`.
   blocked by: T5
   verify: `pnpm exec vitest run src/cli.test.ts -t "authorization"`

7. **T7 · CLI usage errors and report pass-through.** Handle a bare `--authorization` (`scan: --authorization needs a file`), a missing or malformed file (`error:` from `ScopeError`), and `--authorization` on a path target; add `authorization` to the `report` value flags (`src/cli.ts:489-492`) and the report help (`src/cli.ts:714`); cover each in `src/cli.test.ts`, plus a `report --authorization` case over a remote target with `--allow-remote`, `--allow-active` and an out-of-scope record that returns 1 with every row's exit code 1.
   blocked by: T6
   verify: `pnpm exec vitest run src/cli.test.ts -t "authorization"`

8. **T8 · Docs and CHANGELOG.** Add the Trust model bullet and the short "Authorization scope" subsection to `docs/architecture.md` (the record, what is enforced vs recorded, the recorded-not-verified wording, no new fence), correct the "Scope record" section in `docs/container.md:122-126` (a supplied record is a bound, never a bypass; the note is still never blocked; show `scope.authorization`), add the `[--authorization <file>]` command line and the scope bullet to `README.md` (`README.md:254-257`, `README.md:276`), and the `[Unreleased]` entry to `CHANGELOG.md:7`.
   blocked by: T7
   verify: `pnpm run check:marketing && pnpm exec vitest run src/docs-pages.test.ts`

9. **T9 · AGENTS.md durable rule.** Add one sentence to the Runner bullet (`AGENTS.md:62-69`): consent is the `--allow-active` / `--allow-remote` flags AND (no record or an in-scope `--authorization` record); a record is an additional bound, never a bypass; host/port/path are enforced, methods/rate recorded only. The worktree's `AGENTS.md` also carries 14 uncommitted lines from an earlier documentation task (the CI bullet, the AI-assistance bullet and the release tags); keep them, do not revert them, and let them ship in this branch's change set so the whole `AGENTS.md` delta is reviewed together.
   blocked by: T8
   verify: `node --input-type=module -e "import fs from 'node:fs'; const s = fs.readFileSync('AGENTS.md','utf8'); if (!s.includes('--authorization') || !s.includes('never a bypass')) process.exit(1)"`

10. **T10 · TASKS.md work package 21 rows.** Append the six rows below to `TASKS.md`; statuses use the legend at `TASKS.md:5` and are maintained as work completes (a row blocked only by done rows flips to `ready`, then `done`).
    blocked by: T9
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md`

11. **T11 · Full gate, review and close.** Run every command in "Verification commands" over the final bytes, fix what fails, write each row's gate output into `TASKS.md`, run the `reviewer` (and `security` if the reviewer requires it) over the review packet, and close the list.
    blocked by: T10
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && node scripts/generate-example-reports.mjs --check && node scripts/check-docs-site.mjs && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

### TASKS.md rows to append (work package 21)

Next free package number: 21 (the highest existing is package 20, `TASKS.md:255-267`).

```markdown
## Work package 2026-12-17 · Authorization scope policy

Plan: `specs/scope-policy/plan.md`.

| # | task | gate that was run | status |
|---|---|---|---|
| 21.1 | Host/target helpers plus the strict authorization-record schema and loader (`src/core/target.ts`, `src/core/scope.ts`) | `pnpm exec vitest run src/core/target.test.ts src/core/scope.test.ts` | **ready** |
| 21.2 | Pure `decide` (loopback exemption, wildcard, CIDR rules, port defaults, path boundary, inclusive window) and the run summary | `pnpm exec vitest run src/core/scope.test.ts` | **blocked by 21.1** |
| 21.3 | Run metadata and runner preflight refusal (new outcome and trace event), runner tests | `pnpm exec vitest run src/core/runner.test.ts -t "scope"` | **blocked by 21.2** |
| 21.4 | CLI `--authorization`: the bound, refusals, usage errors, help, `report` pass-through, CLI tests | `pnpm exec vitest run src/cli.test.ts -t "authorization"` | **blocked by 21.3** |
| 21.5 | Docs, AGENTS and CHANGELOG (architecture Trust model, container scope record, README command line, durable rule) | `pnpm run check:marketing && pnpm exec vitest run src/docs-pages.test.ts` | **blocked by 21.4** |
| 21.6 | Full gate, review gate and plan-state close | `pnpm test`, `pnpm typecheck`, lab 21, `pnpm test:e2e`, `check:pack`, `check:versions`, example reports, docs smoke, `plan-state --require-complete` | **blocked by 21.5** |
```
