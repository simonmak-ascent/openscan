# OpenScan tool shortlist — reviewed candidates for inclusion

**Depth: cross-cutting.** Review outcome over `specs/tool-expansion/tool-catalogue.md` (76 candidates;
40 rejected/excluded). All seven domain briefs were screened against the same hard criteria below.

## Inclusion criteria (hard)

1. **Licence** — OSI-approved and compatible with an MIT package. GPL/AGPL/LGPL candidates are
   allowed only as opt-in adapters with the licence stated in the manifest links and
   `THIRD-PARTY-NOTICES.md` (trufflehog precedent `docs/tools.md:268-269`; hadolint precedent
   `docs/tools.md:30,272-273`). Non-OSI terms (Elastic-2.0, Brakeman licence, NPSL, WPScan, Docker
   Subscription, CodeQL) are rejected; a licence that is not verified yet fails this screen and stays
   on the watchlist.
2. **Maintained** — a release within ~18 months, or clearly mature/stable; archived/EOL is rejected.
   A release that is still `unverified` fails this screen and stays on the watchlist.
3. **Non-interactive, machine-readable** — a CLI that runs with fixed argv and writes JSON, JSONL or
   SARIF 2.1.0. Tools with no machine output need a parser written; text-only is rejected.
4. **Fits the local-first safety model** — runs on a local path, or on a URL/host only behind the
   existing `--allow-active`/`--allow-remote` gates. No cloud account, kubeconfig, or root-by-default.
5. **Installable by one documented command** — release binary, pipx/pip, go install, npm; OpenScan
   never installs it, the manifest carries the hint and a missing binary is one `plugin-unavailable`
   finding (`src/core/runner.ts:4-5,362-372`).
6. **Adapter cost** — cheapest is a command adapter with an existing parser (the shared `sarif`
   parser, `src/core/parsers/sarif.ts`, covers any SARIF-emitting tool); then a new JSON parser; then
   a code plugin.

## Review method

- Screen each of the 76 candidates on criteria 1-3 from the verified licence/release/output columns.
- Place by integration cost and safety model:
  - **Wave 1 — adopt next (13):** path target under an existing capability (`sast`, `secrets`,
    `dependencies`), JSON/SARIF parseable, no new capability or target kind, no runtime prerequisite
    beyond the tool's own install, no network init step and no bundled asset directory, no
    unresolved licence, CVE or release. GPL/AGPL tools are permitted here **as opt-in adapters with
    the licence flag**. Writing a new parser or code plugin for the adapter is part of the work,
    not a wave trigger.
  - **Wave 2 — adopt with a named decision (39):** every row states its decision in the table —
    one of: a new capability value or target kind; a safety gate (`--allow-active`); a bundled
    wordlist/policy/schema directory; a runtime prerequisite (JDK, Go, Python/ansible, Node); a
    network init step; a **remote-target/network decision** (calls to a URL, host or registry made
    during the scan, or a heavyweight network-dependent tool that must stay opt-in); an overlap or
    licence decision; a BOM output contract; or an external token. Writing a new parser or code
    plugin is adapter work, not a trigger.
  - **Wave 3 — watchlist (24):** young/unproven, stale, text-only, weak evidence, an unverified
    licence or release, or an unresolved security advisory. Re-check before wiring.
- Reject anything failing criterion 1, 2, or 4 outright (catalogue §Rejected, X1-X40).

Counts: 13 + 39 + 24 = 76.

## Wave 1 — adopt next (13)

| # | tool | capability | parser path | licence flag | why now |
|---|---|---|---|---|---|
| 4 | Psalm | sast | shared `sarif` | MIT | PHP taint analysis — the largest language gap |
| 5 | Cppcheck | sast | code plugin (SARIF is on stderr) | GPL-3.0-or-later (opt-in) | C/C++ defect engine |
| 6 | DevSkim | sast | shared `sarif` | MIT | C# gap + banned-API/weak-crypto across 9 languages in one binary |
| 7 | ShellCheck | sast | code plugin (`json1`) | GPL-3.0-or-later (opt-in) | shell injection/quoting in CI-run targets |
| 8 | SQLFluff | sast | code plugin (JSON) | MIT | SQL anti-patterns (needs a dialect argument) |
| 14 | gitleaks `git` mode | secrets | existing `gitleaks-json` | MIT | closes git-history with a second manifest on an already-wrapped binary |
| 16 | Kingfisher | secrets | command+parser (JSON/SARIF) | Apache-2.0 | path target: git-history, archives, opt-in validation (no-validate mode); image scanning out of scope |
| 17 | Titus | secrets | command+parser (JSON/SARIF) | Apache-2.0 | path target: git-history + archive/binary extraction (no-validate mode); image scanning out of scope |
| 19 | secretlint | secrets | command+parser (JSON/SARIF formatter) | MIT | IaC/config credential lint; masked by default |
| 25 | grant | dependencies | command+parser (JSON) | Apache-2.0 | licence allow/deny policy; same Anchore family as grype |
| 27 | pip-audit | dependencies | command+parser (JSON) | Apache-2.0 | Python audit; parser mirrors `pnpm-audit-json` |
| 29 | cargo-deny | dependencies | shared `sarif` | Apache-2.0 OR MIT | Rust advisories + licences + bans, offline-flag capable |
| 30 | govulncheck | dependencies | shared `sarif` | BSD-3-Clause | Go audit with call-graph reachability |

