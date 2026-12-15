# Third-party notices

The **npm package** invokes locally installed open-source tools and redistributes nothing from them:
no binaries, no rule packs, no databases — except the pinned Mermaid browser bundle used by the
documentation site (`docs/assets/mermaid.min.js`, MIT, notice under Notes). The **container image** (see `docs/container.md`) includes
the listed tools under their own licences below; their versions are documented in
`container/versions.json`. This file credits the tools the built-in adapters wrap and records their
licence identifiers (SPDX). The authoritative metadata for each tool is its own plugin manifest
(`plugins/<id>/plugin.json` `links`).

OpenScan itself is MIT-licensed under [`LICENSE`](LICENSE).

| plugin | tool | homepage | licence (SPDX) |
|---|---|---|---|
| semgrep | Semgrep | https://semgrep.dev | LGPL-2.1-only |
| gitleaks | Gitleaks | https://gitleaks.io | MIT |
| trivy | Trivy | https://trivy.dev | Apache-2.0 |
| osv-scanner | OSV-Scanner | https://google.github.io/osv-scanner/ | Apache-2.0 |
| pnpm-audit | pnpm audit | https://pnpm.io/cli/audit | MIT |
| nuclei | Nuclei | https://docs.projectdiscovery.io/opensource/nuclei/overview | MIT |
| bandit | Bandit | https://bandit.readthedocs.io | Apache-2.0 |
| gosec | gosec | https://securego.io | Apache-2.0 |
| njsscan | njsscan | https://github.com/ajinabraham/njsscan | LGPL-3.0 |
| trufflehog | TruffleHog | https://trufflesecurity.com/trufflehog | AGPL-3.0 |
| grype | Grype | https://anchore.com/opensource/ | Apache-2.0 |
| checkov | Checkov | https://www.checkov.io | Apache-2.0 |
| hadolint | Hadolint | https://hadolint.github.io/hadolint/ | GPL-3.0 |
| zap-baseline | ZAP Baseline | https://www.zaproxy.org/ | Apache-2.0 |
| zap-full | ZAP Full Scan | https://www.zaproxy.org/ | Apache-2.0 |

## Notes

- **Semgrep** engine is LGPL-2.1-only; the Semgrep registry rules are under the Semgrep Rules
  License, which is separate from the engine licence. OpenScan does not bundle rules.
- **Gitleaks** is MIT; OpenScan always passes `--redact` and keeps raw reports only in evidence.
- **Trivy** and **OSV-Scanner** may download their vulnerability databases at run time; those
  databases have their own licences.
- **Nuclei** templates are MIT; the npm package does not bundle templates, while the container
  image bundles the pinned nuclei-templates tag (documented in `container/versions.json`).
- **pnpm** is MIT.
- **TruffleHog** is AGPL-3.0; OpenScan invokes it as a separate local binary and does not link or
  redistribute it.
- **Hadolint** is GPL-3.0 and **njsscan** is LGPL-3.0; both are invoked as separate local
  binaries.
- **ZAP** in the container carries two documented local patches in `docs/container.md`: the vendored
  `zap_common.py` launches ZAP on `127.0.0.1` instead of `0.0.0.0`, and `zap-baseline.py` sets
  `use_af = False` so the non-AF path honours the absolute `-J <report path>` the OpenScan plugin
  passes (the AF report job rewrites it under `/zap/wrk/`).
- **Mermaid** (docs site only): the GitHub Pages documentation renders diagrams with the pinned
  Mermaid 11.17.2 browser bundle vendored unmodified at `docs/assets/mermaid.min.js`
  (size 3572661 bytes, sha256 `581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8`,
  licence MIT; <https://mermaid.js.org/>, <https://github.com/mermaid-js/mermaid>).
- Names and links are factual attribution only; no endorsement or trademark right is claimed.
