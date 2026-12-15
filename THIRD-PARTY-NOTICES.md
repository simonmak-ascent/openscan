# Third-party notices

OpenScan invokes locally installed open-source tools and **redistributes nothing** from them: no
binaries, no rule packs, no databases. This file credits the tools the built-in adapters wrap and
records their licence identifiers (SPDX). The authoritative metadata for each tool is its own
plugin manifest (`plugins/<id>/plugin.json` `links`).

| plugin | tool | homepage | licence (SPDX) |
|---|---|---|---|
| semgrep | Semgrep | https://semgrep.dev | LGPL-2.1-only |
| gitleaks | Gitleaks | https://gitleaks.io | MIT |
| trivy | Trivy | https://trivy.dev | Apache-2.0 |
| osv-scanner | OSV-Scanner | https://google.github.io/osv-scanner/ | Apache-2.0 |
| pnpm-audit | pnpm audit | https://pnpm.io/cli/audit | MIT |
| nuclei | Nuclei | https://docs.projectdiscovery.io/opensource/nuclei/overview | MIT |

## Notes

- **Semgrep** engine is LGPL-2.1-only; the Semgrep registry rules are under the Semgrep Rules
  License, which is separate from the engine licence. OpenScan does not bundle rules.
- **Gitleaks** is MIT; OpenScan always passes `--redact` and keeps raw reports only in evidence.
- **Trivy** and **OSV-Scanner** may download their vulnerability databases at run time; those
  databases have their own licences.
- **Nuclei** templates are MIT; OpenScan does not bundle templates.
- **pnpm** is MIT.
- OpenScan itself has no LICENSE file yet; that is an operator decision recorded as an open
  question in `docs/openscan-v2-addendum.md`.
- Names and links are factual attribution only; no endorsement or trademark right is claimed.
