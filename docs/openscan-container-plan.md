---
layout: default
title: OpenScan container deliverable plan
description: "OpenScan self-contained container plan: image build, pinned tool versions and smoke checks."
sitemap: false
---
# OpenScan container deliverable — plan

Depth: **cross-cutting** (container build, dependency pinning, packaging, tests and docs).
Operator objective (2026-12-15): make the deliverable a self-contained container that includes
every dependency (nuclei, ZAP and every other adapter tool) and documents every dependency version
in the package for reproducibility.

## Decision

Build a reproducible multi-stage `Dockerfile` at the repository root that compiles OpenScan and
installs all 14 tool adapters (13 command adapters plus the `zap-baseline` code plugin) plus the
`lab` code plugin's runtime (15 plugins total, matching `AGENTS.md:87` and `README.md:90`). The
image is the deliverable for execution; the npm package contract is unchanged and the npm tarball
gains the machine-readable versions file. This plan is a historical record that IS shipped with
the docs (`docs/` is in `package.json:21-32`, `src/release/pack-check.ts:77` requires every file
under `docs/`, and the Dockerfile copies `/src/docs` to `/app/docs`); the authoritative user guide
is `docs/container.md`.

1. **Single source of truth for versions.** New `container/versions.json` (`schemaVersion: 1`,
   `image.base`, `image.digest`, `aptPackages[]`, `dependencies[]` with `id`, `kind`, `version`,
   `source`, optional `asset`, `sha256`, `dockerArg`, `versionCommand`, `versionPattern`,
   `templatesRef`) lists every bundled dependency: OpenScan, node, pnpm, python3, Java, the four
   pip-installed scanners (semgrep, bandit, njsscan, checkov), the two supporting pip packages
   (zaproxy, pyyaml), the eight single release binaries (gitleaks, trivy, osv-scanner, nuclei,
   trufflehog, grype, gosec, hadolint), nuclei templates, ZAP (`ZAP_2.17.1_Linux.tar.gz` plus the
   vendored ZAP baseline scripts `docker/zap-baseline.py` and `docker/zap_common.py` copied from
   zaproxy tag v2.17.1), and the apt packages. Where a value cannot be known before the first
   build it is marked `unverified` in the file and pinned by the task that builds that stage.
2. **The image cannot drift from the file.** `scripts/check-versions.mjs` validates the dockerfile
   mode (bidirectional ARG strictness: every dependency with `dockerArg` has a matching
   `ARG <NAME>_VERSION=` in the Dockerfile and every `ARG *_VERSION=` maps to a dependency, plus
   the `FROM` digest equals `image.digest`), the docs mode (the marked versions table in
   `docs/container.md` equals the JSON), the package mode (package.json version equals the OpenScan
   entry), the installed mode (each installed tool's probe, each installed apt package version and
   each installed command's version equal the file; it accepts an optional package path and
   auto-skips the OpenScan package check when no package file is present), and the self-test mode.
   The Dockerfile runs the dockerfile mode in a `versions-check` stage (build fails on drift), runs
   the installed mode in the `tools` stage (auto-skipping OpenScan because that stage has no
   package.json) and runs the installed mode with package /app/package.json in the smoke test; the
   builder stage runs the package mode against /src/package.json. The dockerfile-check stage passes
   at T7 because T7 declares the complete ARG block (including `unverified` placeholders) up front.
3. **Image shape.** Seven Dockerfile stages: `versions-check`, `base` (`node:24-bookworm-slim`,
   apt dependencies, non-root user `openscan` created with `useradd -m` uid 10001 gid 10001 so
   `/home/openscan` is owned 10001:10001, pinned pnpm 10.30.3 installed from
   `container/versions.json`, copies `container/versions.json` and `scripts/check-versions.mjs` to
   `/opt/openscan/container/` and `/opt/openscan/scripts/`), `binaries` (eight release binaries
   with checksum verification and version probes), `python-tools` (venv at
   `/opt/openscan-venv` with six pip packages), `tools` (copies the binaries, installs ZAP into
   `/zap` with `/zap/wrk` owned by `openscan`, installs pinned nuclei templates, enforces the
   installed-version check), `builder` (pnpm 10.30.3, `pnpm install --frozen-lockfile`,
   `pnpm run build`, production-only `node_modules`), and `runtime` (creates `/work` and
   `/home/openscan/.cache` owned 10001:10001 before `USER`, copies `/src/dist`, `/src/node_modules`
   and `package.json` to `/app/`, copies docs to `/app/`, copies `openscan.config.json` to `/work/`,
   copies the smoke fixture to `/opt/openscan-smoke`, symlinks `/usr/local/bin/openscan` →
   `/app/dist/src/cli.js`, full OCI labels, numeric `USER 10001:10001`,
   `COPY --chown=openscan:openscan`, `WORKDIR /work`, `ENTRYPOINT ["openscan"]`,
   `CMD ["--help"]`). The compiled CLI is required because Node refuses type-stripping inside
   `node_modules` (`AGENTS.md:31-32`) and `bin.openscan` is the compiled dist/src/cli.js path
   (`package.json:19`), with `isMain` using `fs.realpathSync` so a symlinked bin works
   (`src/cli.ts:462-469`). Plugin discovery prepends the compiled `dist/plugins` via
   `builtinPluginsDir()` (`src/core/config.ts:86-88`, `src/core/registry.ts:129`), so no `plugins/`
   source directory is shipped.
4. **ZAP without Docker-in-Docker.** `/zap` holds `ZAP_2.17.1_Linux.tar.gz` extracted and
   flattened (`tar -xzf ... -C /zap && mv /zap/ZAP*/* /zap/ && rm -rf /zap/ZAP*`); `/zap/wrk`
   exists and is owned by `openscan` because zaproxy v2.17.1 rejects file options such as
   -J <report path> with exit 3 when `/zap/wrk` is missing. `/zap/zap-x.sh` (from
   `docker/zap-x.sh`) execs `/zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP}" "$@"`. The executed
   reality is that `zap-baseline` is a code plugin (`plugins/zap-baseline/index.ts:18`,
   `plugins/zap-baseline/plugin.json:7`) that runs `zap-baseline.py -J <evidence path> -t{target}`
   and parses the written report file, because writing /dev/stdout fails when stdout is a pipe. In
   a container upstream v2.17.1's default path uses the Automation Framework
   (`/zap/zap-x.sh -cmd`), which routes -J through the automation report job whose reportDir is
   `/zap/wrk/`, producing `/zap/wrk//dev/stdout.json` instead of the plugin's absolute report path.
   `docker/zap-baseline.py` is therefore vendored from zaproxy tag v2.17.1 with the in-container
   Automation Framework default disabled (use_af = False, a documented minimal deviation like the
   loopback host patch in T43) so the non-Automation-Framework path honours that absolute report
   path; the rest of the vendored files stay upstream. `docker/zap-baseline.py` and
   `docker/zap_common.py` are installed to `/usr/local/bin/` with the ZAP launch host patched to
   `127.0.0.1` and the venv provides `zaproxy` and `pyyaml`. Upstream's baseline script runs
   -addonupdate -addoninstall pscanrulesBeta on every run unless -silent is passed, so each ZAP
   run attempts add-on network updates; docs state this and call the image version-pinned, not
   offline for ZAP add-ons. `AGENTS.md:91-92` records that ZAP is probed with -h not --version, so
   `doctor` may report the manifest version for it; the smoke script runs a mandatory bounded
   baseline scan against a loopback HTTP server with the allow-active flag (asserting parsed
   findings and no parse error) and checks the wrapper, `/zap/wrk` and the baseline script's -h
   option directly.
5. **Runtime contract changes are limited and listed.** Two plugin changes were applied during
   execution: `plugins/gitleaks/plugin.json` now uses --report-path - instead of /dev/stdout
   (`plugins/gitleaks/plugin.json:31-32`), and `plugins/zap-baseline/plugin.json` is a code plugin
   (`plugins/zap-baseline/index.ts`) writing and parsing an evidence report file. No other adapter
   manifest, parser, plugin runtime contract or `targets/` file is modified; the additive source
   edits listed in Decision 8 (ASVS tagging, coverage, SARIF taxonomies and CLI presets) and their
   tests are the only other source changes. Existing gates in `compliance.json:5-13` remain valid.
   The npm tarball gains `container/versions.json` in `files` (`package.json:21-32`) and the ASVS
   data files; `src/release/pack-check.ts` asserts both; `docs/container.md` references them.
6. **Publishing is operator-owned.** `docs/release.md` documents building and pushing
   `ghcr.io/simonmak-ascent/openscan:1.0.0` and `:latest` with operator credentials; no token is
   baked into the image or repo (`AGENTS.md:98-102`). The image bundles third-party binaries, so
   `THIRD-PARTY-NOTICES.md:3` and `docs/release.md:57` wording is qualified for the container while
   the npm package still bundles none.
7. **Five build-time values are unverified until a named build step pins them** (settling task in
   parentheses, with the exact command): release asset names, checksum file names and SHA-256 for
   the eight release binaries and ZAP (T8, T9, T12 fetch each URL and run `sha256sum -c`; a wrong
   name fails the stage build); exact pip patch versions for bandit 1.9.x, njsscan, checkov,
   zaproxy and pyyaml (`pip index versions <pkg>` in T10, T11); the `node:24-bookworm-slim` manifest
   digest and exact Debian bookworm apt package versions (`docker image inspect` and `dpkg-query`
   in T7, recorded in `image.digest` and `aptPackages[]`); the pinned nuclei-templates tag and its
   default install path (`HOME=/home/openscan nuclei -tv` and `nuclei -tl` in T13); and the ZAP
   version probe flag plus the vendored scripts' imports (`/zap/zap.sh -version` and the baseline
   script's -h option in T12). T31 records the resolved values in `container/versions.json`,
   `Dockerfile` and `docs/container.md`; T47 reruns `node scripts/check-versions.mjs` and the smoke
   suite over the final bytes.
