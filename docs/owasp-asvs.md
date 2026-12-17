---
layout: default
title: OWASP ASVS 5.0 Level 1 and Level 2 coverage
description: OWASP ASVS 5.0 Level 1 and Level 2 coverage and how OpenScan reports it
---
# OWASP ASVS 5.0 Level 1 and Level 2 coverage

OpenScan maps findings to **OWASP ASVS 5.0.0** requirements and reports Level 1/2 coverage
honestly. It never certifies compliance and never marks a requirement as passed or compliant.

## What L1 and L2 mean

ASVS defines cumulative priority levels. From the official ASVS 5.0.0 CSV (`src/core/data/`):
345 requirements across chapters V1–V17, with **L1 = 70**, **L2 = 183** and L3 = 92. Level 2
includes all Level 1 requirements plus more; coverage reports show L1 and L2 separately.

- **Canonical ids**: `v5.0.0-<chapter>.<section>.<requirement>` (the CSV `req_id` with its leading
  `V` stripped, e.g. `v5.0.0-1.1.1`), matching OWASP's own mapping targets.
- Language: "ASVS L1/L2" is the level terminology; "OWASP Top 10" (A01–A10, LLM01) is the separate
  risk-category list also mapped on findings.

## How findings get ASVS tags

- **Derived CWE crosswalk** — `src/core/data/asvs-5.0.0-cwe.json` joins the ASVS 5.0.be CWE mapping
  and the 5.0.be → 5.0.0 renumbering map from OWASP's `5.0/mappings/` directory (retrieved
  2026-12-15): keys `CWE-<n>`, values sorted canonical ids (many-to-many). Eight v5.0.be entries
  have no 5.0.0 target and are listed under `skippedKeys` (`skipped: 8`). This table is **derived,
  not an official OWASP 5.0.0 mapping** — OWASP removed CWE columns in 5.0.0.
- **Rule overrides** — `src/core/data/asvs-5.0.0-rules.json` holds a tiny derived map, each entry
  documented in `src/core/data/README.md`:
  `bandit:B608`, `gosec:G201`, and
  `semgrep:python.lang.security.audit.formatted-sql-query.formatted-sql-query` → `v5.0.0-1.2.4`
  (CWE-89); `bandit:B105` and `gosec:G101` → `v5.0.0-7.2.2`, `v5.0.0-13.3.1`, `v5.0.0-6.3.2`
  (CWE-798).
- Each finding gets `asvs[]` (deduped and unioned on merge). Tagging records only that a
  requirement is **reported** — never a pass status.

## Coverage report statuses

`buildAsvsCoverage` produces one row per L1/L2 requirement (253 rows: 70 L1 + 183 L2) and appears
in the JSON report as `asvsCoverage` and as a PDF appendix:

- `reported` — at least one finding maps to this requirement.
- `checked-no-finding` — a capability that can cover this chapter was enabled and ran with outcome
  `ok` or `findings`, and this requirement is in the derived CWE crosswalk, and nothing mapped to it.
- `not-covered` — everything else, including manual/process requirements and any tool that was
  disabled, unavailable, errored, timed out or failed to parse.

There is **no pass/compliant status**. Manual/process requirements stay `not-covered` and need manual
verification. Automated tools give breadth, not completeness (OWASP WSTG); a clean scan is not proof
of security.

## Presets

`--preset owasp-l1` selects `semgrep`, `gitleaks`, `trivy`, `osv-scanner`, `pnpm-audit`, `bandit`,
`njsscan`. `--preset owasp-l2` adds `gosec`, `trufflehog`, `grype`, `checkov`, `hadolint`. A preset
replaces the configured `plugins.enable` list while still honouring `plugins.disable` and
`plugins.override`; combining a preset with `--plugin` is a usage error. DAST tools (`nuclei`,
`zap-baseline`, `zap-full`) remain opt-in and still require `--allow-active`.

```bash
node src/cli.ts scan --target targets/owasp-lab --preset owasp-l1 --format json
node src/cli.ts scan --target targets/owasp-lab --preset owasp-l2 --format pdf
```

## Tool-class coverage and manual gaps

| ASVS chapters | tool class (capabilities) | caveat |
|---|---|---|
| V1–V5, V11, V13, V15 | sast (`semgrep`, `bandit`, `njsscan`, `gosec`) | pattern-based; business-logic and design flaws stay manual |
| V6, V13, V14 | secrets (`gitleaks`, `trufflehog`) | hardcoded credentials only |
| V13, V14, V15 | dependencies / container (`trivy`, `osv-scanner`, `pnpm-audit`, `grype`) | known CVEs; not reachability |
| V13 | iac (`checkov`, `hadolint`) | configuration/IaC only |
| V12, V14, V15 | binary (no adapter shipped yet) | static analysis of a binary artefact; no runtime behaviour |
| V1, V5, V11, V12, V14 | mobile (no adapter shipped yet) | static APK/IPA analysis only; dynamic analysis is out of scope |
| V1, V3–V5, V12–V14, V16 | dast (`nuclei`, `zap-baseline`, `zap-full`) | passive/default rules by default, active only with `zap-full`; unauthenticated; `--allow-active` required |
| V1–V17 manual | — | architecture, documentation, auth/session flow design, access-control design, business logic: `not-covered`, manual verification required |
