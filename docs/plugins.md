---
layout: default
title: "Write a security scanner plugin — OpenScan plugin authoring"
description: "How to write an OpenScan plugin: command adapters, code plugins, the RawFinding schema, exit codes and the authoring checklist."
---
# Writing an OpenScan plugin: command adapters and code plugins

A plugin is a directory under `plugins/` (or any directory in `openscan.config.json` `pluginDirs`)
with a `plugin.json` manifest. OpenScan discovers it, validates it, and runs it only when enabled.
Nothing is installed automatically.

Related pages: [tool catalogue](tools.html) · [CI integration](ci-integration.html) ·
[request a new adapter](https://github.com/simonmak-ascent/openscan/issues/new?template=adapter_request.yml).

> OpenScan plugins are trusted local code. Only enable plugins you have reviewed. Code plugins run
> in-process with your full user privileges; OpenScan is **not a sandbox**, and Node's permission
> model is not one either.

## Two shapes, one contract

**Command adapter** (`"kind": "command"`) wraps a CLI tool: argv, a named parser, declared exit
codes. `{target}`, `{host}`, `{workDir}`, `{evidenceDir}` and `{pluginDir}` are substituted before spawn (`{pluginDir}` is the adapter's own directory, for bundled assets). Put a standalone
`{target}` after `--` (or use `--flag={target}`) so a hostile path cannot be read as an option.
Built-in parser ids: `capa-json`, `yara-json`, `floss-json`, `betterleaks-json`, `patty-json`, `cargo-audit-json`, `semgrep-json`, `gitleaks-json`, `trivy-json`, `osv-json`,
`pnpm-audit-json`, `nuclei-jsonl`, `sarif` (shared; gosec uses it too), `vitest-json`,
`bandit-json`, `njsscan-json`, `trufflehog-jsonl`, `grype-json`, `checkov-json`,
`hadolint-json`, `zap-json`, `httpx-jsonl`, `wafw00f-json`, `dalfox-json`, `dockle-json`, `kics-json`, `wapiti-json`, `nikto-json` (kept for compatibility), `nikto-xml`, `kubescape-json`. Run `node src/cli.ts doctor [--json]` to see every plugin's
availability, version and install hint; it never installs or probes an absent binary.

**Code plugin** (`"kind": "code"`) is TypeScript whose entry module default-exports `{ run(ctx) }`.
The manifest lives only in `plugin.json`.

```mermaid
flowchart LR
  DIR["plugins/my-plugin/plugin.json"] --> VAL{"Zod validate<br/>schemaVersion 1"}
  VAL -- "kind: command" --> CA["Command adapter<br/>argv · parser id · exitCodes · cwd"]
  VAL -- "kind: code" --> CP["Code plugin<br/>index.ts default-exports run(ctx)"]
  CA --> R1["runner.ts<br/>substitute target/host/workDir/evidenceDir/pluginDir<br/>spawn argv (no shell)"]
  CP --> R2["runner.ts<br/>in-process run(ctx)<br/>timeout and signal"]
  R1 --> TOOL["external CLI tool"]
  TOOL --> RAW0["stdout JSON / JSONL / SARIF"]
  R2 --> RAW1["RawFinding[] from code"]
  RAW0 --> PARSER["parseOutput(parserId, stdout)"]
  PARSER --> RAWF["RawFinding[]"]
  RAW1 --> RAWF
  RAWF --> NORM["core normaliseFinding<br/>severity · CWE→OWASP · fingerprint"]
  NORM --> MERGE["dedupe · relevance · report"]
```

`ctx` carries `runId`, `target`, `workDir`, `evidenceDir`, `log`, `trace`, `args`, `resolvedArgs`,
`signal` and `exec(command, args, options)` (argv array, no shell, allowlisted environment,
timeout and caps).

## Extra arguments (`plugins.args`)

`openscan.config.json` can add validated extra arguments per plugin:

```json
{ "plugins": { "args": { "nuclei": ["-tags", "cve,exposure"], "zap-baseline": ["-z", "-config api.disablekey=true"] } } }
```

Each entry is an array of 1-500 character strings, at most 32 per plugin, with no NUL, CR or LF.
They are appended **after** the manifest's substituted argv (and after any `--`), are never
placeholder-substituted, and are passed to command adapters as argv and to code plugins as
`ctx.args`. Unknown plugin ids are rejected at scan start. Args are recorded in the run metadata
and the `exec` trace event.

An entry may carry a **secret reference** instead of a value: `{env:NAME}` (an uppercase
environment variable) or `{file:path}` (a file resolved inside the config root: a `..`
traversal, or a symlink whose real target is outside the root, is refused; an absolute path is
accepted only when it resolves inside the root; the file is opened `O_NOFOLLOW` and must be a
regular file), at most four per entry. Resolving a reference also needs credentialed consent (`--allow-credentialed`, or
`safety.allowCredentialed`), a consent separate from `--allow-active`. The runner resolves them at
exec time, and only the reference is recorded: the run
metadata and the `exec` trace keep `{env:NAME}` / `{file:path}` verbatim, and a `secret-arg` trace
event names the resolved references. A `{file:path}` source must be a regular file of at most
64 KiB, free of NUL and non-empty after one trailing line ending is trimmed; a resolved entry is
at most 8192 characters. Resolution is single-pass and fails closed: a missing or empty variable
or an unreadable file is a plugin error that names the reference, never the value. The resolved
value is still visible in the child's argv, so prefer a tool's context-file option where one
exists; the child environment allowlist is unchanged (a tool that reads the variable itself needs
it in the manifest `env` list). For code plugins `ctx.args` is the raw list and
`ctx.resolvedArgs` is the resolved copy: spread `resolvedArgs` into `exec` to opt in, and never
log it.

Command adapters may opt into two extra manifest fields. `command.isolatedFiles` (at most 10 plain
target-root file names — no path separator, no leading dot) copies only those regular files (a
symlink is skipped, 5 MiB per-file cap) into `<workDir>/isolated`, runs the adapter there with
empty `.npmrc`/user/global config files, a `pnpm-workspace.yaml` pinning the workspace root there
and the manifest's `command.envValues` (lowercase env
names allowed, values ≤ 512 chars) merged into the child env, so no other target file — notably a
target `.npmrc` or an ancestor workspace file — is read; a non-path target is refused before
spawn. `pnpm-audit` uses this with a pinned public registry. A manifest may also set
`"cacheExcluded": true` (`bandit`, `semgrep`, `opengrep`, `njsscan`, `gosec`, `devskim`,
`psalm`): its raw stdout can echo source or secrets, so it is never read from or written to the
scan cache (adapters with `capabilities: ["secrets"]` are excluded as before).

## Raw findings

| field | required | meaning |
|---|---|---|
| `rule` | yes | the tool's rule id, kept as-is |
| `severity` | yes | `critical` · `high` · `medium` · `low` · `info` |
| `message` | yes | one sentence a person can read; never a secret value |
| `title` | no | short label; defaults to `rule` |
| `file`, `line`, `column` | no | location in the target |
| `url` | no | location for a URL target |
| `cwe` | no | `CWE-<n>` ids; they drive the OWASP Top 10:2025 mapping |
| `owasp` | no | explicit override, e.g. `LLM01` |
| `fingerprint` | no | stable id; defaults to a hash of plugin, rule, file, line, url |
| `evidence` | no | run-relative path of the raw output |
| `remediation` | no | how to fix it, in plain words |
| `confidence` | no | 0..1 when the tool reports one |
| `fixable` | no | whether a fixed version is known |

Core normalises every finding, maps CWE → OWASP Top 10:2025, dedupes equal fingerprints within a
plugin run (highest severity wins; `cwe` and `evidence` are unioned; `corroboration` sums), and
sorts by relevance.

```mermaid
flowchart LR
  RF["RawFinding<br/>rule + severity + message required"] --> OW["OWASP id<br/>explicit owasp override first<br/>else first matching CWE"]
  RF --> FP["fingerprint<br/>plugin fingerprint or<br/>sha256(plugin, rule, file, line, url)"]
  RF --> OPT["optional fields carried<br/>title · location · cwe · evidence<br/>remediation · confidence · fixable"]
  OW --> F["Finding<br/>id · plugin · rule · title · severity<br/>location · owasp · cwe · evidence<br/>corroboration · newSinceBaseline"]
  FP --> F
  OPT --> F
  F --> DD["same plugin + same fingerprint:<br/>max severity · union cwe/evidence<br/>sum corroboration"]
  DD --> OUT["report JSON / SARIF / PDF + UI"]
```

## Authoring checklist

1. `node src/cli.ts plugins init my-plugin` copies `templates/plugin/` to `plugins/my-plugin/`.
2. In `plugin.json`: unique kebab-case `id`, `version`, `description`, `capabilities`, `targets`,
   `requires.binaries`, `install.hint` (shown, never run), **`links`** (`homepage`, `repository`,
   `license`) and **`valueAdd`** (one sentence on what OpenScan adds on top of the tool).
3. Implement `run(ctx)` — call `ctx.trace("my-checkpoint", { ... })` at meaningful points and set
   `remediation` on findings where you know the fix.
4. Keep a fixture test beside the plugin; `pnpm exec vitest run plugins/my-plugin`.
5. `node src/cli.ts plugins validate plugins/my-plugin`.
6. Add the id to `plugins.enable`, then `node src/cli.ts scan --target <dir> --plugin my-plugin`.

```mermaid
flowchart LR
  INIT["plugins init my-plugin"] --> EDIT["edit plugin.json + index.ts"]
  EDIT --> VALIDATE["plugins validate plugins/my-plugin"]
  VALIDATE -- "invalid" --> EDIT
  VALIDATE -- "valid" --> TEST["fixture test + integration test"]
  TEST -- "fail" --> EDIT
  TEST -- "pass" --> ENABLE["enable in openscan.config.json"]
  ENABLE --> SCAN["scan --target ... --plugin my-plugin"]
  SCAN --> TRACE["trace runId + report"]
  TRACE --> REVIEW["improve parser/rules"]
```

## Worked example

```json
{
  "schemaVersion": 1,
  "id": "my-sast",
  "name": "My SAST",
  "version": "0.1.0",
  "description": "Wraps my-sast; findings are normalised and mapped to OWASP Top 10:2025.",
  "kind": "command",
  "capabilities": ["sast"],
  "targets": ["path"],
  "requires": { "binaries": ["my-sast"] },
  "install": { "hint": "brew install my-sast", "url": "https://example.test/my-sast" },
  "links": {
    "homepage": "https://example.test/my-sast",
    "repository": "https://github.com/example/my-sast",
    "license": "Apache-2.0"
  },
  "valueAdd": "CWE metadata normalised into one schema and mapped to OWASP Top 10:2025.",
  "command": {
    "argv": ["my-sast", "--json", "--", "{target}"],
    "parser": "sarif",
    "exitCodes": { "findings": [0] }
  }
}
```

```ts
// Self-contained: the generated template defines the minimal structural types it needs
// (copy them from templates/plugin/index.ts) so it compiles in any project.
const plugin = {
  async run(ctx) {
    ctx.trace("start", { target: ctx.target.id })
    const result = await ctx.exec("my-sast", ["--check", ctx.target.path ?? ""], { timeoutMs: 60_000 })
    ctx.trace("done", { code: result.code })
    return [{ rule: "my-rule", severity: "medium", message: "Found something.", remediation: "Upgrade the dependency." }]
  },
}
export default plugin
```

## Version probe and back-links

The version probe runs the first `requires.binaries` entry's version flag — `--version` by default,
with a small per-tool table for the binaries whose flag differs (`ffuf -V`, `kics version`,
`kube-score version`, `kubeconform -v`, `kubescape version`, `naabu -version`, `nikto -Version`) —
with the runner's allowlisted environment, a neutral working directory and a 5 s timeout. It
searches stdout then stderr for the first ANSI-stripped line carrying a `major.minor` version and
falls back to the manifest `version` when the binary is absent, the flag exits non-zero or no
version line appears — the version probe never spawns an absent binary.
`links` become the finding's tool back-link in JSON, SARIF (`helpUri`, `result.properties.tool`),
the PDF tool inventory and the UI.

## Licence notes for built-in adapters

- **Semgrep** — the engine is LGPL-2.1-only, but the registry rules are under the
  **Semgrep Rules License**, which restricts commercial redistribution. Point it at your own rules
  if that matters. **Opengrep** is a compatible LGPL-2.1 fork that reads the same rules; a future
  `opengrep` adapter would reuse the `semgrep-json` parser.
- **Gitleaks** — MIT; always pass `--redact` and keep the raw report in evidence only.
- **Trivy / OSV-Scanner** — Apache-2.0; may download vulnerability databases on first run.
- **Nuclei** — MIT; active scanning needs `--allow-active`.
- **pnpm** — MIT.
- **Bandit** — Apache-2.0; **gosec** — Apache-2.0; **njsscan** — LGPL-3.0.
- **TruffleHog** — AGPL-3.0; runs with `--no-verification --fail` and never copies a raw secret
  into a finding.
- **Grype** — Apache-2.0; downloads its vulnerability database on first use.
- **Checkov** — Apache-2.0; **Hadolint** — GPL-3.0 (scans a target-root `Dockerfile`).
- **ZAP baseline** — Apache-2.0; the container image ships ZAP locally (no Docker daemon needed,
  see docs/container.md) while a host install needs ZAP plus the `zaproxy` Python package; it is
  gated by `--allow-active`.

## Safety model

- No auto-install, ever: a missing binary becomes one `plugin-unavailable` finding quoting
  `install.hint`, and no process is spawned.
- Children get an allowlisted environment (`PATH`, `HOME`, `LANG`, `TMPDIR`, manifest `env` names
  and `OPENSCAN_*` paths), a fresh work directory, capped output and a process-group kill on timeout.
  A code plugin may pass per-call `env` entries to `ctx.exec`; they are merged over that
  allowlisted environment (the ZAP plugins use this to point `ZAP_DATA_DIR` at the work directory).
- Evidence directories are 0700 and files 0600, written `O_EXCL`/`O_NOFOLLOW`; raw output may contain
  secrets and `.openscan/` is gitignored.
- Command adapters are language-agnostic. Code plugins are TypeScript in-process for v1: trusted
  code, not a sandbox.

## Scan policies

`policies.<name>` bundles per-target settings, selected with `--policy <name>`:

```json
{ "policies": { "dast-light": {
  "enable": ["nuclei", "httpx"],
  "args": { "nuclei": ["-tags", "cve"] },
  "safety": { "allowActive": true, "allowCredentialed": true }
} } }
```

A policy's `enable` replaces `plugins.enable`, its `args` are appended to `plugins.args`
(the 32-entry cap still applies), and its `safety` is merged over the configured consent.
`--preset` and `--policy` compose with `--plugin` exactly as before.

Other DAST flags: `--api-spec <path|url>` passes a spec to `schemathesis` as its first argument
(the plugin must be enabled); `--fail-on-new <severity>` exits 2 only when a finding the baseline
did not have is at or above the threshold; `retest <runId>` re-runs a finished run's plugin set
against the same target (consent flags are forwarded, e.g. `retest <runId> --allow-active`).

## Request attack (`--attack-spec <file>`)

The built-in `attack` code plugin is an Intruder-equivalent request attack engine: it sends one
templated HTTP request per payload combination, at a bounded concurrency and rate, and reports one
`attack-hit` finding per response that passes its match/filter predicates. It is a DAST plugin
(`--allow-active`, `--allow-remote` off loopback) and runs alone (`exclusive`). The spec is
operator-authored JSON, `schemaVersion: 1`, at most 1 MiB:

```json
{ "schemaVersion": 1, "name": "login probe", "severity": "medium",
  "request": { "method": "POST", "url": "https://app.example/login?u=§user§",
               "headers": { "Content-Type": "application/json" }, "body": "{\"p\":§pass§}" },
  "payloads": { "user": ["alice", "bob"], "pass": ["x", "y"] },
  "mode": "cluster-bomb",
  "rate": { "concurrency": 2, "ratePerSecond": 5, "timeoutMs": 10000 },
  "match": { "status": [200], "bodyIncludes": ["token"] },
  "filter": { "bodyIncludes": ["invalid"] } }
```

- **Markers** use Burp's `§name§` syntax and may appear only in the URL query string, header values
  and the body — never in the scheme, host, port or path, and never in a header name. Every marker
  must have a payload set and every payload set must be used.
- **Modes**: `sniper` varies one marker occurrence at a time (the others are blank),
  `battering-ram` writes one payload into every occurrence of a single marker,
  `pitchfork` walks distinct markers in lockstep to the shortest set, and `cluster-bomb` is the
  Cartesian product over distinct markers. A plan is refused above 10,000 requests.
- **Match and filter**: a response is a hit when every declared `match` predicate is true (absent
  `match` = true) and no declared `filter` predicate is true. Predicates are `status` (list),
  `minLength`, `maxLength`, `bodyIncludes` (all listed strings), `bodyRegex` and `headerRegex`
  (matched synchronously against the first 64 KiB; keep operator regexes simple, since a
  catastrophic-backtracking pattern can stall the run). Regexes are validated when the spec loads.
  `minLength` and `maxLength` compare against the bytes read, capped at 1 MiB, so a length
  threshold above 1 MiB can never be met.
- **Consent and scope**: the template URL's origin must equal the `--target` URL's origin; with
  `--authorization` the template URL is decided as well, so the record's host, port and path bound
  covers every request. Payloads may carry `{env:NAME}` / `{file:path}` secret references; they
  need `--allow-credentialed` and are resolved per request. Reserved transport headers (`Host`,
  `Content-Length`, `Transfer-Encoding`, `Connection`, `Expect`, `Upgrade`, `TE`) and the
  `CONNECT`, `TRACE` and `TRACK` methods are refused.
- **What is recorded**: one evidence file `attack/attack-results.json` (0600) holds the request
  index, marker names with payload indices, raw payload templates (references intact), status,
  body length, duration, predicate labels and any error string — never request/response bodies,
  headers or resolved values. A finding carries the template URL, the spec severity, the evidence
  label and a 64-hex SHA-256 fingerprint over the rule, spec name, mode and request index.
- **Where the spec comes from**: `--attack-spec <file>` (resolved against the config root and
  prepended to the plugin's args), or `plugins.args.attack` / a policy (`--policy`) whose first
  entry is the spec path. Both are validated the same way before a run starts.
- `report` forwards `--attack-spec <file>` to each per-target scan. One spec has one origin, so
  every target row's origin must equal the spec origin or that row fails (and `report` exits 1).
  `retest <runId>` forwards the flag too; re-supply it with the run's consent flags.

- **Authorization replay (optional `authz` block)**: `"authz": { "headers": { ... },
  "lengthTolerancePercent": 0..100 }`. With `authz` the plugin sends each planned request as the
  privileged baseline and, only when the baseline is a hit under `match`/`filter`, sends the same
  request again with the `authz.headers` overrides applied case-insensitively (an empty value
  removes that header). `authz.headers` holds 1..32 headers (reserved transport headers, `§`
  markers and NUL/CR/LF are refused; case-insensitive duplicates are refused; values may carry
  `{env:NAME}` / `{file:path}` references resolved per request, needing `--allow-credentialed`).
  The unprivileged replay is a bypass when it has the same status and the same body SHA-256 as the
  baseline (basis `hash`); with `lengthTolerancePercent` above 0, a body length within that
  percentage of the baseline also counts (basis `length`). Each bypass is reported as an
  `authz-bypass` finding (title `authz bypass: <spec name>`, the spec severity, the template URL and
  a 64-hex SHA-256 fingerprint over the rule, spec name, mode and request index) with evidence
  `attack/authz-results.json` (0600), which records the sorted `authz` header names with `set` /
  `remove` actions — never a header value in any form, a body or a response header. With `authz`,
  `attack-hit` findings are not emitted; a pair sends at most two requests, so the wire bound is
  2 × the plan count (the 10,000-plan cap is unchanged). An older binary rejects a spec carrying
  `authz` at the strict schema; the trace records an `attack-authz` checkpoint with counts only.

## Replay and compare (`replay`)

`replay send <request-file>` resends a saved raw HTTP request once and stores the exchange;
`replay diff <replayA> <replayB>` compares two recorded responses. It is the manual
Repeater/Comparer equivalent: one operator-selected request, not a plugin scan, so there is no
`--allow-active` requirement.

- **Request file**: raw HTTP text — request line (`METHOD target HTTP/1.1`), header lines, one
  blank line and an optional body; CRLF or LF; UTF-8; at most 1 MiB (body 1 MiB). The target is
  origin-form (`/path?query`, with a required `Host` header; scheme `http`) or an absolute
  `http(s)://` URL; `*` and authority-form are refused. Header names must be tokens, obs-fold and
  duplicate names are refused, `Transfer-Encoding` is refused, the `Host`/`Content-Length`/
  `Connection`/`Expect`/`Upgrade`/`TE` framing headers are dropped or recomputed by the transport,
  and `CONNECT`/`TRACE`/`TRACK` or a body on `GET`/`HEAD` are refused.
- **Edit file** (`--edit <file>`): strict JSON `{ method?, url?, headers?, body? }`; a header value
  or `body` of `null` removes it, headers replace case-insensitively; reserved transport headers
  (including `Host`) are refused.
- **Secret references**: `{env:NAME}` and `{file:path}` may appear in the URL path or query (never
  in the authority: scheme, host, port or userinfo), header values and the body. They need
  `--allow-credentialed` (or `safety.allowCredentialed`) and are resolved into the in-memory wire
  request before any send. Fields without a reference are sent as written (the 8192-character
  secret cap applies only to reference-bearing fields).
- **Consent and scope (resolve, then scope)**: references resolve first; final validation,
  `--allow-remote` (off loopback) and `--authorization <file>` then apply to the **resolved** URL
  before any fetch. No redirect is followed; `--timeout <ms>` is 500..60000 (default 10000).
- **Record**: `.openscan/replays/<replayId>/replay.json` (0700 directory, 0600 file, gitignored,
  newest 100 kept), holding the effective request after edits (reference tokens intact) and the
  response (`ok: true` with status, header name/value pairs split at the first `:` with one leading
  space trimmed, body, byte length, `bodyCapped` = bytes >= 1 MiB (conservative: an exact-1-MiB
  body sets it) and duration; or `ok: false` with the error). Resolved reference values and the
  resolved wire request are never recorded; literal operator traffic and the response body are
  recorded as-is and are sensitive.
- **Diff**: status, case-insensitive sorted header add/remove/change groups, full-body SHA-256 and
  byte length, and an LCS line diff over the first 500 lines / 64 KiB of each body
  (`truncatedForDiff`; `capped` when either recorded body hit the 1 MiB cap, so tails were not
  compared); text by default, `--json` for the typed object; exit 0 even when responses
  differ, 1 for a failed recorded response, an unknown id or a usage error.

### Login sequence (`--login <file>`)

`replay send <request-file> --login <file>` runs a declarative HTTP login sequence before the
target request: the extracted variables and an in-memory cookie jar feed every rendered step and
the target request. It is the recorded-login/session-handling equivalent for a CLI.

- **Descriptor**: strict JSON (`schemaVersion: 1`) loaded from a regular file of at most 1 MiB,
  resolved against the config root: `{ schemaVersion: 1, steps: [...], revalidateOn?: [...] }`.
- **Steps**: 1..20 entries of `{ request: { method, url, headers?, body? }, expect, extract? }`.
  The request follows the replay request rules (http(s), no userinfo or fragment, method not
  `CONNECT`/`TRACE`/`TRACK`, reserved transport headers refused, no `Transfer-Encoding`, no
  control characters, no body on `GET`/`HEAD`). `expect` declares at least one of `status`
  (1..10 codes in 100..599), `bodyIncludes` (1..200 chars) or `bodyRegex` (1..500 chars, matched
  against the first 64 KiB of the body); a failed step aborts before the target with a message
  naming the step index and the failed key only.
- **Extraction**: 0..8 `{ name, from: "body" | "header", header?, regex, group? }` per step, where
  `group` defaults to 1 and must not exceed the regex's capture-group count; variable names are
  unique across the descriptor; body and header regexes run over the first 64 KiB of the response.
  An extracted value must be at most 1024 characters with no control characters.
- **TOTP**: a step may carry an optional strict `totp` block `{ name, secret, digits?, period?,
  algorithm? }`: `secret` must be exactly one `{env:NAME}` or `{file:path}` reference (never a
  literal), `digits` 6..8 (default 6), `period` 1..300 s (default 30), `algorithm` `sha1`,
  `sha256` or `sha512` (default `sha1`). The RFC 6238 code is derived immediately before that
  step is rendered using the session clock (a `revalidateOn` re-login gets a fresh code), stored
  as variable `name` usable in that step, later steps and the target, and never appears in errors,
  the replay record or the summary (names only; the secret is never sent or recorded).
- **Placeholders and references**: a double-brace placeholder names a variable extracted by an
  **earlier** step and is inserted verbatim (never in a URL authority); `{env:NAME}` /
  `{file:path}` references resolve in the same single pass. Rendering is single-pass: neither a variable value nor a resolved secret is
  rescanned, so a server-extracted `{env:...}` string is never treated as a reference. Rendered
  URLs (≤ 4096 characters), header values (≤ 8192 bytes) and bodies (≤ 1 MiB) are re-validated
  before each send. The target request may use any declared variable and no other placeholder.
- **Cookie jar** (in memory only, RFC 6265-lite without a public-suffix list): cookies parsed from
  each response's separate `Set-Cookie` values; host-only unless a `Domain` attribute (leading dot
  stripped, ASCII case-insensitive) domain-matches a non-IP host; default-path and path matching;
  `Secure` only on https; `Max-Age` over `Expires`; expired cookies dropped and a clearing
  `Set-Cookie` (`Max-Age=0` or a past `Expires`) removes the stored cookie of that name, domain
  and path; ports on one host share cookies; capped at 4096 bytes per value, 50 cookies per jar
  and 8192 bytes per `Cookie` header. Jar cookies are merged into every step and the target; a literal `Cookie` header keeps
  its pairs and wins on a name collision.
- **Consent and scope**: any `--login <file>` requires `--allow-credentialed` (or
  `safety.allowCredentialed`) before any fetch, and reference preflight covers the descriptor and
  the request. Every rendered step URL and the target URL is checked after substitution and
  reference resolution, before its fetch: `--allow-remote` (off loopback) and
  `--authorization <file>` apply per request; when the rendered URL came from a reference or
  placeholder the authorization refusal never quotes it. No `--allow-active`; no redirect is
  followed; `--timeout <ms>` and the SIGINT/SIGTERM signal apply to each request.
- **Re-auth**: an optional `revalidateOn` list of 1..5 status codes; when the target response
  status is in it, the sequence reruns once with a fresh jar and the target is resent once (the
  second response is recorded as-is). Worst case is 2 × 20 steps + 2 target requests = 42 requests.
- **Record**: the record's `request` stays the effective unresolved request (reference and
  placeholder tokens intact, no jar cookie); an optional strict `login` summary carries
  `{ steps, cookieNames, variableNames, reauthenticated }` — the descriptor's declared step count
  and sorted names only. A cookie value, variable value, resolved reference, login response body or
  header is never recorded. A mid-sequence failure (expectation, extraction, guard refusal, failed
  step or unknown placeholder) exits 1 with no replay record written; a target that was sent but
  failed records `ok: false` as usual.

Phase 4 candidates (not implemented): out-of-band interaction (interactsh-style), user-defined scan
checks, HTTP/2 single-packet racing, feeding the login cookie jar into the `attack` plugin, and
hex/byte or JSON semantic diff.
