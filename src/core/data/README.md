# ASVS 5.0.0 data files

Offline copies of the OWASP Application Security Verification Standard (ASVS) 5.0.0 requirement
list and a **derived** CWE crosswalk. Nothing here is fetched at runtime.

## Sources and provenance (retrieved 2026-12-15)

- `asvs-5.0.0.csv` — official ASVS 5.0.0 English CSV:
  `https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv`
  Columns: `chapter_id,chapter_name,section_id,section_name,req_id,req_description,L`.
  345 requirements across 17 chapters (V1–V17): L1 = 70, L2 = 183, L3 = 92.
  CSV `req_id` values start with `V` (for example `V1.1.1`); canonical OpenScan ids are
  `v5.0.0-` + `req_id` with the leading `V` stripped (for example `v5.0.0-1.1.1`), matching OWASP's
  own mapping targets.
- Upstream licence as published by the OWASP ASVS project: CC-BY-SA-4.0
  (`https://github.com/OWASP/ASVS/blob/master/LICENSE.md`).
- `asvs-5.0.0-cwe.json` — **derived, not an official OWASP 5.0.0 mapping**. OWASP removed CWE
  columns from ASVS 5.0.0; this table joins the ASVS 5.0.be CWE mapping
  (`https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/v5.0.be_cwe_mapping.json`)
  with the 5.0.be → 5.0.0 renumbering map
  (`https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/mappings/mapping_v5.0.be_to_v5.0.0.yml`).
  Keys are `CWE-<n>`; values are sorted non-empty arrays of canonical `v5.0.0-…` ids (many-to-many).
  Eight `v5.0.be` CWE entries have no 5.0.0 target and are listed under `skippedKeys`
  (`skipped: 8`).
- `asvs-5.0.0-rules.json` — a tiny derived rule-id override map (keys `plugin:rule`). Each entry
  is a convenience pointer to the ids of the CWE above it and is not official OWASP data:
  - `bandit:B608` (SQL injection), `gosec:G201`, and
    `semgrep:python.lang.security.audit.formatted-sql-query.formatted-sql-query` → `v5.0.0-1.2.4`
    (CWE-89).
  - `bandit:B105`, `gosec:G101` (hardcoded credentials) → `v5.0.0-7.2.2`, `v5.0.0-13.3.1`,
    `v5.0.0-6.3.2` (CWE-798).

## Rules

- Tagging is only `reported`: a requirement with a mapped finding is reported; nothing here marks a
  requirement as passed or compliant.
- The crosswalk is labelled derived everywhere it is exposed (`docs/owasp-asvs.md`).