## Wave 2 — adopt with a named decision (39)

| # | tool | decision required |
|---|---|---|
| 1 | Opengrep | overlap/replace decision against semgrep (one engine with cross-file taint and more languages, or keep both); LGPL-2.1 |
| 2 | Joern | runtime prerequisite JDK 21; code-plugin JSON parser; slow CPG needs a documented longer `codeTimeoutMs` |
| 3 | SpotBugs + Find Security Bugs | runtime prerequisite: needs compiled bytecode artifacts; LGPL-2.1/3.0 |
| 15 | Betterleaks | overlap decision against Kingfisher (16) and Titus (17); pin v1.x for SARIF/baseline |
| 18 | Kubera | overlap with 16/17; needs a GitHub token for conversation scanning |
| 20 | patty | external token (GitHub) for PR/issue metadata |
| 24 | syft | SBOM/BOM output contract decision (OpenScan emits no BOM today); code plugin |
| 26 | guarddog | remote-target/network decision: downloads package sources from registries during the scan; heavy deps (semgrep, yara-python, pygit2) → opt-in only |
| 28 | cargo-audit | overlap decision against cargo-deny (29); advisory DB fetch needs network |
| 31 | cyclonedx-cli | depends on the SBOM output contract from syft (24) |
| 32 | owasp-dep-scan | remote-target/network decision: heavyweight tool with transitive deps (cdxgen, blint, atom), offline profile only → opt-in only |
| 36 | cdxgen | overlaps syft (24); heavyweight |
| 37 | cosign | new image target kind; network to registry or air-gapped local-image mode |
| 39 | kubeconform | bundled local schema directory required to stay offline |
| 40 | kube-score | overlap decision against kube-linter (38); Helm/Kustomize input needs stdin pipe via code plugin |
| 41 | tflint | network init step once for rule sets; BUSL-1.1 component in the licence decision |
| 42 | conftest | bundled default Rego policy directory; operator policy ownership to decide |
| 43 | kics | overlap decision against checkov/trivy (include only for platform breadth) |
| 44 | ansible-lint | runtime prerequisite (ansible-playbook/Python); GPL-3.0-or-later opt-in; offline mode |
| 48 | katana | remote-target/network decision: URL crawl over the network, plus a new endpoint-output parser |
| 49 | httpx | remote-target/network decision: network probe of the URL target (passive) |
| 50 | schemathesis | code plugin; `--allow-active` (state-changing requests; examples phase only) |
| 51 | ffuf | `--allow-active`; bundled wordlist |
| 52 | gobuster | `--allow-active`; bundled wordlist |
| 53 | wafw00f | `--allow-active` (mixed probe traffic) |
| 54 | nikto | `--allow-active`; GPL-3.0-only + restricted database licence |
| 55 | testssl.sh | new host:port target; `--allow-active`; GPL-2.0 |
| 56 | ssh-audit | new host:port target; network; never the DoS option |
| 57 | humble | remote-target/network decision: network GET of the URL target (passive) |
| 58 | mdn-http-observatory | URL target, passive; Node binary install hint |
| 60 | naabu | new host/CIDR target with rate limits; root for SYN scan; `--allow-active` |
| 61 | lynis | new local-host target; GPL-3.0 |
| 62 | OpenSCAP | new local host/image target; XML parser; CIS/STIG content datastream shipped separately |
| 65 | iptables-analyzer | path target (saved rules file), but AGPL/GPL licence conflict in its metadata must be resolved |
| 66 | checkdmarc | new domain target kind; DNS lookups |
| 70 | quark-engine | new mobile capability; GPL-3.0 opt-in |
| 71 | yara | new binary capability |
| 73 | capa | new binary capability |
| 74 | FLOSS | new binary capability; extracted strings must be redacted into evidence only |

## Wave 3 — watchlist (24)

