# OpenScan tool catalogue

Everything OpenScan can run, in one table. Run `node src/cli.ts doctor [--json]` to check which
tools are installed on this machine, their versions and the install hint for any missing one.
OpenScan never installs a tool: an absent binary becomes one `plugin-unavailable` finding quoting
the hint, and no process is started.

| tool | capability | binary | install hint | parser | default enabled |
|---|---|---|---|---|---|
| semgrep | sast | `semgrep` | `pipx install semgrep` | `semgrep-json` | yes |
| gitleaks | secrets | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks-json` | yes |
| trivy | dependencies, container, iac | `trivy` | `brew install trivy` | `trivy-json` | yes |
| osv-scanner | dependencies | `osv-scanner` | `go install github.com/google/osv-scanner/v2/cmd/osv-scanner@latest` | `osv-json` | yes |
| pnpm-audit | dependencies | `pnpm` | pnpm is already required | `pnpm-audit-json` | yes |
| nuclei | dast | `nuclei` | `go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest` | `nuclei-jsonl` | yes (needs `--allow-active`) |
| bandit | sast | `bandit` | `pipx install bandit` | `bandit-json` | yes |
| njsscan | sast | `njsscan` | `pipx install njsscan` | `njsscan-json` | yes |
| gosec | sast | `gosec` | `go install github.com/securego/gosec/v2/cmd/gosec@latest` | `sarif` (shared) | no |
| trufflehog | secrets | `trufflehog` | `go install github.com/trufflesecurity/trufflehog/v3@latest` | `trufflehog-jsonl` | no |
| grype | dependencies, container | `grype` | `brew install grype` | `grype-json` | no |
| checkov | iac | `checkov` | `pipx install checkov` | `checkov-json` | no |
| hadolint | iac | `hadolint` | `brew install hadolint` | `hadolint-json` | no |
| zap-baseline | dast | `zap-baseline.py` | Install ZAP's `zap-baseline.py`; needs Docker and `pip install zaproxy`, pulls the ZAP image on first run | `zap-json` | no (needs `--allow-active`) |
| lab | lab (demo code plugin) | `node`, `pnpm` | `pnpm install` in `targets/owasp-lab` | vitest JSON via the code plugin | via `--plugin lab` |

## Why some tools are not default-enabled

- **gosec** runs `gosec -fmt=sarif ./...` in the target directory and exits non-zero on a non-Go
  target ("No packages found"), so enabling it by default would make ordinary scans fail on
  non-Go projects.
- **trufflehog** is a heavier filesystem scan than gitleaks (which already covers secrets) and is
  AGPL-3.0; it runs with `--no-verification --fail`.
- **grype** downloads and updates its vulnerability database on first use.
- **checkov** policy packs are large and slower on the first run.
- **hadolint** expects a `Dockerfile` at the target root; a target without one produces a
  `plugin-parse-error` and exit 1.
- **zap-baseline** is DAST against a live URL and needs Docker, the `zaproxy` Python package and
  network on first run; like every DAST plugin it also requires `--allow-active`.

## Network and database notes

- **trivy**, **osv-scanner** and **grype** may download or refresh vulnerability databases; cache
  them for offline operation.
- **semgrep** `--config auto` fetches registry rules (under the Semgrep Rules License; point it at
  local rules if that matters).
- **nuclei** and **zap-baseline** need network access to reach a live URL target.
- **pnpm audit** queries the npm registry; the release e2e test uses `--plugin lab` only so it
  stays offline.
- Everything else (`bandit`, `gosec`, `njsscan`, `trufflehog --no-verification`, `checkov`,
  `hadolint`) runs locally on files.
