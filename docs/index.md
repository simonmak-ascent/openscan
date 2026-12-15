---
title: OpenScan — local OWASP Top 10:2025 security scanner
description: >-
  OpenScan is a local, plugin-driven security scanner over 14 open-source SAST,
  secrets, dependency, IaC and DAST tools, mapped to OWASP Top 10:2025 with
  traceable runs and JSON, SARIF and PDF reports.
---

# OpenScan

OpenScan is a **local, plugin-driven security scanner** that wraps 14 open-source security tools
(SAST, secrets, dependencies, containers, IaC and DAST) behind one framework, one finding schema,
and a traceable run for every scan. Findings are mapped to **OWASP Top 10:2025** and exported as
JSON, SARIF or a deterministic PDF report.

## Quick start

```bash
pnpm install
node src/cli.ts doctor                                        # what is installed?
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format pdf
node src/cli.ts serve                                         # http://127.0.0.1:3001
```

Install from the npm package: `pnpm add -g @simonmak-ascent/openscan`, then `openscan doctor`.

## What it does

- **One framework over open-source tools** — semgrep, gitleaks, trivy, osv-scanner, pnpm-audit,
  nuclei, bandit, gosec, njsscan, trufflehog, grype, checkov, hadolint, zap-baseline and the demo
  `lab` plugin.
- **One finding schema** — severity, confidence, CWE, remediation, fingerprint dedupe and a
  lexicographic relevance order.
- **OWASP Top 10:2025 mapping** — every finding is mapped through CWE or an explicit override; an
  unmapped finding is counted as unmapped, never guessed.
- **Traceable runs** — `trace.jsonl` checkpoints per run, raw evidence kept private under
  `.openscan/` (0700/0600) and secrets redacted in findings.
- **Reports** — JSON, SARIF and deterministic dependency-free PDF, plus a read-only loopback UI.

## Documentation

- [README](https://github.com/simonmak-ascent/openscan/blob/main/README.md)
- [Tool catalogue](https://github.com/simonmak-ascent/openscan/blob/main/docs/tools.md)
- [Plugin authoring](https://github.com/simonmak-ascent/openscan/blob/main/docs/plugins.md)
- [Architecture](https://github.com/simonmak-ascent/openscan/blob/main/docs/architecture.md)
- [Design document](https://github.com/simonmak-ascent/openscan/blob/main/docs/openscan-design.md)
- [Release checklist](https://github.com/simonmak-ascent/openscan/blob/main/docs/release.md)
- [Contributing](https://github.com/simonmak-ascent/openscan/blob/main/CONTRIBUTING.md) ·
  [Security policy](https://github.com/simonmak-ascent/openscan/blob/main/SECURITY.md) ·
  [Changelog](https://github.com/simonmak-ascent/openscan/blob/main/CHANGELOG.md)

OpenScan is released under the [MIT licence](https://github.com/simonmak-ascent/openscan/blob/main/LICENSE).
It runs locally; the deliberately vulnerable `targets/owasp-lab/` target is for learning only and
must never be deployed.