8. **OWASP ASVS 5.0 Level 1/2 identification (additive, no new npm dependency).**
   Vendor the official ASVS 5.0.0 CSV at `src/core/data/asvs-5.0.0.csv` with provenance in
   `src/core/data/README.md` (source URL
   `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv`,
   retrieval date, upstream licence as published): 345 requirements, L1 70, L2 183, L3 92, chapters
   V1–V17. The CSV `req_id` starts with `V` (for example `V1.1.1`); the canonical requirement id is
   `v5.0.0-` plus `req_id` with the leading `V` stripped (for example `v5.0.0-1.1.1`), matching
   the ASVS v5.0.be→v5.0.0 mapping YAML at the OWASP ASVS repository path 5.0/mappings/ (URL
   `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/mapping_v5.0.be_to_v5.0.0.yml`).
   `src/core/asvs.ts` parses the CSV (quoted fields) and types
   requirement id, chapter, section, description and level 1|2|3.
   `src/core/data/asvs-5.0.0-cwe.json` is a derived CWE→ASVS crosswalk keyed `CWE-<n>` with values
   sorted arrays of canonical ASVS ids, many-to-many, built from the ASVS repo's v5.0.be mapping at
   `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/v5.0.be_cwe_mapping.json` and
   `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/mapping_v5.0.be_to_v5.0.0.yml`
   with provenance fields (source URLs, derived=true, date, and the count of skipped v5.0.be keys
   with no v5.0.0 target; 8 such keys are documented in the data README and guide).
   `src/core/data/asvs-5.0.0-rules.json` holds a tiny cited rule-id override map (bandit:B608,
   gosec:G201, obvious semgrep rules). Docs record that this is a derived mapping, not an official
   OWASP 5.0 CWE mapping. Findings gain optional `asvs?: string[]` (`src/core/findings.ts:22-43`,
   `src/core/plugin.ts:115-126`), normalised from CWE via the derived map plus raw override and
   unioned on dedupe (`src/core/findings.ts:222-247`); requirement status is only `reported`,
   `checked-no-finding` (only when a capability→chapter/requirement matrix maps an enabled tool
   class to that chapter and the plugin outcome is `ok` or `findings`; `error`, `timeout` and
   `parse-error` never count as checked) or `not-covered` — never pass or compliant.
   `src/core/report/asvs.ts` builds per-requirement rows and per-chapter L1/L2 totals, wired into
   the JSON report as an optional top-level `asvsCoverage?` on `ScanReport` (`src/core/report/json.ts:22-65`;
   optional so existing web and test literals stay valid), a PDF appendix page emitted only when
   coverage is present (`src/core/report/pdf.ts:294-327`) and SARIF `run.taxonomies` (CWE,
   OWASP Top 10:2025, ASVS 5.0.0), `result.taxa`, string-valued
   `rule.properties["security-severity"]` (for example "8.0") and `precision` with enum
   `very-high|high|medium|low` from confidence (`src/core/report/sarif.ts:26-95`). CLI presets
   --preset owasp-l1 (semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, bandit, njsscan) and
   --preset owasp-l2 (L1 plus gosec, trufflehog, grype, checkov, hadolint; DAST nuclei and
   zap-baseline stay opt-in behind --allow-active) replace the configured `plugins.enable` list
   while still honouring `plugins.disable` and `plugins.override`; combining --preset with
   explicit --plugin is a usage error (`src/cli.ts:105-149`). Guide in `docs/owasp-asvs.md`,
   whose mapping and preset text states scanners give breadth only (WSTG).
9. **Industrial/container standards (bounded edits to the container work).** The Dockerfile sets
   the full OCI label set: title, description, source (`package.json:13`), version (`package.json:3`),
   revision (commit/build ARG), licenses MIT, and `org.opencontainers.image.base.digest` equal to
   the base image manifest digest from `container/versions.json` (not derived from package.json or
   commit). It uses numeric `USER 10001:10001`, `COPY --chown=openscan:openscan`, no `ADD` of URLs,
   and explicit cache envs (`TRIVY_CACHE_DIR=/home/openscan/.cache/trivy`,
   `GRYPE_DB_CACHE_DIR=/home/openscan/.cache/grype`, `XDG_CACHE_HOME=/home/openscan/.cache`,
   `NUCLEI_TEMPLATES_DIR=/home/openscan/nuclei-templates`). `docs/container.md` and README document
   the run contract (--user "$(id -u):$(id -g)" for bind-mount ownership,
   --cap-drop=ALL --security-opt=no-new-privileges, writable `/work`, `HOME` and `/zap/wrk`) and
   state truthfully that the image is version/checksum pinned but not bit-for-bit reproducible,
   that trivy/grype databases and pnpm audit still download on first use while nuclei templates and
   ZAP are bundled, that each ZAP run attempts add-on network updates, and that SBOM/provenance/cosign
   signing are optional operator steps not claimed (no SLSA level claim), and that
   `docker/zap_common.py` is patched from upstream's ZAP launch host `0.0.0.0` to `127.0.0.1`.
   New `docs/threat-model.md` records trust boundaries, existing controls (no-shell argv, env
   allowlist, redaction, loopback guard plus `x-openscan-request`, --allow-active/--allow-remote,
   0600 evidence, non-root container), a NIST SSDF practice mapping (PS.3 provenance, PW/RV) and
   residual risks, linked from README and AGENTS; smoke asserts OCI labels and numeric uid.

Out of scope: CI workflow changes (none exists, `AGENTS.md:12`), multi-arch images, publishing the
image from a task (documented operator step only), changing adapter manifests or parsers, new npm
dependencies, and any certification/compliance claim.

## Open questions

None open. Every build-time unknown is recorded as an unverified value in Decision item 7 with its
settling task and command.

## File-by-file change list

New files (24):

| path | purpose | task |
|---|---|---|
| `container/versions.json` | single machine-readable source of truth for every bundled dependency version, source, asset/checksum, version probe and apt package | T1 (initial), T7–T14, T31 (resolved values) |
| `scripts/check-versions.mjs` | drift checker: dockerfile mode (bidirectional ARG strictness), docs mode, package mode, installed mode (accepts a package path, auto-skips when absent), self-test mode; node-builtins only | T2 |
| `.dockerignore` | excludes `.git`, `node_modules`, `dist`, `.openscan`, `evidence`, `coverage`, `.env*`, `.playwright-mcp`, `.difflens`, `*.db`; keeps `targets/` in the build context because `pnpm-workspace.yaml` owns `targets/*` (`AGENTS.md:23`) but the final stage never copies it | T3 |
| `docker/zap-x.sh` | executable wrapper `/zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP}" "$@"` | T4 |
| `docker/zap-baseline.py` | ZAP baseline driver vendored from zaproxy tag v2.17.1 with the in-container Automation Framework default disabled (use_af = False) so the non-AF path honours the code plugin's absolute -J report path; deviation documented | T4, T44 |
| `docker/zap_common.py` | ZAP baseline shared library vendored from zaproxy tag v2.17.1, installed to `/usr/local/bin/`; T43 patches the ZAP launch host from `0.0.0.0` to `127.0.0.1` as a documented deviation | T4, T43 |
| `docker/smoke-target/app.py` | smoke fixture with a clearly fake high-entropy password/api_key value that gitleaks and bandit report | T5 |
| `docker/smoke-target/app.js` | smoke fixture with an `eval` call for njsscan | T5 |
| `docker/smoke-target/target.json` | path target descriptor `{"id":"openscan-smoke","kind":"path","path":"."}` so `loadTarget` accepts `/opt/openscan-smoke` | T5 |
| `docker/smoke-config.json` | `openscan.config.json` shape enabling all 15 plugins so `doctor` checks every binary | T6 |
| `Dockerfile` | multi-stage image: base with pinned pnpm and home owned 10001:10001, binaries, tools with `/zap/wrk`, builder, runtime with `/work` and cache dirs, full OCI labels, numeric `USER 10001:10001`, `COPY --chown=openscan:openscan`, no URL `ADD`, cache envs | T7–T16, T42 |
| `scripts/container-smoke.sh` | builds `openscan:test`, runs the container assertions, fixture scan, installed-version check with package /app/package.json, `/zap/wrk` check and ZAP checks | T17–T18, T46 |
| `docs/container.md` | build/run/scan guide, image contents, run contract (--user, cap-drop, no-new-privileges, cache envs, `/zap/wrk`), reproducibility/SBOM/provenance/add-on honesty, ZAP/nuclei notes including the vendored patch deviations, non-root, GHCR reference, marked versions table generated from `container/versions.json` | T22, T31, T44 |
| `src/core/data/asvs-5.0.0.csv` | official OWASP ASVS 5.0.0 requirements CSV vendored offline (345 requirements, L1 70, L2 183, L3 92) | T32 |
| `src/core/data/README.md` | provenance note for the ASVS CSV and derived data: source URLs including `5.0/mappings/`, retrieval date, upstream licence, skipped-key count, derived-mapping caveat | T32, T34 |
| `src/core/asvs.ts` | ASVS CSV parser and types with canonical `v5.0.0-` id (leading `V` stripped from CSV req_id) plus data-file loading | T33 |
| `src/core/asvs.test.ts` | ASVS parser tests: 345 rows, level counts, canonical `v5.0.0-` id format, V1–V17 chapters, derived map and override validity | T33, T34 |
| `src/core/data/asvs-5.0.0-cwe.json` | derived CWE→ASVS crosswalk keyed `CWE-<n>` to sorted arrays of canonical ASVS ids, many-to-many, with provenance and skipped-key count | T34 |
| `src/core/data/asvs-5.0.0-rules.json` | tiny rule-id override map (bandit:B608, gosec:G201, obvious semgrep rules) cited in `src/core/data/README.md` | T34 |
| `src/core/presets.ts` | `owasp-l1` and `owasp-l2` plugin enable lists and preset validation | T39 |
| `src/core/report/asvs.ts` | capability→chapter/requirement matrix and `buildAsvsCoverage(report, enabledPlugins)` per-requirement rows, outcome-gated statuses and per-chapter L1/L2 totals | T36 |
| `src/core/report/asvs.test.ts` | coverage semantics tests (reported, checked-no-finding only on ok/findings, error/timeout/parse-error not checked, not-covered, empty run, level counts, determinism) | T36 |
| `docs/owasp-asvs.md` | ASVS 5.0 L1/L2 meaning, canonical ids, derived mapping caveat, tool-class coverage matrix, manual-only gaps, presets including precedence, never pass/compliant, WSTG breadth note | T40 |
| `docs/threat-model.md` | trust boundaries, existing controls, NIST SSDF practice mapping (PS.3 provenance, PW/RV), residual risks | T45 |

Edited files (23):

