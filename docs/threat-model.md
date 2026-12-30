---
layout: default
title: OpenScan threat model
description: Trust boundaries, controls and NIST SSDF mapping for OpenScan
---
# OpenScan threat model

A short, honest model of what OpenScan trusts, what it controls, and what remains. Mapped to
**NIST SSDF (SP 800-218)** practices where useful.

## Trust boundaries

1. **The scanned target** — untrusted. Its files, names and (for URL targets) responses can be
   hostile. Controls: bounded lstat walk refusing symlinks that escape the target (only the target's
   own ancestor workspace `node_modules` store is allowed), hostile leading-dash target names
   rejected, JSON nesting depth cap 64, output caps (10 MiB stdout / 1 MiB stderr), timeout and
   process-group kill, parser timeouts, single-pass `{target}` substitution and `--` inserted before
   standalone target arguments.
2. **OpenScan plugins** — trusted local code. Code plugins run in-process with the invoking user's
   privileges; command adapters spawn their tool as that user. OpenScan is **not a sandbox**; only
   enable plugins you have reviewed (the CLI prints this warning). A malicious plugin can read any
   file the user can read.
3. **Third-party tool binaries** — trusted local executables. They run with an allowlisted
   environment (`PATH`, `HOME`, `LANG`, `TMPDIR`, manifest `env` names, `OPENSCAN_*`), never a shell,
   and never installed automatically: a missing binary becomes one `plugin-unavailable` finding
   quoting `install.hint`.
4. **The local web UI/API** — loopback only (`127.0.0.1`), read-only (non-GET returns 405),
   requires a loopback `Host`, same-origin or absent `Origin`/`Sec-Fetch-Site`, and the
   `x-openscan-request: 1` header on every `/api/*` request; responses carry CSP `object-src 'none'`
   and `X-Content-Type-Options: nosniff`; the browser UI renders with `textContent`.
5. **Evidence and run data** — `.openscan/` and `evidence/` are gitignored; evidence files are
   written 0600 with `O_EXCL|O_NOFOLLOW` inside 0700 directories; raw output may contain secrets and
   is documented as sensitive. The opt-in incremental cache (`scan.cache`) stores capped raw stdout
   under `.openscan/cache` with the same permissions and is pruned to the kept runs, so cached
   output is retained no longer than the evidence that already holds it; adapters that can emit raw
   secrets declare `capabilities: ["secrets"]` and are never cached. Secret-scanner findings redact values (gitleaks, trufflehog, bandit
   B105/B106/B107); parser errors carry fixed strings with no raw output excerpt; `plugin-error`
   findings quote the last 2 KB of raw stderr, so tools/plugins must not print secrets to stderr.
   The replay store `.openscan/replays/` holds raw request/response traffic (0700 dirs, 0600 files,
   gitignored, newest 100 kept): resolved `{env:NAME}` / `{file:path}` values are never stored (the
   record keeps the reference tokens), while literal operator-typed secrets and response cookies
   are raw evidence like a tool's stdout; `replay send` sends one operator-initiated request and
   still requires `--allow-remote` off loopback and honours `--authorization` on the resolved URL.
   A login sequence (`replay send --login <file>`) keeps its cookie jar and extracted variables in
   memory only, requires `--allow-credentialed`, resolves descriptor credentials from secret
   references and records a names-only `login` summary (step count, sorted cookie and variable
   names, a re-auth boolean) — never a cookie value, variable value, resolved reference or login
   response; each rendered step URL and the target URL is scope- and authorization-checked after
   substitution, before its fetch. `{file:path}` secret references resolve inside the config root
   (a real path outside it, `..` or an escaping symlink is refused; the file is opened
   `O_NOFOLLOW`). `pnpm-audit` runs in an isolated work directory containing only copied manifest
   and lockfile, empty npm config files, a workspace file pinning the pnpm workspace root inside
   that directory and a pinned public registry, so neither a target `.npmrc` nor an ancestor
   workspace file can redirect its network destination. Command adapters whose raw stdout can echo
   source or secrets carry `cacheExcluded: true` (bandit, semgrep, opengrep, njsscan, gosec,
   devskim, psalm) and are never cached. AI egress sends finding prose (`title`, `message`, `remediation`) after pattern
   redaction; it may contain tool-derived excerpts, and no evidence file, log, work directory or
   target source file is read (`docs/ai-assistance.md`).
6. **The container** — non-root `USER 10001:10001`, no Docker socket, caches under
   `/home/openscan/.cache`, `/zap/wrk` owned by 10001; the run contract recommends
   `--cap-drop=ALL --security-opt=no-new-privileges`.

## NIST SSDF (SP 800-218) mapping

| SSDF practice | How OpenScan addresses it |
|---|---|
| PS.1 / PS.2 / PS.3 — protect the code and release provenance | public repo, PRs required (`compliance.json`), MIT licence, review and security gates on every change; `run.json` records tool versions (`tools[]`), manifest SHA-256 per plugin and report formats; `container/versions.json` is the single source of tool versions enforced by `scripts/check-versions.mjs` and the Dockerfile `versions-check` stage |
| PW.4 / PW.5 / PW.6 — secure build and code | Zod validation at boundaries, strict TypeScript, no shell, env allowlist, symlink/JSON-depth hardening, tests for every parser/adapter and runner control |
| PW.7 / PW.8 — verify the release | `pnpm test`, `typecheck`, lab 21 tests, release e2e, `check:pack`, `check:versions`, container smoke (`pnpm run test:container`) including a real ZAP baseline scan |
| RV.1 / RV.2 / RV.3 — identify and remediate vulnerabilities | `SECURITY.md` (private advisory reporting, 14-day response target), dependency updates pinned via `container/versions.json`, `pnpm audit`/`osv-scanner`/trivy/grype in the catalogue; vulnerability reports are fixed and released under a new version |
| RV.2 — root-cause analysis | review gate and security pass per change; findings in `TASKS.md` history |

## Residual risks and non-goals

- **No sandboxing.** In-process code plugins and spawned tools run with the user's privileges; the
  environment allowlist hides variables but does not stop a process reading files.
- **Target scope is advisory.** OpenScan passes the target descriptor, but a plugin can access
  anything the user can.
- **Tools that can execute target code.** `psalm` loads the target's `psalm.xml` and Composer
  autoloader, `pip-audit` project mode installs the target's declared dependencies into a temporary
  virtual environment, and the `lab` plugin runs the target's test suite. These run code from the
  scanned repository with the invoking user's privileges, so point them only at targets you trust.
  `secretlint` is invoked with an inline JSON config so it never loads a target `.secretlintrc*`; a target `.secretlintignore` is still honoured (secretlint always reads it and has no flag to disable it), an accepted residual bypass documented here rather than hidden.
- **DAST is active only when asked.** `nuclei` and `zap-baseline` require `--allow-active`; running
  them against third-party sites needs authorisation. ZAP baseline scans are unauthenticated by
  default; authenticated flows are out of its reach without a session.
- **Scan completeness is not proof of security.** Automated tools give breadth, not completeness
  (OWASP WSTG); reports state "no findings from these tools at these versions", never "secure" or
  "compliant". ASVS coverage marks manual requirements as `not-covered`, never as passed.
- **First-use network downloads.** trivy/osv-scanner/grype databases and `pnpm audit` still need
  network; ZAP runs attempt add-on updates.
- **Publishing credentials** are operator-owned and never stored in the repository or image.
