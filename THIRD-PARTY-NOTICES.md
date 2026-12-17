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
| psalm | Psalm | https://psalm.dev | MIT |
| devskim | DevSkim | https://github.com/microsoft/DevSkim | MIT |
| cppcheck | Cppcheck | https://cppcheck.sourceforge.io | GPL-3.0-or-later |
| shellcheck | ShellCheck | https://www.shellcheck.net | GPL-3.0-or-later |
| sqlfluff | SQLFluff | https://sqlfluff.com | MIT |
| gitleaks-git | Gitleaks (git mode) | https://gitleaks.io | MIT |
| kingfisher | Kingfisher | https://github.com/mongodb/kingfisher | Apache-2.0 |
| titus | Titus | https://github.com/praetorian-inc/titus | Apache-2.0 |
| secretlint | secretlint | https://github.com/secretlint/secretlint | MIT |
| grant | grant | https://github.com/anchore/grant | Apache-2.0 |
| pip-audit | pip-audit | https://github.com/pypa/pip-audit | Apache-2.0 |
| cargo-deny | cargo-deny | https://github.com/EmbarkStudios/cargo-deny | Apache-2.0 OR MIT |
| govulncheck | govulncheck | https://go.dev/doc/security/vuln/ | BSD-3-Clause |
| opengrep | Opengrep | https://opengrep.dev | LGPL-2.1 |
| kube-score | kube-score | https://github.com/zegl/kube-score | MIT |
| tflint | TFLint | https://github.com/terraform-linters/tflint | MPL-2.0 |
| ansible-lint | ansible-lint | https://ansible.readthedocs.io/projects/lint/ | GPL-3.0-or-later |
| kubera | Kubera | https://github.com/dmdhrumilmistry/kubera | MIT |
| spotbugs | SpotBugs | https://spotbugs.github.io | LGPL-2.1-only (Find Security Bugs rules: LGPL-3.0) |
| betterleaks | Betterleaks | https://github.com/betterleaks/betterleaks | MIT |
| patty | patty | https://github.com/teemow/patty | MIT |
| cargo-audit | cargo-audit | https://rustsec.org | Apache-2.0 OR MIT |
| syft | syft | https://github.com/anchore/syft | Apache-2.0 |
| cdxgen | cdxgen | https://cyclonedx.github.io/cdxgen/ | Apache-2.0 |
| cyclonedx | cyclonedx-cli | https://cyclonedx.org | Apache-2.0 |
| katana | katana | https://projectdiscovery.io | MIT |
| ffuf | ffuf | https://github.com/ffuf/ffuf | MIT |
| schemathesis | schemathesis | https://schemathesis.readthedocs.io | MIT |
| naabu | naabu | https://projectdiscovery.io | MIT |
| checkdmarc | checkdmarc | https://domainaware.github.io/checkdmarc/ | Apache-2.0 |
| gobuster | gobuster | https://github.com/OJ/gobuster | Apache-2.0 |
| floss | FLOSS | https://github.com/mandiant/flare-floss | Apache-2.0 |
| kubeconform | kubeconform | https://github.com/yannh/kubeconform | Apache-2.0 |
| conftest | conftest | https://www.conftest.dev | Apache-2.0 |
| yara-x | yara-x | https://virustotal.github.io/yara-x/ | BSD-3-Clause |
| guarddog | guarddog | https://github.com/DataDog/guarddog | Apache-2.0 |
| capa | capa | https://mandiant.github.io/capa/ | Apache-2.0 |
| kubernetes-json-schema (bundled schemas) | kubernetes-json-schema | https://github.com/yannh/kubernetes-json-schema | Apache-2.0 |

## Notes

- **Semgrep** engine is LGPL-2.1-only; the Semgrep registry rules are under the Semgrep Rules
  License, which is separate from the engine licence. OpenScan does not bundle rules.
- **Gitleaks** is MIT; OpenScan always passes `--redact` and keeps raw reports only in evidence.
- **Trivy** and **OSV-Scanner** may download their vulnerability databases at run time; those
  databases have their own licences.
- **Nuclei** templates are MIT; the npm package does not bundle templates, while the container
  image bundles the pinned nuclei-templates tag (documented in `container/versions.json`).
- **pnpm** is MIT.
- **Cppcheck** and **ShellCheck** are GPL-3.0-or-later and are invoked as separate local binaries
  (never bundled or redistributed by the npm package), the same opt-in pattern as **hadolint**
  (GPL-3.0). Their output is parsed as data; OpenScan ships no code from them.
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