| path | change | task |
|---|---|---|
| `package.json` | add scripts `"test:container": "bash scripts/container-smoke.sh"` and `"check:versions": "node scripts/check-versions.mjs"`; add `container/versions.json` to `files` (`package.json:21-32`) | T19 |
| `src/release/pack-check.ts` | add `container/versions.json` to the required entries (`src/release/pack-check.ts:59-80`) and require the ASVS data files and `dist/src/core/asvs.js` in the tarball | T20, T41 |
| `src/release/release-scripts.test.ts` | extend the existing test (`src/release/release-scripts.test.ts:8-18`) for both new scripts, `container/versions.json` in `files`, and the container assets | T21 |
| `docs/tools.md` | ZAP row and network notes (`docs/tools.md:23`, `docs/tools.md:37-38`, `docs/tools.md:40-50`) reference the container's local ZAP and `docs/container.md` | T23 |
| `docs/plugins.md` | ZAP licence/notes paragraph (`docs/plugins.md:126-127`) explains the container ships local ZAP with no Docker daemon | T24 |
| `README.md` | container quick start next to the install section (`README.md:34-37`), ASVS section and `docs/threat-model.md` link | T25, T40, T45 |
| `docs/release.md` | container publish checklist: build, `pnpm run check:versions`, `pnpm run test:container`, operator `docker login ghcr.io` + `docker push`, image rollback; qualify `docs/release.md:57` for the container | T26 |
| `CHANGELOG.md` | 1.0.0 container image, ASVS additions, `container/versions.json`, `check:versions` and `test:container`; qualify `CHANGELOG.md:43-44` for the container | T27, T40 |
| `THIRD-PARTY-NOTICES.md` | container note: the image redistributes the listed tools under their own licences while the npm package bundles none, noting the documented local ZAP patches (`THIRD-PARTY-NOTICES.md:3`, `THIRD-PARTY-NOTICES.md:34`) | T28 |
| `AGENTS.md` | container build, `pnpm run check:versions`, `pnpm run test:container`, `container/versions.json` as the version source of truth, ASVS guide and `docs/threat-model.md` links (`AGENTS.md:7-21`, `AGENTS.md:87-109`) | T29, T40, T45 |
| `TASKS.md` | work-package rows 7.1–7.11 and 8.1–8.6 using the legend (`TASKS.md:5`); rows 1–6 untouched | T30, T47 |
| `src/core/findings.ts` | optional `asvs?: string[]` on `Finding`, normalise from CWE plus raw override, union on dedupe (`src/core/findings.ts:22-43`, `src/core/findings.ts:177-247`) | T35 |
| `src/core/plugin.ts` | optional `asvs?: string[]` raw override on `RawFinding` (`src/core/plugin.ts:115-126`) | T35 |
| `src/core/findings.test.ts` | tests for canonical ASVS tagging, raw override, dedupe union, no pass status | T35 |
| `src/core/report/json.ts` | add optional top-level `asvsCoverage?` to `ScanReport` built in `buildReport` (`src/core/report/json.ts:22-65`) | T37 |
| `src/core/report/pdf.ts` | append the OWASP ASVS 5.0 Level 1/2 coverage page only when coverage is present (`src/core/report/pdf.ts:294-327`) | T37 |
| `src/web/server.ts` | tolerate optional `asvsCoverage` in the web `ScanReport` handling/literals | T37 |
| `src/core/report/report.test.ts` | tests for optional JSON coverage, SARIF string `security-severity`, precision enum, taxonomies/taxa | T37, T38 |
| `src/core/report/pdf.test.ts` | deterministic conditional PDF appendix test, empty-run behaviour and updated page-count expectations (4+N without coverage, +1 with coverage) | T37 |
| `src/core/report/sarif.ts` | `run.taxonomies` (CWE, OWASP Top 10:2025, ASVS 5.0.0), `result.taxa`, string `security-severity`, enum `precision` (`src/core/report/sarif.ts:26-95`) | T38 |
| `src/cli.ts` | preset owasp-l1/owasp-l2 precedence, usage error, help text (`src/cli.ts:105-149`, `src/cli.ts:389-413`) | T39 |
| `src/cli.test.ts` | preset selection, config disable/override precedence, incompatibility error, help tests | T39 |
| `scripts/build.mjs` | copy `src/core/data` to `dist/src/core/data` so the ASVS data ships in `dist` and the tarball (`scripts/build.mjs:47-51`) | T41 |

## Test plan

1. **Versions drift unit test** — `node scripts/check-versions.mjs --self-test` proves the checker
   passes on matching temporary fixtures and exits non-zero on a tampered Dockerfile ARG (including
   a missing or extra `ARG *_VERSION`), docs table, package version and installed-version probe.
2. **Release-scripts test** — `pnpm exec vitest run src/release/release-scripts.test.ts` asserts the
   container assets exist and `package.json` wires `test:container` and `check:versions`. Assertions
   are added inside the existing test so the root suite's existing count from `TASKS.md:76` stays
   green.
3. **Pack contents** — `node src/release/pack-check.ts` (the existing `pnpm run check:pack`) now
   requires `container/versions.json` and the ASVS data in the tarball and still forbids
   `node_modules`, `.openscan`, `evidence/`, `targets/`, uncompiled `src/`/`plugins/` and test files
   (`src/release/pack-check.ts:85-93`).
4. **Container smoke** — `pnpm run test:container` (T17–T18) builds `openscan:test` and asserts:
   --help prints OpenScan; `id -u` is 10001; `/app/targets` is absent; a real scan of
   `/opt/openscan-smoke` with --plugin gitleaks --plugin bandit --plugin njsscan exits 0 and
   produces at least one finding for each of the three plugins; `doctor --json` with
   `docker/smoke-config.json` mounted as `/tmp/cfg/openscan.config.json` and run with -w /tmp/cfg
   lists 15 plugin rows, all `state: "available"` with empty `missingBinaries`
   (`src/core/registry.ts:179-183`, `src/core/doctor.ts:40-53`);
   `/opt/openscan/scripts/check-versions.mjs --installed --package /app/package.json` passes;
   `/zap/wrk` exists and is writable by `openscan`; the baseline script's -h option exits 0;
   `/zap/zap-x.sh -daemon -host 127.0.0.1 -port 8090` listens and is stopped cleanly; and a
   mandatory bounded baseline scan against a loopback HTTP server (`python3 -m http.server` in the
   container) via `openscan scan --target http://127.0.0.1:8099/ --plugin zap-baseline --allow-active
   --format json` exits 0, reports at least one parsed zap-baseline finding and no
   plugin-parse-error.
5. **Existing gates unchanged** — `pnpm test` (223 tests at `TASKS.md:76`), `pnpm typecheck`,
   `pnpm --filter owasp-lab test` (21 tests, `AGENTS.md:13`), `pnpm test:e2e` and
   `pnpm run check:pack` must stay green; the only plugin changes are the gitleaks report path and
   the zap-baseline code plugin listed in Decision 5, with no other adapter manifest, parser,
   plugin runtime contract or `targets/` file edited (additive `src/` edits are listed in
   Decision 8 and the file list).
6. **Plan-state** — TASKS rows use only legend statuses; `python3 ~/.config/opencode/bin/plan-state.py
   --path ./TASKS.md --require-complete` exits 0 only when rows 7.1–7.11 and 8.1–8.6 are `done`.
7. **ASVS and standards tests (offline, committed data)** — `pnpm exec vitest run src/core/asvs.test.ts
   src/core/report/asvs.test.ts src/core/findings.test.ts src/core/report/report.test.ts
   src/core/report/pdf.test.ts src/web/server.test.ts src/cli.test.ts` asserts: CSV parse yields 345
   requirements and L1 70 / L2 183 / L3 92 with canonical ids of the form v5.0.0- plus the CSV
   req_id with the leading V stripped (for example v5.0.0-1.1.1) and V1–V17 chapters; derived CWE
   map is keyed CWE-<n> with sorted id arrays, many-to-many, and its rule overrides reference valid
   requirement ids; optional `asvs` is unioned on dedupe; coverage marks a finding `reported`, marks
   a chapter `checked-no-finding` only when a capability-matrix tool class was enabled and its
   outcome is `ok` or `findings` (error/timeout/parse-error never checked), marks disabled tools
   `not-covered`, keeps the empty run deterministic and never emits pass/compliant; PDF appendix is
   conditional with page counts 4+N without coverage and +1 with coverage; SARIF includes CWE,
   OWASP Top 10:2025 and ASVS 5.0.0 taxonomies, `result.taxa`, string `security-severity` and enum
   `precision`; --preset owasp-l1/--preset owasp-l2 replace `plugins.enable` but honour
   `plugins.disable`/`plugins.override` and reject explicit --plugin with exit 1.
8. **Container standards checks** — `pnpm run test:container` additionally asserts the OCI labels
   (`org.opencontainers.image` title/description/source/version/revision/licenses/base.digest where
   base.digest is the base manifest digest from `container/versions.json`), numeric
   `USER 10001:10001`, `/zap/wrk` ownership and version probes including pnpm; `docs/threat-model.md`
   and `docs/owasp-asvs.md` exist and are linked from README and AGENTS.

## Verification commands