| # | tool | reason |
|---|---|---|
| 9 | Flawfinder | licence `unverified`; superseded by Cppcheck + semgrep |
| 10 | Sighthound | young, no C/C++, SQL unparsed |
| 11 | OpenTaint | pre-1.0, AI-coupled rule authoring |
| 12 | UAST-Grep | 1 star, unproven |
| 13 | Nyx | GPL + pre-1.0 |
| 21 | leaktk | pre-1.0 JSONL request/response API |
| 22 | git-pkgs/secrets | 4 stars, unverified |
| 23 | go-public | 0 stars, unverified |
| 33 | capslock | triage signal, not a finding |
| 34 | microsoft/component-detection | .NET SDK install hint; overlaps syft |
| 35 | lockfile-lint | no pnpm lockfile support; text output; JSON output `unverified` |
| 38 | kube-linter | v0.8.3 release carries an open CVE-2026-33186 report (`unverified`); promote to Wave 2 once a fixed release is verified |
| 45 | tflint-ruleset-aws | licence (MPL-2.0) and release `unverified` |
| 46 | tflint-ruleset-azurerm | licence and release `unverified` |
| 47 | tflint-ruleset-google | licence and release `unverified` |
| 59 | sslyze | release `unverified` (README only); AGPL-3.0 opt-in when verified |
| 63 | sshlint | v0.1.0, 0 stars — verify maintenance before adopting |
| 64 | sshd-audit / sshd-lint / sshdguard | weeks old, 0-8 stars; prefer 63 when mature |
| 67 | seclens | 1 star, no release |
| 68 | rustscan | licence `unverified`; delegates to nmap XML |
| 69 | MobSF | licence `unverified` (LICENSE not fetched); static mode only, never the emulator |
| 72 | yara-x | licence `unverified` (yara is BSD-3-Clause); native JSON is a plus once verified |
| 75 | binwalk | stale ~2 years; MIT `unverified` |
| 76 | ipsw | licence `unverified`; release date `unverified`; macOS-oriented, large |

## Structural work the shortlist implies (before Wave 2)

1. **Extend `Capability`** (`src/core/plugin.ts:4`) with at least `network`, `binary`, `mobile` —
   and decide whether `domain`/API belong to `dast`. This is an enum + schema + ASVS/OWASP-mapping
   change and needs its own plan.
2. **Extend `TargetKind`** (`src/core/plugin.ts:5`) beyond `path | url`: host:port, CIDR, domain,
   image reference, single config file. Set a rate/allowlist policy for packet-sending tools in the
   same change as `--allow-active`/`--allow-remote` extended to host targets.
3. **Owned policy/wordlist/schema directory** for conftest (42), ffuf (51), gobuster (52),
   kubeconform (39) — shipped inside the plugin directory so the default scan stays offline.
4. **BOM output contract** for syft (24) (write CycloneDX to `evidenceDir`, return no findings or a
   single informational finding) and its consumer cyclonedx-cli (31).
5. **New parsers** for Wave 1 (cheapest first): shared `sarif` already covers 4, 6, 29, 30; new JSON
   parsers for 16, 17, 19, 25, 27; code plugins for 5, 7, 8.
6. **Evidence redaction rule** for tools whose output may carry secrets or strings: FLOSS (74),
   Kingfisher/Titus/Kubera/patty (16-18, 20) — same rule as gitleaks/trufflehog
   (`docs/tools.md:79-86`).

## Rejected summary

40 tools were reviewed and excluded — full reasons in `specs/tool-expansion/tool-catalogue.md`
§Rejected (X1-X40). Categories: non-OSI licence (Brakeman, CodeQL, Bearer, WPScan, docker scout,
nmap, Nipper), account/API-key required (Socket CLI), archived/EOL (terrascan, Nosey Parker,
Horusec, Security Code Scan, BFAC, kiterunner, mozilla observatory-cli), no machine output
(git-secrets, ripsecrets, vulture, LicenseFinder), live cluster/cloud (kubescape, kubeaudit,
gatekeeper, kyverno), server/platform (DefectDojo, FACT_core, secureCodeBox, oss-fuzz,
changedetection.io), Docker-only (container-structure-test), destructive or long-running (sqlmap,
AFL++), heavy/overlap (scancode-toolkit, bomber, tfsec).

## Suggested next step

Take Wave 1 as a single work package through the normal path: `advisor` plan → `reviewer` →
implement tool-first (one adapter manifest + fixture test per tool, SARIF-reusing ones first) →
`security` on the new manifests. Wave 2 items need their named decision and, for the network/API/
binary/mobile group, the capability/target-kind plan first; Wave 3 stays in this document and is
re-checked next release.