```bash
# Versions source of truth and drift checks
node scripts/check-versions.mjs --self-test
node scripts/check-versions.mjs            # --dockerfile Dockerfile, --docs docs/container.md, --package package.json
pnpm run check:versions

# Image build and per-stage checks
docker build --target versions-check -t openscan-versions:test .
docker build --target base -t openscan-base:test .
docker build --target binaries -t openscan-binaries:test .
docker build --target python-tools -t openscan-python:test .
docker build --target tools -t openscan-tools:test .
docker build --target builder -t openscan-builder:test .
docker build -t openscan:test .
docker run --rm --entrypoint node openscan-tools:test /opt/openscan/scripts/check-versions.mjs --installed
docker run --rm --entrypoint node openscan:test /opt/openscan/scripts/check-versions.mjs --installed --package /app/package.json

# Container behaviour and smoke suite (includes the mandatory loopback ZAP baseline scan)
bash -n scripts/container-smoke.sh
pnpm run test:container
docker run --rm --entrypoint sh openscan:test -c 'python3 -m http.server 8099 --bind 127.0.0.1 >/dev/null 2>&1 & pid=$!; trap "kill $pid 2>/dev/null || true" EXIT; timeout 180 openscan scan --target http://127.0.0.1:8099/ --plugin zap-baseline --allow-active --format json --output /tmp/zap.json && test -s /tmp/zap.json'
docker image inspect openscan:test --format '{% raw %}{{.Config.User}}{% endraw %} {% raw %}{{json .Config.Labels}}{% endraw %}'

# ASVS data, coverage, SARIF and presets
pnpm exec vitest run src/core/asvs.test.ts src/core/report/asvs.test.ts src/core/findings.test.ts src/core/report/report.test.ts src/core/report/pdf.test.ts src/web/server.test.ts src/cli.test.ts
node -e "const fs=require('node:fs');const s=fs.readFileSync('src/core/data/asvs-5.0.0.csv','utf8');if(s.trim().split(/\r?\n/).length-1!==345)process.exit(1);const c=JSON.parse(fs.readFileSync('src/core/data/asvs-5.0.0-cwe.json','utf8'));if(c.derived!==true)process.exit(1)"

# Repository gates
pnpm test
pnpm typecheck
pnpm --filter owasp-lab test
pnpm test:e2e
pnpm run check:pack
node src/cli.ts doctor --json

# Plan state
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

Each command is failing-capable: the self-test mode returns 1 on a mismatched fixture; the
dockerfile, docs, package and installed modes return 1 on any version/source drift; each
`docker build --target` fails if a download, checksum, version probe or version check fails;
`test:container` exits non-zero on any assertion or scan mismatch; the existing suites exit
non-zero on any regression.

## Risks and rollback

- **Third-party redistribution and licences.** The image contains binaries and packages whose
  licences are recorded in `THIRD-PARTY-NOTICES.md:10-25` (including AGPL-3.0 trufflehog and
  GPL-3.0 hadolint). Mitigation: notice file notes the container distribution; npm package still
  bundles none. Rollback: revert the PR; published image tags can be removed (below).
- **Build context includes `targets/`.** The deliberately vulnerable lab is in the context for
  `pnpm install --frozen-lockfile` (workspace layout, `AGENTS.md:23`) but never copied to the
  runtime stage; smoke asserts `/app/targets` is absent. If a future change copies the whole
  builder directory, the smoke assertion fails the build.
- **First-use network downloads.** trivy, osv-scanner and grype databases and pnpm audit still
  download on first use (`docs/tools.md:40-48`); nuclei templates and ZAP are bundled, but each ZAP
  run attempts add-on update/install (addonupdate and addoninstall pscanrulesBeta) unless the
  silent flag is passed, and nuclei/DAST scanning a URL needs network to the target. Documented in
  `docs/container.md`; the fixture scan uses offline file plugins only; the ZAP baseline smoke
  scan targets loopback and each ZAP run still attempts add-on network updates.
- **ZAP startup cost, `/zap/wrk` and Java 17.** ZAP needs `default-jre-headless`, a writable
  `$HOME/.ZAP` and `/zap/wrk` owned by `openscan` (zaproxy v2.17.1 rejects file options such as
  -J <report path> with exit 3 when `/zap/wrk` is missing); the non-AF path that honours the code
  plugin's absolute -J report path is pinned by the vendored `docker/zap-baseline.py` patch
  (use_af = False) and recorded in `docs/container.md`. The daemon probe and mandatory loopback baseline
  scan in smoke are bounded and kill their processes; if ZAP takes longer, the timeout fails
  visibly rather than passing silently.
- **Unverified asset/patch names.** Asset file names, checksum file names and pip patch versions
  are resolved by build-time checks (T8–T14) and recorded in T31; a wrong guess fails the stage
  build, not at runtime.
- **Crash-prone global installs avoided.** Runtime uses copied `dist/`, production `node_modules`
  and pnpm installed in `base` so `pnpm-audit` and `lab` binaries resolve; no PNPM_HOME/bin path
  differences for the non-root user.
- **Derived ASVS mapping is not official.** ASVS 5.0.0 removed CWE columns, so the committed
  crosswalk is derived from the ASVS repo's v5.0.be mapping with provenance in
  `src/core/data/README.md` and `src/core/data/asvs-5.0.0-cwe.json`; 8 v5.0.be keys with no v5.0.0
  target are skipped and counted; docs and reports say `reported`, `checked-no-finding` or
  `not-covered`, never pass or compliant, and never claim certification. Mitigation: provenance
  fields, tiny cited rule overrides, and a test that every mapped id resolves to a parsed
  requirement; rollback is a revert of the data/code commit.
- **ASVS data provenance and licence.** The official CSV is vendored offline with its source URL,
  retrieval date and upstream licence recorded in `src/core/data/README.md`; no network is needed
  at test time.
- **ZAP upstream deviations.** `docker/zap_common.py` binds the local ZAP launch host to
  `127.0.0.1` instead of upstream's `0.0.0.0`, and `docker/zap-baseline.py` disables the
  in-container Automation Framework default (use_af = False) so the code plugin's absolute -J
  report path is honoured on the non-AF path instead of `/zap/wrk//dev/stdout.json`; both
  deviations are documented in `docs/container.md`, noted in `THIRD-PARTY-NOTICES.md`, and the
  smoke ZAP daemon probe plus mandatory loopback baseline scan confirm local startup and parsed
  findings. An upstream tag refresh must reapply both patches.
- **Reproducibility and supply-chain claims.** The image is version/checksum pinned but not
  bit-for-bit reproducible; SBOM, provenance attestation and cosign signing are optional operator
  steps and are not claimed, and no SLSA level is claimed.
- **Publishing credentials.** `docker push` is documented only; no token in repo, image or
  transcript. Operator login uses their own credential store.
- **Rollback.** Code/docs: `git revert` the merge commit and open a PR. Image: delete the bad
  `ghcr.io/simonmak-ascent/openscan:1.0.0`/`:latest` package versions via GitHub Packages or re-tag
  and push the previous digest to restore `:latest`. Temporary smoke files live under a
  `mktemp -d` directory removed by a trap. No production service or npm release is touched by this
  change.

## Tasks

Dependency table (all tasks are atomic, under 15 minutes, and every `verify:` names a command that
exits non-zero on failure):

| task | depends on | TASKS row |
|---|---|---|
| T1 | — | 7.1 |
| T2 | T1 | 7.1 |
| T3 | — | 7.2 |
| T4 | — | 7.2 |
| T5 | — | 7.2 |
| T6 | — | 7.2 |
| T7 | T1, T2, T3 | 7.3 |
| T8 | T7 | 7.3 |
| T9 | T8 | 7.3 |
| T10 | T7 | 7.4 |
| T11 | T10 | 7.4 |
| T12 | T4, T9, T11 | 7.5 |
| T13 | T12 | 7.5 |
| T14 | T13 | 7.5 |
| T15 | T14 | 7.6 |
| T16 | T5, T15 | 7.6 |
| T17 | T6, T16 | 7.7 |
| T18 | T17 | 7.7 |
| T19 | T18 | 7.8 |
| T20 | T19 | 7.8 |
| T21 | T20 | 7.8 |
| T22 | T19 | 7.9 |
| T23 | T22 | 7.9 |
| T24 | T22 | 7.9 |
| T25 | T22 | 7.9 |
| T26 | T22 | 7.9 |
| T27 | T22 | 7.9 |
| T28 | T22 | 7.9 |
| T29 | T22 | 7.9 |
| T30 | T29 | 7.10 |
| T31 | T30 | 7.10 |
| T32 | — | 8.1 |
| T33 | T32 | 8.1 |
| T34 | T33 | 8.1 |
| T35 | T34 | 8.2 |
| T36 | T35 | 8.2 |
| T37 | T36 | 8.2 |
| T38 | T37 | 8.2 |
| T39 | T38 | 8.3 |
| T40 | T39 | 8.4 |
| T41 | T40 | 8.4 |
| T42 | T16 | 8.5 |
| T43 | T4 | 8.5 |
| T44 | T42, T43 | 8.5 |
| T45 | T44 | 8.5 |
| T46 | T43, T44 | 8.5 |
| T47 | T31, T21, T41, T46, T45, T23, T24, T25, T26, T27, T28 | 7.11, 8.6 |

Traceability: T1–T2 → 7.1; T3–T6 → 7.2; T7–T9 → 7.3; T10–T11 → 7.4; T12–T14 → 7.5; T15–T16 →
7.6; T17–T18 → 7.7; T19–T21 → 7.8; T22–T29 → 7.9; T30–T31 → 7.10; T32–T34 → 8.1; T35–T38 → 8.2;
T39 → 8.3; T40–T41 → 8.4; T42–T46 → 8.5; T47 → 7.11 and 8.6. Rows 7.1–7.11 and 8.1–8.6 start as
`ready` (the first row of each package) or `blocked by` the predecessor in `TASKS.md:5` legend
form, and become `done` with the gate output quoted as each row's verify passes.

1. **T1 · Create container/versions.json skeleton with pinned values and unverified markers.** depends on: none. files: `container/versions.json`. est: 10m — acceptance: JSON parses; `schemaVersion` is 1; `image.base` is `node:24-bookworm-slim`; `dependencies` contains entries for `openscan` 1.0.0, `node` 24, `pnpm` 10.30.3, `python3` 3.11, `java` 17, `semgrep` 1.185.0, `bandit` 1.9.x, `njsscan`, `checkov`, `zaproxy`, `pyyaml`, `gitleaks` 8.30.1, `trivy` 0.77.0, `osv-scanner` 2.7.1, `nuclei` 3.11.1, `nuclei-templates`, `trufflehog` 3.100.1, `grype` 0.122.1, `gosec` 2.30.0, `hadolint` 2.16.1, `zap` 2.17.1, each with `id`, `kind`, `version`, `source`, plus `dockerArg`/`versionCommand`/`versionPattern`/`asset`/`sha256`/`templatesRef` where applicable; `aptPackages` lists the apt packages; every unknown exact value carries `"unverified": true`; values agree with `package.json:3` and `package.json:9`. verify: `node -e "const v=require('./container/versions.json');if(v.schemaVersion!==1)process.exit(1);const ids=v.dependencies.map(d=>d.id);for(const id of ['openscan','node','pnpm','python3','java','semgrep','bandit','njsscan','checkov','zaproxy','pyyaml','gitleaks','trivy','osv-scanner','nuclei','nuclei-templates','trufflehog','grype','gosec','hadolint','zap'])if(!ids.includes(id)){console.error('missing '+id);process.exit(1)}"`

2. **T2 · Create scripts/check-versions.mjs with drift and self-test modes.** depends on: T1. files: `scripts/check-versions.mjs`. est: 14m — acceptance: node-builtins-only script supports the dockerfile mode (optional Dockerfile path) with bidirectional ARG strictness (every dependency with `dockerArg` has `ARG <NAME>_VERSION=` and every `ARG *_VERSION=` maps to a dependency, plus `FROM` against `image.base` and `image.digest` when set), the docs mode (optional docs/container.md path; marked versions table between `<!-- versions-table:start -->` and `<!-- versions-table:end -->`), the package mode (optional package.json path; OpenScan version equality), the installed mode with optional package path (runs each dependency's `versionCommand` and `versionPattern`, checks apt package versions via `dpkg-query`, includes pnpm, and auto-skips the OpenScan package check when no package file is given), default mode running the dockerfile, docs and package modes against Dockerfile, docs/container.md and package.json, and the self-test mode covering matching fixtures and tampered variants (missing/extra ARG, docs table, package version, installed probe). verify: `node scripts/check-versions.mjs --self-test`

3. **T3 · Create .dockerignore.** depends on: none. files: `.dockerignore`. est: 5m — acceptance: contains exact lines `.git`, `node_modules`, `dist`, `.openscan`, `evidence`, `coverage`, `.env`, `.env.*`, `.playwright-mcp`, `.difflens`, `*.db` and does not list `targets`; `targets` is prevented from entering the image by the runtime stage copy list and the smoke assertion. verify: `test -f .dockerignore && for p in '.git' 'node_modules' 'dist' '.openscan' 'evidence' 'coverage' '.env' '.env.*' '.playwright-mcp' '.difflens' '*.db'; do grep -qxF -- "$p" .dockerignore || { echo "missing $p"; exit 1; }; done && ! grep -qxF 'targets' .dockerignore`

4. **T4 · Create docker/zap-x.sh, docker/zap-baseline.py and docker/zap_common.py.** depends on: none. files: `docker/zap-x.sh`, `docker/zap-baseline.py`, `docker/zap_common.py`. est: 8m — acceptance: `docker/zap-x.sh` is an executable POSIX sh script that execs `/zap/zap.sh -dir "${ZAP_DATA_DIR:-${HOME}/.ZAP}" "$@"` with no Docker socket use; `docker/zap-baseline.py` is the zaproxy tag v2.17.1 file with the in-container Automation Framework default disabled (use_af = False) so the non-Automation-Framework path honours an absolute -J report path from the zap-baseline code plugin; `docker/zap_common.py` is upstream verbatim until T43; both compile with `python3 -m py_compile`. verify: `test -x docker/zap-x.sh && sh -n docker/zap-x.sh && grep -q 'ZAP_DATA_DIR' docker/zap-x.sh && grep -q 'use_af = False' docker/zap-baseline.py && python3 -m py_compile docker/zap-baseline.py docker/zap_common.py`

5. **T5 · Create docker/smoke-target fixtures including target.json.** depends on: none. files: `docker/smoke-target/app.py`, `docker/smoke-target/app.js`, `docker/smoke-target/target.json`. est: 5m — acceptance: `docker/smoke-target/app.py` assigns a clearly fake high-entropy password/api_key value that gitleaks' generic-api-key rule matches (for example a literal `password = "SmokeOnly_Fake-Key-9f3a7c2e1b8d4f6a"`) and calls an unsafe function so bandit reports; `docker/smoke-target/app.js` calls `eval` so njsscan reports; neither contains a real secret; `docker/smoke-target/target.json` is `{"id":"openscan-smoke","kind":"path","path":"."}` so `loadTarget` accepts the target directory; the documented scan command targets `/opt/openscan-smoke`. verify: `test -s docker/smoke-target/app.py && test -s docker/smoke-target/app.js && test -s docker/smoke-target/target.json && grep -q 'password' docker/smoke-target/app.py && grep -q '9f3a7c2e1b8d4f6a' docker/smoke-target/app.py && grep -q 'eval' docker/smoke-target/app.js && node -e "const t=require('./docker/smoke-target/target.json');if(t.id!=='openscan-smoke'||t.kind!=='path'||t.path!=='.')process.exit(1)"`

6. **T6 · Create docker/smoke-config.json enabling all 15 plugins.** depends on: none. files: `docker/smoke-config.json`. est: 5m — acceptance: valid config with `pluginDirs` `["./plugins"]`, empty `disable`/`override`, `safety.allowActive` false, `safety.allowRemote` false, and `plugins.enable` listing all 15 plugin ids: semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, nuclei, bandit, gosec, njsscan, trufflehog, grype, checkov, hadolint, zap-baseline, lab; matches the schema accepted by `openscan config validate` when mounted as `openscan.config.json`. verify: `node -e "const c=require('./docker/smoke-config.json');const want=['semgrep','gitleaks','trivy','osv-scanner','pnpm-audit','nuclei','bandit','gosec','njsscan','trufflehog','grype','checkov','hadolint','zap-baseline','lab'];if(c.plugins.enable.length!==15)process.exit(1);for(const id of want)if(!c.plugins.enable.includes(id))process.exit(1)"`

7. **T7 · Dockerfile: versions-check, ARG block, base stage with pinned pnpm and home.** depends on: T1, T2, T3. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: the Dockerfile declares the complete `ARG *_VERSION` block (including unverified placeholders) before the stages so `scripts/check-versions.mjs --dockerfile Dockerfile` passes at this point; the `versions-check` stage copies `Dockerfile`, `container/versions.json` and `scripts/check-versions.mjs` and runs the strict dockerfile mode check; the `base` stage uses `FROM node:24-bookworm-slim@sha256:<digest>` resolved with `docker image inspect`, installs the pinned apt list with --no-install-recommends and cleans apt lists, creates `openscan` with `useradd -m` uid 10001 gid 10001 so `/home/openscan` is owned 10001:10001, installs pinned pnpm 10.30.3 from `container/versions.json` (ARG checked by the dockerfile mode, pnpm --version verified), and copies `container/versions.json` and `scripts/check-versions.mjs` to `/opt/openscan/container/` and `/opt/openscan/scripts/`; `image.digest` and apt package versions are recorded in `container/versions.json` via `dpkg-query`. verify: `docker build --target versions-check -t openscan-versions:test . && docker build --target base -t openscan-base:test . && docker run --rm --entrypoint sh openscan-base:test -c 'id openscan | grep -q "uid=10001" && test "$(stat -c %u:%g /home/openscan)" = "10001:10001" && pnpm --version | grep -q 10.30.3' && node scripts/check-versions.mjs --dockerfile Dockerfile`

8. **T8 · Dockerfile: binaries stage part A (gitleaks, trivy, osv-scanner, hadolint).** depends on: T7. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: `binaries` stage uses the declared `ARG` values matching `container/versions.json`, downloads `gitleaks_8.30.1_linux_x64.tar.gz`, `trivy_0.77.0_Linux-64bit.tar.gz`, `osv-scanner_linux_amd64` and `hadolint-Linux-x86_64` (expected names, corrected in `container/versions.json` and ARG values if a release differs), verifies each against the release checksum file or records the verified SHA-256, installs to `/usr/local/bin`, and runs version probes asserting 8.30.1, 0.77.0, 2.7.1 and 2.16.1. verify: `docker build --target binaries -t openscan-binaries:test . && docker run --rm --entrypoint sh openscan-binaries:test -c 'gitleaks version | grep -q 8.30.1 && trivy --version | grep -q 0.77.0 && osv-scanner --version | grep -q 2.7.1 && hadolint --version | grep -q 2.16.1'`

9. **T9 · Dockerfile: binaries stage part B (nuclei, trufflehog, grype, gosec).** depends on: T8. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: `binaries` stage downloads `nuclei_3.11.1_linux_amd64.zip`, `trufflehog_3.100.1_linux_amd64.tar.gz`, `grype_0.122.1_linux_amd64.tar.gz` and `gosec_2.30.0_linux_amd64.tar.gz` (expected names; corrected in `container/versions.json` and ARG values if different), verifies checksums, installs to `/usr/local/bin`, and asserts version output contains 3.11.1, 3.100.1, 0.122.1 and 2.30.0. verify: `docker build --target binaries -t openscan-binaries:test . && docker run --rm --entrypoint sh openscan-binaries:test -c 'nuclei -version | grep -q 3.11.1 && trufflehog --version | grep -q 3.100.1 && grype --version | grep -q 0.122.1 && gosec --version | grep -q 2.30.0'`

10. **T10 · Dockerfile: python-tools stage part A (venv, semgrep, bandit, njsscan).** depends on: T7. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: `python-tools` stage creates `/opt/openscan-venv`, upgrades pip inside it, pins exact versions in `container/versions.json` and installs `semgrep==1.185.0`, bandit 1.9.x (exact patch resolved with `pip index versions bandit` and recorded) and njsscan (exact version resolved and recorded); sets `ENV PATH="/opt/openscan-venv/bin:${PATH}"`; `semgrep`, `bandit` and `njsscan` resolve in the image and print versions matching the file. verify: `docker build --target python-tools -t openscan-python:test . && docker run --rm --entrypoint sh openscan-python:test -c 'semgrep --version | grep -q 1.185.0 && bandit --version 2>&1 | grep -qE "[0-9]+\.[0-9]+" && njsscan --version | grep -qE "[0-9]+\.[0-9]+"'`

11. **T11 · Dockerfile: python-tools stage part B (checkov, zaproxy, pyyaml).** depends on: T10. files: `Dockerfile`, `container/versions.json`. est: 10m — acceptance: exact checkov, zaproxy and pyyaml versions resolved and pinned in `container/versions.json` and installed into `/opt/openscan-venv`; `checkov --version` works and `python3 -c "import zapv2, yaml"` succeeds; the `container/versions.json` entries have probes matching these commands. verify: `docker build --target python-tools -t openscan-python:test . && docker run --rm --entrypoint sh openscan-python:test -c 'checkov --version | grep -qE "[0-9]+\.[0-9]+" && python3 -c "import zapv2, yaml"'`

12. **T12 · Dockerfile: tools stage installs ZAP 2.17.1, `/zap/wrk` and vendored baseline scripts.** depends on: T4, T9, T11. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: `tools` stage starts `FROM python-tools`, copies the eight binaries from the `binaries` stage into `/usr/local/bin`, downloads `ZAP_2.17.1_Linux.tar.gz` from zaproxy tag v2.17.1, verifies checksum, extracts to `/zap`, flattens the top directory (`tar -xzf ... -C /zap && mv /zap/ZAP*/* /zap/ && rm -rf /zap/ZAP*`), creates `/zap/wrk` owned by `openscan` (uid 10001), copies the patched `docker/zap-baseline.py` (use_af = False) and `docker/zap_common.py` into `/usr/local/bin/` with mode 0755, copies `docker/zap-x.sh` to `/zap/zap-x.sh` with mode 0755, and verifies the ZAP version probe in `container/versions.json` (expected `/zap/zap.sh -version` prints 2.17.1; record the working probe if different) and that the baseline script's -h option exits 0. verify: `docker build --target tools -t openscan-tools:test . && docker run --rm --entrypoint sh openscan-tools:test -c 'test -x /zap/zap-x.sh && test "$(stat -c %u /zap/wrk)" = "10001" && /zap/zap.sh -version | grep -q 2.17.1 && zap-baseline.py -h >/dev/null'`

13. **T13 · Dockerfile: tools stage installs pinned nuclei templates.** depends on: T12. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: the `nuclei-templates` entry records a pinned tag as `templatesRef` and source URL; the build downloads that tag archive (or runs nuclei template update pinned to that ref if supported) into the runtime user's default templates directory, owns it by `openscan`, and fails unless `HOME=/home/openscan nuclei -tv` prints a non-empty version and `HOME=/home/openscan nuclei -tl` lists at least one template. verify: `docker build --target tools -t openscan-tools:test . && docker run --rm --entrypoint sh openscan-tools:test -c 'HOME=/home/openscan nuclei -tv | grep -q . && HOME=/home/openscan nuclei -tl | head -n 1 | grep -q .'`

14. **T14 · Dockerfile: tools stage enforces installed versions against container/versions.json.** depends on: T13. files: `Dockerfile`, `container/versions.json`. est: 10m — acceptance: `tools` stage runs `node /opt/openscan/scripts/check-versions.mjs --installed` after all tools, templates and apt packages are present, covering the eight binaries, four pip scanners, python3, Java, pnpm and apt packages; that stage has no package.json, so the OpenScan package check is auto-skipped (no package path passed); the build fails if any installed version differs from `container/versions.json`. verify: `docker build --target tools -t openscan-tools:test . && docker run --rm --entrypoint node openscan-tools:test /opt/openscan/scripts/check-versions.mjs --installed`

15. **T15 · Dockerfile: builder stage builds OpenScan dist and production node_modules.** depends on: T14. files: `Dockerfile`. est: 14m — acceptance: `builder` stage starts `FROM node:24-bookworm-slim@sha256:<digest>` matching `container/versions.json`, installs pnpm 10.30.3, copies the build context, runs `pnpm install --frozen-lockfile`, `pnpm run build` (`scripts/build.mjs:30`, `scripts/build.mjs:54`) and a production-only install (`pnpm install --prod --frozen-lockfile --ignore-scripts`), copies `container/versions.json` to `/opt/openscan/container/versions.json` and `scripts/check-versions.mjs` to `/opt/openscan/scripts/check-versions.mjs`, and asserts `node /opt/openscan/scripts/check-versions.mjs --package /src/package.json` plus `node dist/src/cli.js --help` prints OpenScan. verify: `docker build --target builder -t openscan-builder:test . && docker run --rm --entrypoint sh openscan-builder:test -c 'node /opt/openscan/scripts/check-versions.mjs --package /src/package.json && node dist/src/cli.js --help | grep -q OpenScan'`

16. **T16 · Dockerfile: runtime stage with non-root user, writable work/home dirs, entrypoint, labels and contents.** depends on: T5, T15. files: `Dockerfile`. est: 14m — acceptance: `runtime` stage starts `FROM tools`, sets the OCI labels (`org.opencontainers.image.source=https://github.com/simonmak-ascent/openscan` from `package.json:13`, title, version 1.0.0, licenses MIT, description), copies `/src/dist`, `/src/node_modules` and `/src/package.json` to `/app/`, copies `openscan.config.json` to `/work/`, copies `README.md`, `LICENSE`, `CHANGELOG.md`, `THIRD-PARTY-NOTICES.md`, `docs/` to `/app/`, copies `docker/smoke-target` to `/opt/openscan-smoke` readable by `openscan`, symlinks `/usr/local/bin/openscan` → `/app/dist/src/cli.js`, keeps `/opt/openscan/container/versions.json` and `/opt/openscan/scripts/check-versions.mjs` from `base`, runs `mkdir -p /work /home/openscan/.cache` and `chown 10001:10001 /work /home/openscan /home/openscan/.cache` before `USER`, sets `HOME=/home/openscan`, `WORKDIR /work`, `USER 10001:10001` (T42 tightens labels/numeric user/chown), `ENTRYPOINT ["openscan"]`, `CMD ["--help"]`; `/app/targets` does not exist and `openscan --help` prints OpenScan as the non-root user. verify: `docker build -t openscan:test . && docker run --rm openscan:test --help | grep -q OpenScan && test "$(docker run --rm --entrypoint id openscan:test -u openscan)" = "10001" && docker run --rm --entrypoint sh openscan:test -c 'test ! -e /app/targets && test "$(stat -c %u:%g /work)" = "10001:10001" && test "$(stat -c %u:%g /home/openscan/.cache)" = "10001:10001" && test -f /opt/openscan/container/versions.json && test -w /home/openscan'`

17. **T17 · Create scripts/container-smoke.sh core assertions.** depends on: T6, T16. files: `scripts/container-smoke.sh`. est: 14m — acceptance: bash script with `set -euo pipefail` and a `mktemp -d` cleanup trap builds `openscan:test` (or uses an `OPENSCAN_IMAGE` override), asserts `openscan --help` contains OpenScan, `id -u` equals 10001, `/app/targets` is absent, runs `docker run --rm --entrypoint node openscan:test /opt/openscan/scripts/check-versions.mjs --installed --package /app/package.json`, and runs `doctor --json` with `docker/smoke-config.json` mounted read-only as `/tmp/cfg/openscan.config.json` and `-w /tmp/cfg` so the CLI reads that config from cwd, asserting 15 rows, every row `state` is `available` and `missingBinaries` is empty; exits non-zero on any failure. verify: `bash -n scripts/container-smoke.sh && bash scripts/container-smoke.sh`

18. **T18 · Extend scripts/container-smoke.sh with fixture scan, `/zap/wrk` and mandatory ZAP baseline scan.** depends on: T17. files: `scripts/container-smoke.sh`. est: 14m — acceptance: script runs `openscan scan --target /opt/openscan-smoke --plugin gitleaks --plugin bandit --plugin njsscan --format json --output /tmp/smoke.json`, asserting exit 0 and at least one finding from each of gitleaks, bandit and njsscan; asserts `/zap/wrk` exists and is writable by `openscan`; asserts the baseline script's -h option exits 0; starts `/zap/zap-x.sh -daemon -host 127.0.0.1 -port 8090` as `openscan`, polls the port with bash `/dev/tcp` (bounded timeout), kills the process and fails with log output if the port never opens; and makes a mandatory bounded real baseline scan: starts a tiny local HTTP server in the container (`python3 -m http.server 8099 --bind 127.0.0.1`), runs `openscan scan --target http://127.0.0.1:8099/ --plugin zap-baseline --allow-active --format json --output /tmp/zap.json` (loopback needs no allow-remote; allow-active is required by the DAST guard), asserts exit 0, at least one parsed finding from zap-baseline and no plugin-parse-error, and cleans up the server with a timeout-bounded trap. verify: `bash -n scripts/container-smoke.sh && grep -q 'allow-active' scripts/container-smoke.sh && bash scripts/container-smoke.sh`

19. **T19 · Wire package.json scripts and package files.** depends on: T18. files: `package.json`. est: 5m — acceptance: `scripts` gains `"test:container": "bash scripts/container-smoke.sh"` and `"check:versions": "node scripts/check-versions.mjs"`; `files` includes `"container/versions.json"`; existing scripts (`package.json:36-45`) and dependencies unchanged. verify: `node -e "const p=require('./package.json');if(p.scripts['test:container']!=='bash scripts/container-smoke.sh'||p.scripts['check:versions']!=='node scripts/check-versions.mjs'||!p.files.includes('container/versions.json'))process.exit(1)"`

20. **T20 · Assert container/versions.json in src/release/pack-check.ts.** depends on: T19. files: `src/release/pack-check.ts`. est: 5m — acceptance: the `required` list (`src/release/pack-check.ts:59-80`) includes `container/versions.json`; `pnpm run check:pack` passes with the entry present and still rejects forbidden content (`src/release/pack-check.ts:85-93`). verify: `grep -q 'container/versions.json' src/release/pack-check.ts && pnpm run check:pack`

21. **T21 · Extend src/release/release-scripts.test.ts for container assets.** depends on: T20. files: `src/release/release-scripts.test.ts`. est: 5m — acceptance: the existing test (`src/release/release-scripts.test.ts:8-18`) asserts `test:container` and `check:versions` in `package.json` scripts, `container/versions.json` in `files`, and existence of `docker/zap-x.sh`, `docker/zap-baseline.py`, `docker/zap_common.py`, `docker/smoke-target/app.py`, `docker/smoke-target/app.js`, `docker/smoke-target/target.json`, `docker/smoke-config.json`, `scripts/container-smoke.sh`, `scripts/check-versions.mjs` and `container/versions.json`; test passes. verify: `pnpm exec vitest run src/release/release-scripts.test.ts`

22. **T22 · Write docs/container.md with the marked versions table.** depends on: T19. files: `docs/container.md`. est: 14m — acceptance: documents building the image, running `docker run --rm openscan:test doctor --json`, scanning a local target mounted under `/work`, image contents and stage layout, non-root uid 10001, network/first-use downloads (`docs/tools.md:40-48`), ZAP local mode (code plugin writing an evidence report file, `/zap/zap-x.sh`, `/zap/wrk`, add-on update attempts, local patch deviations including use_af = False for the absolute -J report path), nuclei templates and URL targets, GHCR tags `ghcr.io/simonmak-ascent/openscan:1.0.0` and `:latest` with operator-owned credentials, and the marked versions table matching `container/versions.json`; `node scripts/check-versions.mjs` passes. verify: `test -s docs/container.md && node scripts/check-versions.mjs`

23. **T23 · Update docs/tools.md for the container's bundled tools and local ZAP.** depends on: T22. files: `docs/tools.md`. est: 5m — acceptance: ZAP row/notes (`docs/tools.md:23`, `docs/tools.md:37-38`) state that the container image installs ZAP locally without a Docker daemon, and the catalogue links to `docs/container.md`; table structure and adapter list unchanged. verify: `grep -q 'docs/container.md' docs/tools.md && grep -q 'zap-baseline' docs/tools.md`

24. **T24 · Update docs/plugins.md ZAP note for container mode.** depends on: T22. files: `docs/plugins.md`. est: 5m — acceptance: the ZAP licence note (`docs/plugins.md:126-127`) explains that the container ships ZAP locally and does not need a Docker daemon, while host installs still need one, and links `docs/container.md`. verify: `grep -q 'docs/container.md' docs/plugins.md && grep -q 'ZAP baseline' docs/plugins.md`

25. **T25 · Add README container quick start.** depends on: T22. files: `README.md`. est: 5m — acceptance: README has a Container section after the install section (`README.md:34-37`) with `docker pull ghcr.io/simonmak-ascent/openscan:1.0.0`, `docker run --rm ghcr.io/simonmak-ascent/openscan:1.0.0 doctor --json`, a mounted-target scan example, a link to `docs/container.md`, and the note that the image bundles all 14 tool adapters. verify: `grep -q 'ghcr.io/simonmak-ascent/openscan:1.0.0' README.md && grep -q 'docs/container.md' README.md`

26. **T26 · Add container publish checklist to docs/release.md.** depends on: T22. files: `docs/release.md`. est: 10m — acceptance: the release checklist adds steps for `pnpm run check:versions`, `pnpm run test:container`, `docker build -t ghcr.io/simonmak-ascent/openscan:1.0.0 -t ghcr.io/simonmak-ascent/openscan:latest .`, operator-authenticated `docker login ghcr.io` and `docker push` of both tags (no token in repo or transcript), and an image rollback step; the What is not shipped text (`docs/release.md:57`) distinguishes the npm package with no binaries from the container image with bundled dependencies documented in `container/versions.json`. verify: `grep -q 'ghcr.io/simonmak-ascent/openscan:1.0.0' docs/release.md && grep -q 'container/versions.json' docs/release.md && grep -q 'docker push' docs/release.md`

27. **T27 · Add container entry to CHANGELOG.md.** depends on: T22. files: `CHANGELOG.md`. est: 5m — acceptance: the 1.0.0 entry (`CHANGELOG.md:7`) gains bullets for the self-contained container image with all dependencies, `container/versions.json` as the version source of truth, `scripts/check-versions.mjs` and `scripts/container-smoke.sh`; the notes (`CHANGELOG.md:43-44`) distinguish npm from container redistribution. verify: `grep -qi 'container image' CHANGELOG.md && grep -q 'container/versions.json' CHANGELOG.md`

28. **T28 · Update THIRD-PARTY-NOTICES.md for container redistribution.** depends on: T22. files: `THIRD-PARTY-NOTICES.md`. est: 5m — acceptance: the opening paragraph (`THIRD-PARTY-NOTICES.md:3`) and nuclei note (`THIRD-PARTY-NOTICES.md:34`) state that the npm package redistributes nothing while the container image includes the listed tools under their own licences, documents versions in `container/versions.json` and `docs/container.md`, and notes the documented local ZAP patches (loopback launch host and the vendored baseline non-AF default). verify: `grep -q 'docs/container.md' THIRD-PARTY-NOTICES.md && grep -q 'container' THIRD-PARTY-NOTICES.md && grep -q 'use_af' THIRD-PARTY-NOTICES.md`

29. **T29 · Update AGENTS.md container, versions and smoke notes.** depends on: T22. files: `AGENTS.md`. est: 5m — acceptance: the Commands section (`AGENTS.md:7-21`) adds `pnpm run check:versions` and `pnpm run test:container`; architecture and release notes (`AGENTS.md:87-109`) state that `container/versions.json` is the single source of dependency versions, the Dockerfile enforces it, the image bundles all 14 tool adapters plus lab, and `docs/container.md` is the container guide; no existing facts contradicted. verify: `grep -q 'scripts/container-smoke.sh' AGENTS.md && grep -q 'container/versions.json' AGENTS.md && grep -q 'check:versions' AGENTS.md`

30. **T30 · Add TASKS.md work package rows 7.1–7.11 and 8.1–8.6.** depends on: T29. files: `TASKS.md`. est: 10m — acceptance: new work-package headings for 2026-12-15 OpenScan 1.0.0 container and OWASP ASVS 5.0 and container standards with tables for rows 7.1–7.11 (7.1 versions source of truth T1–T2; 7.2 container scaffolding T3–T6; 7.3 base and binaries T7–T9; 7.4 Python tools T10–T11; 7.5 ZAP, nuclei and enforcement T12–T14; 7.6 builder and runtime T15–T16; 7.7 smoke script T17–T18; 7.8 package wiring, pack-check and test T19–T21; 7.9 docs T22–T29; 7.10 resolved versions evidence T30–T31) and 8.1–8.6 (8.1 ASVS data and parser T32–T34; 8.2 tagging, coverage, JSON/PDF and SARIF T35–T38; 8.3 CLI presets T39; 8.4 ASVS docs and packaging T40–T41; 8.5 container standards, ZAP patch, threat model and smoke T42–T46; 8.6 final gate T47) using only legend statuses from `TASKS.md:5`; rows 1–6 byte-identical; `plan-state.py --path ./TASKS.md` exits 0. verify: `grep -q 'Work package 2026-12-15' TASKS.md && grep -q '| 7.11 |' TASKS.md && grep -q '| 8.6 |' TASKS.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md >/dev/null && git diff --unified=0 -- TASKS.md | grep -q '^+' && ! git diff --unified=0 -- TASKS.md | grep -q '^-.*| 6\.6 |'`

31. **T31 · Record resolved versions, checksums and docs table after first full build.** depends on: T30. files: `container/versions.json`, `Dockerfile`, `docs/container.md`. est: 14m — acceptance: every unverified value is replaced with the build-verified exact version, asset name, SHA-256 and apt version; any version probe corrected during T7–T14 is reflected; the `docs/container.md` table matches `container/versions.json`; no unverified marker remains for a resolved value; `node scripts/check-versions.mjs` and the container smoke suite pass on the rebuilt image. verify: `node scripts/check-versions.mjs && docker build -t openscan:test . && bash scripts/container-smoke.sh`

32. **T32 · Vendor the ASVS 5.0.0 CSV and provenance note.** depends on: none. files: `src/core/data/asvs-5.0.0.csv`, `src/core/data/README.md`. est: 10m — acceptance: the CSV is downloaded once from the official ASVS repository URL into `src/core/data/asvs-5.0.0.csv` with columns chapter_id, chapter_name, section_id, section_name, req_id, req_description, L; `src/core/data/README.md` records the source URL, retrieval date, upstream licence as published, mapping URLs under 5.0/mappings/ and the derived-mapping caveat; the file has 345 requirement rows with L counts 70/183/92, CSV req_ids starting with V (for example V1.1.1) and canonical ids formed as v5.0.0- plus req_id with the leading V stripped (for example v5.0.0-1.1.1). verify: `node -e "const fs=require('node:fs');const s=fs.readFileSync('src/core/data/asvs-5.0.0.csv','utf8');if(!s.includes('chapter_id,chapter_name,section_id,section_name,req_id,req_description,L'))process.exit(1);if(s.trim().split(/\r?\n/).length-1!==345)process.exit(1);if(!s.includes('V1.1.1'))process.exit(1);if(!fs.readFileSync('src/core/data/README.md','utf8').includes('5.0/mappings'))process.exit(1)"`

33. **T33 · Create src/core/asvs.ts parser and types with tests.** depends on: T32. files: `src/core/asvs.ts`, `src/core/asvs.test.ts`. est: 14m — acceptance: parser handles quoted CSV fields, strips the leading V from CSV req_id to emit canonical id v5.0.0-<rest> (v5.0.0-1.1.1), and types requirement id, chapter, section, description and level 1|2|3; loads the committed CSV relative to its module for source and compiled dist; tests assert 345 requirements, L1 70, L2 183, L3 92, canonical id format, chapters V1–V17 and deterministic output without network. verify: `pnpm exec vitest run src/core/asvs.test.ts && pnpm typecheck`

34. **T34 · Commit derived CWE→ASVS crosswalk and rule overrides.** depends on: T33. files: `src/core/data/asvs-5.0.0-cwe.json`, `src/core/data/asvs-5.0.0-rules.json`, `src/core/asvs.test.ts`, `src/core/data/README.md`. est: 14m — acceptance: `src/core/data/asvs-5.0.0-cwe.json` has top-level `derived: true`, `sources`, `date`, `skipped: 8` (the 8 v5.0.be keys with no v5.0.0 target, documented in README and guide) and a non-empty `cwe` object keyed `CWE-<n>` with sorted non-empty arrays of canonical v5.0.0 ASVS ids (many-to-many), derived from the ASVS repo mapping URLs under 5.0/mappings/ (`https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/v5.0.be_cwe_mapping.json` and `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/mapping_v5.0.be_to_v5.0.0.yml`); `src/core/data/asvs-5.0.0-rules.json` holds a tiny override map such as bandit:B608, gosec:G201 and obvious semgrep rules, each cited in `src/core/data/README.md`; tests assert derived true, provenance URLs/dates, skipped 8, non-empty CWE keys matching ^CWE-\d+$, sorted non-empty arrays and every mapped id parses from the CSV; docs record it is derived, not official. verify: `node -e "const fs=require('node:fs');const m=JSON.parse(fs.readFileSync('src/core/data/asvs-5.0.0-cwe.json','utf8'));if(m.derived!==true||!m.sources||!m.date||m.skipped!==8)process.exit(1);const c=m.cwe;if(!c||typeof c!=='object')process.exit(1);const ks=Object.keys(c);if(ks.length===0||!ks.every(k=>/^CWE-\d+$/.test(k)))process.exit(1);if(!Object.values(c).every(a=>Array.isArray(a)&&a.length>0&&a.every((x,i)=>i===0||a[i-1]<=x)))process.exit(1);JSON.parse(fs.readFileSync('src/core/data/asvs-5.0.0-rules.json','utf8'))" && pnpm exec vitest run src/core/asvs.test.ts`

35. **T35 · Add optional asvs tagging to findings and dedupe union.** depends on: T34. files: `src/core/findings.ts`, `src/core/plugin.ts`, `src/core/findings.test.ts`. est: 14m — acceptance: `Finding` gains optional `asvs?: string[]` (`src/core/findings.ts:22-43`) and `RawFinding` gains optional `asvs?: string[]` (`src/core/plugin.ts:115-126`); `normaliseFinding` tags canonical ASVS ids from CWE via the derived crosswalk and unions a raw override (`src/core/findings.ts:177-208`); `dedupeFindings` unions `asvs` like `cwe` (`src/core/findings.ts:222-247`); tests cover mapped CWE, raw override, union and absence; tagging only records requirement ids, never a pass status. verify: `pnpm exec vitest run src/core/findings.test.ts && pnpm typecheck`

36. **T36 · Create src/core/report/asvs.ts coverage builder with capability matrix and tests.** depends on: T35. files: `src/core/report/asvs.ts`, `src/core/report/asvs.test.ts`. est: 14m — acceptance: defines the capability→chapter/requirement matrix and `buildAsvsCoverage(report, enabledPlugins)` returning per-requirement rows (id, chapter, level, status `reported`|`checked-no-finding`|`not-covered`, findings count) and per-chapter L1/L2 totals; `checked-no-finding` only when a capable tool class was enabled and ran with outcome `ok` or `findings` — `error`, `timeout` and `parse-error` must not count as checked; `not-covered` otherwise (including disabled/unavailable tools); a finding mapped to a requirement counts `reported`; manual/process requirements never appear as pass; tests cover deterministic output, empty run, mapped finding reported, disabled tool not-covered, error outcome not checked, timeout/parse-error not checked and L1/L2 counts. verify: `pnpm exec vitest run src/core/report/asvs.test.ts && pnpm typecheck`

37. **T37 · Wire optional ASVS coverage into JSON and conditional PDF appendix with tests.** depends on: T36. files: `src/core/report/json.ts`, `src/core/report/pdf.ts`, `src/core/report/report.test.ts`, `src/core/report/pdf.test.ts`, `src/web/server.ts`. est: 14m — acceptance: `ScanReport` gains optional top-level `asvsCoverage?` built by `buildReport` (`src/core/report/json.ts:22-65`) using plugins that ran; the PDF appends the OWASP ASVS 5.0 Level 1/2 coverage page only when coverage is present (`src/core/report/pdf.ts:294-327`), keeping existing 4+N page counts without coverage and +1 page with coverage; `src/web/server.ts` tolerates the optional field; tests assert JSON has coverage, empty-run behaviour, a reported finding, a not-covered chapter, updated page-count expectations, web tests pass and no pass/compliant wording. verify: `pnpm exec vitest run src/core/report/report.test.ts src/core/report/pdf.test.ts src/web/server.test.ts && pnpm typecheck`

38. **T38 · Add SARIF taxonomies, taxa and rule scoring.** depends on: T37. files: `src/core/report/sarif.ts`, `src/core/report/report.test.ts`. est: 14m — acceptance: `buildSarif` adds `run.taxonomies` for CWE, OWASP Top 10:2025 and ASVS 5.0.0, `result.taxa` for findings carrying asvs/owasp/cwe, rule `properties["security-severity"]` as a string band (for example "8.0") and `precision` with enum `very-high|high|medium|low` derived from confidence when present, keeping existing properties (`src/core/report/sarif.ts:26-95`); tests assert three taxonomies, mapped finding references the ASVS taxon, string type and allowed precision values. verify: `pnpm exec vitest run src/core/report/report.test.ts && pnpm typecheck`

39. **T39 · Add CLI --preset owasp-l1 and --preset owasp-l2.** depends on: T38. files: `src/core/presets.ts`, `src/cli.ts`, `src/cli.test.ts`. est: 14m — acceptance: --preset owasp-l1 selects semgrep, gitleaks, trivy, osv-scanner, pnpm-audit, bandit, njsscan; --preset owasp-l2 selects L1 plus gosec, trufflehog, grype, checkov, hadolint; DAST nuclei and zap-baseline remain opt-in and still require --allow-active; the preset replaces configured `plugins.enable` while still honouring `plugins.disable` and `plugins.override` (`src/cli.ts:105-149`); combining a preset with explicit --plugin is a usage error exiting 1; default/full behaviour documented and unchanged; help updated (`src/cli.ts:389-413`); CLI tests cover both presets, a disabled preset plugin staying disabled, override precedence, incompatibility error and help. verify: `pnpm exec vitest run src/cli.test.ts && pnpm typecheck`

40. **T40 · Write docs/owasp-asvs.md and ASVS documentation updates.** depends on: T39. files: `docs/owasp-asvs.md`, `README.md`, `docs/tools.md`, `CHANGELOG.md`, `AGENTS.md`. est: 14m — acceptance: `docs/owasp-asvs.md` explains ASVS 5.0 L1 and L2 meaning (L1 70, L2 183 cumulative), canonical ids, the derived CWE crosswalk with each rule override in `src/core/data/asvs-5.0.0-rules.json` cited and the not-official caveat, the capability→chapter coverage matrix with manual/process-only gaps, preset usage and config precedence, the never pass/compliant rule and a WSTG note that scanners give breadth only; README gets an ASVS section, `docs/tools.md` gets a note, CHANGELOG records the ASVS additions and AGENTS names `docs/owasp-asvs.md`. verify: `test -s docs/owasp-asvs.md && grep -q 'owasp-l1' README.md && grep -q 'owasp-l2' docs/owasp-asvs.md && grep -q 'docs/owasp-asvs.md' docs/tools.md && grep -qi 'ASVS' CHANGELOG.md && grep -q 'owasp-asvs.md' AGENTS.md`

41. **T41 · Ship ASVS data in dist and the npm tarball with assertions.** depends on: T40. files: `scripts/build.mjs`, `src/release/pack-check.ts`, `src/release/release-scripts.test.ts`. est: 10m — acceptance: `scripts/build.mjs` copies `src/core/data` to dist/src/core/data alongside the existing copies (`scripts/build.mjs:48-51`); `src/release/pack-check.ts` requires the compiled asvs.js and dist/src/core/data/asvs-5.0.0.csv, asvs-5.0.0-cwe.json and asvs-5.0.0-rules.json in the tarball (`src/release/pack-check.ts:59-80`); release-scripts tests pass and `pnpm run check:pack` passes. verify: `node src/release/pack-check.ts && pnpm exec vitest run src/release/release-scripts.test.ts`

42. **T42 · Apply OCI labels, numeric user, chown and cache envs in Dockerfile.** depends on: T16. files: `Dockerfile`, `container/versions.json`. est: 14m — acceptance: the runtime stage sets the full reserved OCI labels (title, description, source from `package.json:13`, version from `package.json:3`, revision from a build ARG/commit, licenses MIT, and base.digest equal to the base image manifest digest in `container/versions.json`), uses numeric `USER 10001:10001`, uses `COPY --chown=openscan:openscan` for copied files, uses no `ADD` of URLs, and sets `TRIVY_CACHE_DIR=/home/openscan/.cache/trivy`, `GRYPE_DB_CACHE_DIR=/home/openscan/.cache/grype`, `XDG_CACHE_HOME=/home/openscan/.cache` and `NUCLEI_TEMPLATES_DIR=/home/openscan/nuclei-templates`; labels/version/revision are derived from package metadata and the commit. verify: `docker build -t openscan:test . && docker image inspect openscan:test --format '{% raw %}{{.Config.User}}{% endraw %}' | grep -q '^10001:10001$' && docker image inspect openscan:test --format '{% raw %}{{json .Config.Labels}}{% endraw %}' | grep -q 'org.opencontainers.image.revision' && docker image inspect openscan:test --format '{% raw %}{{json .Config.Labels}}{% endraw %}' | grep -q 'org.opencontainers.image.base.digest' && node scripts/check-versions.mjs --dockerfile Dockerfile`

43. **T43 · Patch the vendored ZAP launch host to 127.0.0.1.** depends on: T4. files: `docker/zap_common.py`. est: 5m — acceptance: `docker/zap_common.py` launches ZAP on host `127.0.0.1` instead of upstream's `0.0.0.0` and no non-comment `0.0.0.0` launch host remains; the file is documented as a deviation from zaproxy tag v2.17.1 in a header comment; `python3 -m py_compile` passes. verify: `python3 -m py_compile docker/zap_common.py && grep -q '127.0.0.1' docker/zap_common.py && ! grep -qE '^[^#]*0\.0\.0\.0' docker/zap_common.py`

44. **T44 · Document container run contract, cache envs, reproducibility, `/zap/wrk` and ZAP deviations.** depends on: T42, T43. files: `docs/container.md`, `README.md`. est: 14m — acceptance: `docs/container.md` and README document --user "$(id -u):$(id -g)" for bind-mount ownership, --cap-drop=ALL --security-opt=no-new-privileges, writable `/work`, `HOME` and `/zap/wrk`, the four cache env vars, and state truthfully that the image is version/checksum pinned but not bit-for-bit reproducible, that trivy/grype databases and pnpm audit download on first use while nuclei templates and ZAP are bundled, that each ZAP run attempts add-on network updates (addonupdate and addoninstall pscanrulesBeta unless the silent flag is passed), that SBOM/provenance/cosign signing are optional operator steps not claimed (no SLSA level claim), and document both local ZAP deviations: `docker/zap_common.py` binds `127.0.0.1` and `docker/zap-baseline.py` sets use_af = False so the zap-baseline code plugin's absolute -J evidence report path is honoured on the non-AF path rather than routed to `/zap/wrk//dev/stdout.json`. verify: `grep -q 'no-new-privileges' docs/container.md && grep -q 'not bit-for-bit' docs/container.md && grep -q 'cosign' docs/container.md && grep -q 'TRIVY_CACHE_DIR' docs/container.md && grep -q '/zap/wrk' docs/container.md && grep -qi 'addonupdate' docs/container.md && grep -q -- '--user' README.md && grep -q '127.0.0.1' docs/container.md && grep -q 'use_af = False' docs/container.md`

45. **T45 · Write docs/threat-model.md with NIST SSDF mapping and link it.** depends on: T44. files: `docs/threat-model.md`, `README.md`, `AGENTS.md`. est: 14m — acceptance: `docs/threat-model.md` is concise (no Mermaid required) and lists trust boundaries (target code, third-party binaries, trusted plugins), existing controls (no-shell argv, env allowlist, redaction, loopback guard plus `x-openscan-request`, allow-active and allow-remote flags, 0600 evidence, non-root container), a NIST SSDF practice mapping table covering PS.3 provenance and PW/RV practices, and residual risks; README and AGENTS link to `docs/threat-model.md`. verify: `test -s docs/threat-model.md && grep -q 'SSDF' docs/threat-model.md && grep -qi 'PS.3' docs/threat-model.md && grep -q 'docs/threat-model.md' README.md && grep -q 'docs/threat-model.md' AGENTS.md`

46. **T46 · Extend container smoke with OCI labels, numeric uid, `/zap/wrk` and version probes.** depends on: T43, T44. files: `scripts/container-smoke.sh`. est: 14m — acceptance: the smoke script uses `docker inspect` to assert the OCI labels (title, description, source, version, revision, licenses MIT, base.digest), asserts the numeric user `10001:10001`, asserts `/zap/wrk` exists and is writable by openscan, keeps installed version probes (installed mode with package /app/package.json, including pnpm), the bounded ZAP daemon probe and the mandatory loopback baseline scan exercising the vendored non-AF path with the code plugin's absolute -J report path (pinned by the `docker/zap-baseline.py` patch use_af = False); the script exits non-zero on any mismatch and stays bounded. verify: `bash -n scripts/container-smoke.sh && bash scripts/container-smoke.sh`

47. **T47 · Final gate and TASKS status update.** depends on: T31, T21, T41, T46, T45, T23, T24, T25, T26, T27, T28. files: `TASKS.md`. est: 14m — acceptance: all repository gates pass, including ASVS data/coverage/SARIF/preset tests, pack-check and release-scripts assertions, and container smoke with labels/uid/`/zap/wrk`/pnpm; every row 7.1–7.11 and 8.1–8.6 is `done` with its gate output recorded; `plan-state.py --path ./TASKS.md --require-complete` exits 0; the change-set is reviewed through the review gate over the final bytes. verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm exec vitest run src/core/asvs.test.ts src/core/report/asvs.test.ts src/release/release-scripts.test.ts && pnpm run check:versions && pnpm run test:container && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`
