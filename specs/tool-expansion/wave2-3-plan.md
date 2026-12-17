# Plan — OpenScan tool-expansion Wave 2 + Wave 3 (post-pentest-merge tree)

**Depth: cross-cutting** (contract enums, ~21 parsers, 6 code plugins, bundled assets, host/domain
targets, docs counts, notices). **Inputs:** `specs/tool-expansion/shortlist.md:68-139` (the fixed Wave 2
and Wave 3 tables), `specs/tool-expansion/tool-catalogue.md` (76 candidates; its `unverified` closing
note), `specs/tool-expansion/gap-analysis.md:25-40` (structural constraints),
`specs/tool-expansion/wave1-plan.md` (style template) and `docs/openscan-pentest-expansion-plan.md`
(main's own expansion plan, whose Phase 2 already shipped host targets). Operator instruction
2026-12-16: *complete Wave 2 + Wave 3*.

This plan lives under `specs/`, which the docs validator does not read, so no new docs page is added
and no registration in `src/docs-pages.ts` is needed (the rule a new docs page would trigger is
`docs/openscan-pentest-expansion-plan.md:87-89`).

## Decision

Finish Wave 2 on the tree that already exists, then re-verify Wave 3 row by row and either promote or
record each one. The tree today has 39 built-in plugins (`src/core/tools.test.ts:92-93`): 38 tool
adapters (29 command adapters and 9 code tool plugins, per the catalogue heading
`docs/tools.md:6`) plus the `lab` demo. Five Wave 2 rows already shipped on main (#43 KICS, #49
httpx, #53 wafw00f, #54 nikto, #56 ssh-audit), so this plan carries 34 remaining Wave 2 rows and all
24 Wave 3 rows.

Shapes after this plan (one definition each):

- **Plugins**: 39 → 71 (70 tool adapters + the `lab` demo).
- **Command adapters**: 29 → 55; **code tool plugins**: 9 → 15 (15 tool code plugins plus the lab demo).
- **ParserId union**: 30 → 51 (21 new ids).
- **Capability values**: 7 → 9 (`binary`, `mobile` added).
- **TargetKind values**: 3, unchanged (`host` already exists at `src/core/plugin.ts:5`; no `image`).
- **Default-enabled**: stays 8. The `owasp-l1`/`owasp-l2` presets are unchanged
  (`src/core/presets.ts:6-28`).
- **Container**: unchanged at the 15 bundled adapters. The smoke's doctor assertion
  (`scripts/container-smoke.sh:54`, 26 rows today) is stale against the 39 manifests the image
  already carries (`Dockerfile:135`, `Dockerfile:161`); I5 derives it from the plugin dirs instead
  of hardcoding it.

### 1 · Building on main's host target, not re-proposing it

`host` is already a `TargetKind` (`src/core/plugin.ts:5`), `Target.host` is documented
(`src/core/plugin.ts:14-15`), `HostSchema` validates it (`src/core/schema.ts:23-29`), the descriptor
accepts it (`src/core/schema.ts:202`, required by the superRefine at `src/core/schema.ts:215-217`),
`loadTarget` resolves it (`src/core/target.ts:95-105`), the runner substitutes a `{host}`
placeholder (`src/core/runner.ts:426`) and the CLI accepts an adhoc `host:<value>`
(`src/cli.ts:106-115`). Main's host adapters declare capability `dast` because they talk to a live
target (`plugins/ssh-audit/plugin.json:8`, `plugins/tlsx/plugin.json:8`), so --allow-active is
already the consent gate and --allow-remote already refuses a non-loopback host
(`src/core/target.ts:45-57`).

This plan therefore adds **no TargetKind value**. It extends the host model in two narrow ways:

- **CIDR**: `HostSchema` (`src/core/schema.ts:23-29`) gains an optional `/<prefix>` suffix so a
  `host` value can be `10.0.0.0/24`; `assertTargetAllowed` (`src/core/target.ts:41-69`) treats a
  CIDR by its network address, with `127.0.0.0/8` and `::1/128` loopback and everything else
  needing --allow-remote. This is what naabu (60) needs.
- **No second allowlist**: --allow-remote stays the scope gate. Rate limits are per-adapter argv
  flags (nuclei's `plugins/nuclei/plugin.json` pins its own rate flags), capped at 10 requests/s or
  100 packets/s, and any adapter without a rate flag is `exclusive: true` and bounded by its
  timeout.

`image` is deliberately **not** added: dockle on main already scans an image tar inside a path
target (`docs/openscan-pentest-expansion-plan.md:332`), and cosign (37) uses the same local-image
path mode. Registry-mode cosign is deferred (see the Wave 2 table).

### 2 · The only enum change: two capabilities

`Capability` (`src/core/plugin.ts:4`) and `CapabilitySchema` (`src/core/schema.ts:12-20`) gain
exactly two values:

| value | meaning | used by |
|---|---|---|
| `binary` | static analysis of a binary artefact passed as a path | 71 yara, 72 yara-x, 73 capa, 74 FLOSS |
| `mobile` | static analysis of an Android/iOS package passed as a path | 70 quark-engine |

Everything else reuses an existing value: live URL/host tools stay `dast` (main's convention,
`plugins/ssh-audit/plugin.json:8`), OpenSCAP stays `iac`, syft/cdxgen/cyclonedx-cli stay
`dependencies`, patty/Kubera/Betterleaks stay `secrets`. The ASVS coverage record is
`Record<Capability, string[]>` in `src/core/report/asvs.ts`, so the compiler forces one entry per new
value (`binary`: V1, V5, V11, V13; `mobile`: V1, V3, V5, V11, V13), asserted in
`src/core/report/asvs.test.ts`.

### 3 · Safety policy for the new live tools

Every new tool that talks to a target keeps main's model: capability `dast` puts it behind
--allow-active (`src/cli.ts:171-181`, `src/core/runner.ts:355-357`), and a non-loopback URL or host
needs --allow-remote (`src/core/target.ts:50-68`). On top of that:

- **Rate**: testssl.sh runs one host at a time (no parallelism flag); naabu uses a connect scan
  (-scan-type c, no root) with -rate 100; katana uses -rate-limit 10 -concurrency 5; ffuf
  uses -rate 10; gobuster uses --delay 100ms; checkdmarc performs DNS lookups only. Each
  adapter test asserts its rate flag is present in the substituted argv.
- **No destructive options**: ssh-audit is already shipped; nothing here passes a DoS flag, and
  testssl runs without its denial-of-service tests.
- **Local-only tools** (YARA, capa, FLOSS, quark, iptables-analyzer, OpenSCAP) read a file or the
  local host and are gated only by their opt-in status.

### 4 · Bundled assets

Assets live in the owning plugin's `assets/` directory (one convention, so the build and the pack check have one rule), are pinned by a provenance record (source URL, upstream commit, sha256), and are asserted by one generic control, `src/core/plugin-assets.test.ts`, which re-hashes every file a provenance record names. The `{pluginDir}` placeholder makes them addressable from a command manifest; it is added to the single-pass substitution (`src/core/runner.ts:419-426`), and the stale `CommandSpec` comment (`src/core/plugin.ts:67`, which omits the already-substituted `{host}`) is corrected to list target, host, workDir, evidenceDir and pluginDir. `scripts/build.mjs:32-45` copies the `assets/` subtree beside each manifest, and `src/release/pack-check.ts:85-95` requires every copied asset in the tarball.

| asset | owner | source · licence | pin |
|---|---|---|---|
| parameter wordlist | `plugins/ffuf/assets/params.txt` | SecLists, MIT | commit + sha256 |
| directory wordlist | `plugins/gobuster/assets/dirs.txt` | SecLists, MIT | commit + sha256 |
| Kubernetes JSON schemas | `plugins/kubeconform/assets/schemas/` | kubernetes-json-schema, Apache-2.0 | VERSION + sha256, ≤ 8 MiB |
| Rego policies | `plugins/conftest/assets/policy/` | authored in-repo, MIT | reviewed in the diff |
| YARA rules | `plugins/yara/assets/rules/openscan-base.yar` | authored in-repo, MIT | reviewed in the diff |

capa uses its bundled rules; OpenSCAP content is not bundled (the operator passes a datastream through `plugins.args`); tflint rulesets are fetched only by an operator-run tflint --init.

### 5 · BOM output contract

syft and cdxgen are code plugins that write the BOM as bom.cdx.json inside `ctx.evidenceDir` (0600
through the private writer) and return exactly one `info` finding, rule `sbom-generated`, naming
the format and package count. No BOM ever becomes a vulnerability finding. cyclonedx-cli consumes a
saved BOM as a file path target.

### 6 · Path targets may be files

`preflightPathTarget` (`src/core/runner.ts:88`) walks with `readdirSync` (`src/core/runner.ts:96`)
and so rejects a file target today, yet yara, capa, FLOSS, quark-engine, iptables-analyzer,
cyclonedx-cli and cosign all take one file. The contract batch relaxes it: a regular file keeps the
leading-dash basename rejection and returns; a directory keeps the bounded walk; anything else is
refused. `loadTarget` already realpaths a path (`src/core/target.ts:83-84`).

### 7 · Container decision

Every adapter in this plan is host-only, as main's 15 bundled adapters and Wave 1's 13 were. The
image, `container/versions.json` and `docker/smoke-config.json` are untouched, and
`pnpm run check:versions` stays green. Two corrections to the record: the smoke asserts 26 doctor
rows (`scripts/container-smoke.sh:54`) although the image already carries all 39 plugin manifests
(`Dockerfile:135` copies the plugin tree, `Dockerfile:161` copies its build, and
`src/core/doctor.ts:105-111` reports every registered plugin), and the new manifests make that 71;
I5 replaces the hardcoded number with one derived from the plugin dirs. Adding any tool to the
image later still needs a version pin plus sha256, a Dockerfile ARG, a versions-table row and a
smoke-config row.

**Landing page (decided).** `TOOL_IDS` (`src/docs-site.ts:20-59`) stays the 39 advertised ids: the
landing page is a curated subset of the catalogue, and it is worded as one; adding 32 rows would
exceed the HTML budget (`src/docs-site.ts:16`) and force the collapsed-summary fallback. No entry is
removed from `TOOL_IDS`, and `docs/tools.md` remains the complete table.

### 8 · Relationship to main's pentest expansion plan

This plan is the follow-up main's own plan names, not a repetition of it:

- Main's Phase 2 shipped `host` with ssh-audit and tlsx and recorded the rest of the host/domain
  shortlist as a follow-up (`docs/openscan-pentest-expansion-plan.md:33-36`); its non-goals table
  defers testssl.sh, naabu, subfinder and dnsx for a `host`/`domain`/`cidr` target kind
  (`docs/tools.md:308`). Host exists now, so this plan delivers testssl.sh and naabu and adds CIDR;
  subfinder and dnsx are not among the 76 candidates.
- Main's Phase 3 owns credentialed adapters, including MobSF (server URL and API key)
  (`docs/openscan-pentest-expansion-plan.md:45-47`). This plan keeps MobSF on Wave 3 and wires no
  token-dependent feature: Kubera runs without conversation scanning and patty runs without PR
  metadata. patty's optional `GITHUB_TOKEN` is an env NAME only (`src/core/plugin.ts:97-98`).
- Lynis is deferred with main's reason: it is a host audit, not a CLI finding emitter
  (`docs/tools.md:305`).
- Main's plan adds no npm dependency either (`docs/openscan-pentest-expansion-plan.md:62`); neither
  does this one.

### 9 · What "complete" cannot mean without an operator decision

- **MobSF (69)**: GPL-3.0 (verified) and a REST server, so it belongs to the Phase 3 credential
  design, not a local adapter.
- **Lynis (61)**: excluded by main; adopting it would need a code plugin over a non-structured
  report, which this plan records instead of building.
- **cosign registry mode**: needs an image reference and a Sigstore trust root; only local-image
  verification is wired.
- **Kubera conversations / patty PR metadata**: need tokens and belong to Phase 3.
- **Wave 3 rows kept for reasons a licence check cannot fix** (young, stale, overlap, no machine
  output): recorded with their reason, not wired.
- **Container inclusion** and **live integration runs** (binaries absent) stay as documented
  follow-ups; fixture tests are the proof that ships.

### Wave 2 per-tool decisions (39 rows)

Status: `shipped` = already on main (skipped); `adopt` = a batch of this plan; `defer` = not in this
plan with a reason. Container column: host-only for every adopted tool.

| # | tool | status | named decision | parser path | safety gate | runtime | container |
|---|---|---|---|---|---|---|---|
| 1 | Opengrep | adopt | overlap with semgrep: semgrep stays default, Opengrep opt-in; LGPL-2.1 | shared `sarif` | path | release binary | host-only |
| 2 | Joern | defer | joern-scan exposes no machine-readable findings output in its CLI (help captured 2026-12-16); revisit if a JSON/SARIF export lands | code plugin (JSON) | path | JDK 21 | host-only |
| 3 | SpotBugs + FSB | adopt | compiled bytecode: detect classes, else one info finding; LGPL-2.1/3.0 | shared `sarif` | path | JDK | host-only |
| 15 | Betterleaks | adopt | overlap with Kingfisher/Titus; pin v1.x for SARIF/baseline | `betterleaks-json` | path | release binary | host-only |
| 18 | Kubera | adopt | overlap with 16/17; conversation scanning (token) deferred to Phase 3 | shared `sarif` | path | release binary | host-only |
| 20 | patty | adopt | optional `GITHUB_TOKEN` env NAME; PR metadata deferred to Phase 3 | `patty-json` | path | release binary | host-only |
| 24 | syft | adopt | BOM contract (Decision §5) | code plugin (BOM) | path | release binary | host-only |
| 26 | guarddog | defer | registry metadata over the network and heavy Python deps (semgrep, yara-python, pygit2); needs a network-aware batch decision | shared `sarif` | path | Python | host-only |
| 28 | cargo-audit | adopt | overlap with cargo-deny; advisory DB needs network | `cargo-audit-json` | path | Rust | host-only |
| 31 | cyclonedx-cli | adopt | consumes a saved BOM file | `cyclonedx-json` | path (file) | release binary | host-only |
| 32 | owasp-dep-scan | adopt | heavyweight; offline profile only; opt-in | `dep-scan-json` | path | Python | host-only |
| 36 | cdxgen | adopt | overlaps syft; second BOM source, opt-in | code plugin (BOM) | path | Node | host-only |
| 37 | cosign | adopt | local-image path mode only (registry mode deferred); public key as a PATH from the `COSIGN_PUBLIC_KEY` env NAME, never a key value or an arg | code plugin (JSON) | path | release binary | host-only |
| 39 | kubeconform | adopt | bundled local schema directory to stay offline | `kubeconform-json` | path | release binary | host-only |
| 40 | kube-score | adopt | overlap with kube-linter (38, blocked): adopt the unblocked one | shared `sarif` | path | release binary | host-only |
| 41 | tflint | adopt | --init is never run automatically; BUSL-1.1 component recorded | shared `sarif` | path | release binary | host-only |
| 42 | conftest | adopt | bundled default Rego policy; operator ownership documented | `conftest-json` | path | release binary | host-only |
| 43 | kics | shipped | delivered by main's expansion | `kics-json` | path | release binary | n/a |
| 44 | ansible-lint | adopt | ansible runtime; GPL-3.0-or-later opt-in; offline mode | shared `sarif` | path | Python + ansible | host-only |
| 48 | katana | adopt | URL crawl; endpoint inventory is evidence plus one summary finding | `katana-jsonl` | url + active | release binary | host-only |
| 49 | httpx | shipped | delivered by main's expansion | `httpx-jsonl` | url | release binary | n/a |
| 50 | schemathesis | adopt | code plugin; spec path via `plugins.args`; examples phase only | code plugin (NDJSON) | url + active | Python | host-only |
| 51 | ffuf | adopt | bundled wordlist; rate flag | `ffuf-json` | url + active | release binary | host-only |
| 52 | gobuster | adopt | bundled wordlist; delay flag | `gobuster-json` | url + active | release binary | host-only |
| 53 | wafw00f | shipped | delivered by main's expansion | `wafw00f-json` | url | Python | n/a |
| 54 | nikto | shipped | delivered by main's expansion | `nikto-json` | url | Perl | n/a |
| 55 | testssl.sh | adopt | host:port; GPL-2.0; no DoS tests | `testssl-json` | host + active | bash + openssl | host-only |
| 56 | ssh-audit | shipped | delivered by main's expansion | `ssh-audit-json` | host | Python | n/a |
| 57 | humble | adopt | network GET of the URL target | `humble-json` | url + active | release binary | host-only |
| 58 | mdn-http-observatory | adopt | URL passive; Node binary install hint | `mdn-observatory-json` | url + active | Node | host-only |
| 60 | naabu | adopt | host/CIDR (Decision §1); connect scan only; rate flag | `naabu-jsonl` | host + active | release binary | host-only |
| 61 | lynis | defer | main excludes host-local audits (`docs/tools.md:305`); no structured report without a code plugin | code plugin (report) | host | bash | not adopted |
| 62 | OpenSCAP | adopt | host only; XML; datastream via `plugins.args` | `openscap-xml` | host | release binary | host-only |
| 65 | iptables-analyzer | adopt | AGPL-3.0 verified; opt-in | `iptables-json` | path (file) | release binary | host-only |
| 66 | checkdmarc | adopt | domain as a host target; DNS lookups | `checkdmarc-json` | host + active | Python | host-only |
| 70 | quark-engine | adopt | mobile capability; GPL-3.0 opt-in; APK file target | `quark-json` | path (file) | Python | host-only |
| 71 | yara | adopt | binary capability; bundled rules | `yara-json` | path (file) | release binary | host-only |
| 73 | capa | adopt | binary capability | `capa-json` | path (file) | Python | host-only |
| 74 | FLOSS | adopt | binary capability; extracted strings redacted into evidence only | `floss-json` | path (file) | Python | host-only |

### Wave 3 per-tool decisions (24 rows)

Every row is re-verified against its primary source. `keep` = still not adoptable, with the reason;
`promote` = adopted in this plan; `drop` = fails the licence screen outright. A verdict marked
`(check pending)` is settled by the batch H task named in the row's group, and a checked row records
`checked <date>: <SPDX licence> <release tag or reason>` in its reason cell.

| # | tool | licence | verdict | reason / what would change it |
|---|---|---|---|---|
| 9 | Flawfinder | GPL-2.0 (catalogue) | keep (check pending) | superseded by Cppcheck + semgrep; confirm licence and release in H1 |
| 10 | Sighthound | MIT | keep | young, no C/C++, SQL unparsed |
| 11 | OpenTaint | unverified | keep (check pending) | pre-1.0, AI-coupled rule authoring; H1 confirms licence and release |
| 12 | UAST-Grep | none | drop | no licence file at all: fails the OSI criterion |
| 13 | Nyx | GPL-3.0 | keep | pre-1.0 |
| 21 | leaktk | unverified | keep (check pending) | pre-1.0 JSONL API; H1 confirms release |
| 22 | git-pkgs/secrets | MIT | keep | 4 stars, repository identity unverified |
| 23 | go-public | Apache-2.0 | keep | 0 stars |
| 33 | capslock | BSD-3-Clause | keep | triage signal, not a finding |
| 34 | component-detection | MIT | keep | .NET SDK; overlaps syft |
| 35 | lockfile-lint | Apache-2.0 | keep | no pnpm lockfile support; JSON output unverified |
| 38 | kube-linter | Apache-2.0 (catalogue) | keep (check pending) | CVE-2026-33186; promote only on a fixed release, checked in H1 |
| 45 | tflint-ruleset-aws | MPL-2.0 | keep (check pending) | release unverified (terraform-linters/tflint-ruleset-aws); H2 |
| 46 | tflint-ruleset-azurerm | unverified | keep (check pending) | licence and release unverified (terraform-linters/tflint-ruleset-azurerm); H2 |
| 47 | tflint-ruleset-google | unverified | keep (check pending) | licence and release unverified (terraform-linters/tflint-ruleset-google); H2 |
| 59 | sslyze | AGPL-3.0 | keep (check pending) | release unverified; AGPL opt-in if verified in H2 |
| 63 | sshlint | unverified | keep (check pending) | v0.1.0; H3 confirms maintenance |
| 64 | sshd linters | MIT | keep (check pending) | immature; H3 picks one maintained linter |
| 67 | seclens | Apache-2.0 | keep (check pending) | no release; H3 confirms |
| 68 | rustscan | GPL-3.0 | keep | delegates to nmap XML, and nmap is non-OSI rejected |
| 69 | MobSF | GPL-3.0 | keep | REST server needing a URL and key: Phase 3 credentialed design |
| 72 | yara-x | BSD-3-Clause | promote | native JSON YARA engine; adopted in F1 beside yara |
| 75 | binwalk | MIT | keep (check pending) | stale ~2 years; H4 checks the last release |
| 76 | ipsw | MIT | keep (check pending) | macOS-oriented and large (blacktop/ipsw); H4 checks release and platform |

Counts: 1 promoted, 1 dropped, 22 kept.

Promotion ledger (H5 updates it; each entry is catalogue id=plugin id): `PROMOTED: 72=yara-x`.

## Open questions

1. **Exact argv spellings and JSON shapes for the new adapters.** Unverified: the catalogue records
   output format but not every flag (`specs/tool-expansion/tool-catalogue.md:172-177`), and main's
   plan resolves the same uncertainty by capturing the tool's own help in each adapter task
   (`docs/openscan-pentest-expansion-plan.md:71-73`). What would settle it: the captured fixture in
   the task's test file. A task whose binary is absent records the exact blocker in its TASKS row
   and never hand-writes a fixture.
2. **How large kubeconform's pinned schema set is.** Unverified here. What would settle it: the
   `du -sb` assertion in G2, with the tree pruned to core, apps, batch, networking, rbac and
   policy for one Kubernetes minor and capped at 8 MiB.
3. **Which runtimes the work host has** (JDK 21, Rust, Python, Node, bash + openssl, Perl). Unverified
   here; it changes only how many integration tests run, because they skip when the binary is
   absent. What would settle it: `node src/cli.ts doctor --json` at the start of each runtime
   batch.
4. **Whether any pending Wave 3 check promotes a row.** Unverified: 9, 11, 21, 38, 45, 46, 47, 59,
   63, 64, 67, 75 and 76 still need their licence/release/health check. What would settle it: the
   batch H tasks, each with the two `gh api` calls recorded in the Wave 3 table's row group.

## File-by-file change list

Core contract (modified):

- `src/core/plugin.ts:4` (two `Capability` values), `src/core/plugin.ts:34-64` (the `ParserId`
  union, one member per new parser id) and `src/core/plugin.ts:67` (the `CommandSpec` placeholder
  comment now lists target, host, workDir, evidenceDir and pluginDir).
- `src/core/schema.ts:12-20` (`CapabilitySchema`), `src/core/schema.ts:23-29` (`HostSchema` CIDR
  suffix) and `src/core/schema.ts:29-60` (`ParserIdSchema`, the same members).
- `src/core/report/asvs.ts` (two `CAPABILITY_CHAPTERS` entries).
- `src/core/target.ts:41-69` (CIDR network address and loopback rule in `assertTargetAllowed`).
- `src/core/runner.ts:88-130` (`preflightPathTarget` accepts a regular file) and
  `src/core/runner.ts:419-426` (the pluginDir placeholder).
- `src/core/parsers/index.ts:79` (the `PARSERS` map, 21 registrations) and
  `src/core/parsers/index.test.ts:5-17` (extended in C1 so every `ParserIdSchema` option is
  registered).
- `scripts/build.mjs:32-45` (copy each plugin's `assets/` subtree beside its manifest) and
  `src/release/pack-check.ts:85-95` (require every bundled asset in the tarball, derived from the
  plugin dirs, plus the 6 new code-plugin entries: syft, cdxgen, schemathesis, cosign, spotbugs, kube-score).
- `src/core/tools.test.ts:92-93` (the count, 39 → 71 by batch F).
- `tsconfig.build.json` (6 code-plugin entries).

New parser files and their tests under `src/core/parsers/` (21 ids):
`src/core/parsers/betterleaks.ts`, `src/core/parsers/betterleaks.test.ts`,
`src/core/parsers/patty.ts`, `src/core/parsers/patty.test.ts`,
`src/core/parsers/cargo-audit.ts`, `src/core/parsers/cargo-audit.test.ts`,
`src/core/parsers/cyclonedx.ts`, `src/core/parsers/cyclonedx.test.ts`,
`src/core/parsers/dep-scan.ts`, `src/core/parsers/dep-scan.test.ts`,
`src/core/parsers/kubeconform.ts`, `src/core/parsers/kubeconform.test.ts`,
`src/core/parsers/conftest.ts`, `src/core/parsers/conftest.test.ts`,
`src/core/parsers/katana.ts`, `src/core/parsers/katana.test.ts`,
`src/core/parsers/ffuf.ts`, `src/core/parsers/ffuf.test.ts`,
`src/core/parsers/gobuster.ts`, `src/core/parsers/gobuster.test.ts`,
`src/core/parsers/testssl.ts`, `src/core/parsers/testssl.test.ts`,
`src/core/parsers/humble.ts`, `src/core/parsers/humble.test.ts`,
`src/core/parsers/mdn-observatory.ts`, `src/core/parsers/mdn-observatory.test.ts`,
`src/core/parsers/naabu.ts`, `src/core/parsers/naabu.test.ts`,
`src/core/parsers/openscap.ts`, `src/core/parsers/openscap.test.ts`,
`src/core/parsers/iptables.ts`, `src/core/parsers/iptables.test.ts`,
`src/core/parsers/checkdmarc.ts`, `src/core/parsers/checkdmarc.test.ts`,
`src/core/parsers/quark.ts`, `src/core/parsers/quark.test.ts`,
`src/core/parsers/yara.ts`, `src/core/parsers/yara.test.ts`,
`src/core/parsers/capa.ts`, `src/core/parsers/capa.test.ts`,
`src/core/parsers/floss.ts`, `src/core/parsers/floss.test.ts`.

New plugin files (32 directories; each has a manifest and a test, and the six code plugins also
have an entry module):

- Batch A: `plugins/opengrep/plugin.json`, `plugins/opengrep/index.test.ts`,
  `plugins/kubera/plugin.json`, `plugins/kubera/index.test.ts`,
  `plugins/spotbugs/plugin.json`, `plugins/spotbugs/index.ts`, `plugins/spotbugs/index.test.ts`,
  `plugins/kube-score/plugin.json`, `plugins/kube-score/index.ts`, `plugins/kube-score/index.test.ts`,
  `plugins/tflint/plugin.json`, `plugins/tflint/index.test.ts`,
  `plugins/ansible-lint/plugin.json`, `plugins/ansible-lint/index.test.ts`.
- Batch B: `plugins/betterleaks/plugin.json`, `plugins/betterleaks/index.test.ts`,
  `plugins/patty/plugin.json`, `plugins/patty/index.test.ts`,
  `plugins/cargo-audit/plugin.json`, `plugins/cargo-audit/index.test.ts`,
  `plugins/owasp-dep-scan/plugin.json`, `plugins/owasp-dep-scan/index.test.ts`,
  `plugins/syft/plugin.json`, `plugins/syft/index.ts`, `plugins/syft/index.test.ts`,
  `plugins/cdxgen/plugin.json`, `plugins/cdxgen/index.ts`, `plugins/cdxgen/index.test.ts`,
  `plugins/cyclonedx-cli/plugin.json`, `plugins/cyclonedx-cli/index.test.ts`.
- Batch G: `plugins/kubeconform/plugin.json`, `plugins/kubeconform/index.test.ts`,
  `plugins/conftest/plugin.json`, `plugins/conftest/index.test.ts`.
- Batch D: `plugins/katana/plugin.json`, `plugins/katana/index.test.ts`,
  `plugins/humble/plugin.json`, `plugins/humble/index.test.ts`,
  `plugins/mdn-http-observatory/plugin.json`, `plugins/mdn-http-observatory/index.test.ts`,
  `plugins/gobuster/plugin.json`, `plugins/gobuster/index.test.ts`,
  `plugins/ffuf/plugin.json`, `plugins/ffuf/index.test.ts`,
  `plugins/schemathesis/plugin.json`, `plugins/schemathesis/index.ts`,
  `plugins/schemathesis/index.test.ts`.
- Batch E: `plugins/testssl/plugin.json`, `plugins/testssl/index.test.ts`,
  `plugins/naabu/plugin.json`, `plugins/naabu/index.test.ts`,
  `plugins/checkdmarc/plugin.json`, `plugins/checkdmarc/index.test.ts`,
  `plugins/openscap/plugin.json`, `plugins/openscap/index.test.ts`,
  `plugins/iptables-analyzer/plugin.json`, `plugins/iptables-analyzer/index.test.ts`,
  `plugins/cosign/plugin.json`, `plugins/cosign/index.ts`, `plugins/cosign/index.test.ts`.
- Batch F: `plugins/yara/plugin.json`, `plugins/yara/index.test.ts`,
  `plugins/yara-x/plugin.json`, `plugins/yara-x/index.test.ts`,
  `plugins/capa/plugin.json`, `plugins/capa/index.test.ts`,
  `plugins/floss/plugin.json`, `plugins/floss/index.test.ts`,
  `plugins/quark-engine/plugin.json`, `plugins/quark-engine/index.test.ts`.

New asset files and the provenance control:

- `plugins/ffuf/assets/params.txt`, `plugins/ffuf/assets/PROVENANCE.md`
- `plugins/gobuster/assets/dirs.txt`, `plugins/gobuster/assets/PROVENANCE.md`
- `plugins/kubeconform/assets/schemas/VERSION`, `plugins/kubeconform/assets/schemas/PROVENANCE.md`
- `plugins/conftest/assets/policy/README.md`
- `plugins/yara/assets/rules/openscan-base.yar`, `plugins/yara/assets/rules/PROVENANCE.md`
- `src/core/plugin-assets.test.ts`

Docs and records (modified): `docs/tools.md`, `README.md`, `AGENTS.md`, `docs/plugins.md`,
`docs/owasp-asvs.md`, `docs/index.html`, `docs/llms.txt`, `docs/_config.yml`,
`docs/sarif-report.md`, `docs/owasp-top10-2025.md`,
`docs/guides/Ascent_Partners_Open_Source_Cyber_Security_Guide.md`,
`THIRD-PARTY-NOTICES.md`, `CHANGELOG.md`, `TASKS.md`, `scripts/container-smoke.sh` and
`specs/tool-expansion/wave2-3-plan.md` itself (the batch H verdict updates).

Explicitly unchanged: `openscan.config.json`, `src/core/presets.ts`, `Dockerfile`,
`container/versions.json`, `docker/smoke-config.json`, `src/docs-site.ts`, `package.json`
(no new dependency), `src/docs-pages.ts` (no new docs page).

## Test plan

Tool-first per adapter, as in Wave 1 (`specs/tool-expansion/wave1-plan.md`): capture the real output
on a tiny fixture → write a failing test with the captured fixture inline → implement the
parser/manifest/plugin → run the test.

Per-mode proof:

- **Contract (C1-C5):** `src/core/schema.test.ts` accepts `binary` and `mobile` and a CIDR host,
  and rejects an unknown capability and a malformed CIDR; `src/core/report/asvs.test.ts` asserts the
  two new `CAPABILITY_CHAPTERS` keys; `src/core/config.test.ts` proves a loopback CIDR is accepted,
  a remote CIDR is refused without --allow-remote and accepted with it; `src/core/runner.test.ts`
  proves `{pluginDir}` is substituted exactly once (a target containing the literal text is not
  re-expanded) and that a regular-file path target passes preflight while a hostile basename still
  fails.
- **Parser units:** fixture → expected rule/severity/file/line; a malformed document throws a fixed
  string; the depth cap applies through `parseOutput`.
- **Manifest units** (shape `plugins/gitleaks/index.test.ts`): valid `PluginManifestSchema` parse,
  expected id/kind/binaries/links/licence, `withTargetSeparator(argv)` after substitution equals the
  intended argv, the rate flag present for live tools, no shell metacharacter, and one parser
  fixture through `parseOutput`. A skipped-when-absent integration test pins the version.
- **Redaction proofs:** FLOSS, patty, Kubera and Betterleaks fixtures carry a synthetic token and
  assert `JSON.stringify(findings)` does not contain it; parsers never interpolate raw output into
  thrown errors.
- **Safety proofs:** every new live adapter asserts capability `dast`, that the CLI skips it without
  --allow-active (`src/cli.ts:171-181`), and that a non-loopback host is refused without
  --allow-remote (`src/core/target.ts:45-57`).
- **Host/CIDR:** `src/core/schema.test.ts` and `src/core/config.test.ts` cover the CIDR suffix and
  the loopback rule; `plugins/naabu/index.test.ts` pins -scan-type c and -rate 100.
- **Assets:** `src/core/plugin-assets.test.ts` re-hashes every file a provenance record names; G2
  asserts the schema directory is at most 8 MiB.
- **Docs:** `src/docs-pages.test.ts`, `src/docs-site.test.ts`, `node scripts/check-marketing-claims.mjs`.

Invariant → proof:

| must-never | proof |
|---|---|
| Secret or extracted string in a finding | FLOSS/patty/Kubera/Betterleaks fixtures assert the synthetic token is absent from serialized findings |
| Raw tool output in findings or trace | parsers copy only rule/severity/message/file/line; raw stays in evidence |
| Traffic without consent | capability `dast` keeps --allow-active (`src/cli.ts:171-181`); --allow-remote keeps scope (`src/core/target.ts:45-57`); rate flag asserted |
| A tool installed by OpenScan | every manifest has `install.hint`; no spawn in adapter code; the unavailable path is untouched (`src/core/runner.ts:373-382`) |
| A shell | argv arrays only; code plugins call `ctx.exec` with arrays |
| Invented output schema | fixture captured from the real tool in each task (Open question 1) |
| Code-plugin entry missing from the build | each code plugin adds its `tsconfig.build.json` include and `pack-check` entry |
| Count drift | each batch close-out updates `src/core/tools.test.ts:92-93`; I2 sweeps the prose |
| Container silently changed | `Dockerfile`, `container/versions.json` and the smoke config untouched; I5 derives the doctor count and asserts the smoke config still lists 16 |

## Verification commands

1. `pnpm test` — every unit/manifest/parser suite, including the new plugin tests and the count test.
2. `pnpm typecheck` — strict TypeScript over src, plugins and templates, no any.
3. `pnpm --filter owasp-lab test` — the 21 lab contract tests are unchanged.
4. `pnpm test:e2e` — the offline release check stays on the lab plugin.
5. `pnpm run check:pack` — every new manifest and every compiled code-plugin entry is in the tarball.
6. `pnpm run check:versions` — the container versions contract is unchanged.
7. `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts` — docs page set, fence map, landing content and budgets.
8. `node scripts/check-marketing-claims.mjs` — no prohibited claim in the new prose.
9. `python3 ~/.config/opencode/bin/plan-gate.py specs/tool-expansion/wave2-3-plan.md` — this plan's citations resolve and the seven sections are present.
10. `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete` — work package 20 rows are closed except the operator-owned post-merge row.
11. `reviewer` over the review packet, and `security` over every new `plugins/*/plugin.json`, `plugins/*/index.ts`, `src/core/parsers/*.ts`, `src/core/target.ts` and the asset provenance files.

## Risks and rollback

- **Unintended network traffic.** Mitigated by main's --allow-active/--allow-remote model plus the per-adapter rate caps in Decision §3. Residual: a tool ignores its own rate flag; the timeout and the scope gate bound it.
- **Enum ripples.** Two capability values touch the schema, the ASVS record and every exhaustive switch; one contract batch with compile errors as the guide.
- **A path target that is a file weakens the directory walk.** The relaxation keeps the leading-dash rejection and the realpath rule and refuses anything that is neither a regular file nor a directory.
- **CIDR widens the host model.** The loopback rule is extended with 127.0.0.0/8 and ::1/128 only, and every other CIDR needs --allow-remote; tests pin both sides.
- **Bundled asset bloat.** The schema tree is capped at 8 MiB with a pinned version; wordlists are hash-pinned; nothing enters the container.
- **Invented schemas.** Fixture-first rule (Open question 1); an absent binary is a recorded blocker, never a guessed parser.
- **Copyleft exposure.** Opt-in only, SPDX in `links.license`, notices rows, no preset or default.
- **Count drift across many surfaces.** Each batch close-out keeps the count test true; I1-I3 sweep the prose; I7 is the full gate.
- **Landing-page byte budget.** `docs/index.html` is near its budget (`src/docs-site.ts:16`), so the landing page stays a curated subset: `TOOL_IDS` (`src/docs-site.ts:20-59`) is unchanged, I2 only updates its prose, and the validator's requirement that every listed id appears is unchanged.

Rollback: purely additive. Every batch is its own commit; `git revert` of a batch restores the
previous plugin tree, parser registrations, assets and counts. Nothing migrates or deploys, and the
only generated files are under `.openscan/` (gitignored).

## Tasks

The close-out tasks are chained (A5 → B5 → C5 → G5 → D5 → E4 → F4): each batch's plugin count is the fixed-order total, so a batch is green only after the batch before it. Every parser task also edits the three contract points named in its parenthetical.

### Batch A · path-only adapters on an existing parser, no enum change (6 tools)

1. **A1 · Opengrep and kube-score adapters (shared sarif).** Capture each tool's help and one SARIF run on a tiny fixture; write `plugins/opengrep/plugin.json`, `plugins/opengrep/index.test.ts`, `plugins/kube-score/plugin.json`, `plugins/kube-score/index.ts`, `plugins/kube-score/index.test.ts`. Opengrep is opt-in with LGPL-2.1 in `links.license`; the semgrep overlap is documented. Kube-score takes rendered YAML only.
   blocked by: none
   verify: `pnpm exec vitest run plugins/opengrep plugins/kube-score`
2. **A2 · Kubera adapter (shared sarif).** Capture its SARIF report; `plugins/kubera/plugin.json` runs without a token (conversation scanning documented as deferred); one test each. guarddog is deferred (row 26).
   blocked by: none
   verify: `pnpm exec vitest run plugins/kubera`
3. **A3 · SpotBugs + FSB and ansible-lint adapters (shared sarif).** Write `plugins/spotbugs/plugin.json`, `plugins/spotbugs/index.ts` (the code-plugin entry: detects compiled classes and emits one info finding when none exist; add its `tsconfig.build.json` and `src/release/pack-check.ts` entries), `plugins/spotbugs/index.test.ts`, `plugins/ansible-lint/plugin.json` and `plugins/ansible-lint/index.test.ts`. SpotBugs is LGPL-2.1/3.0 recorded; ansible-lint runs offline with GPL-3.0-or-later recorded.
   blocked by: none
   verify: `pnpm exec vitest run plugins/spotbugs plugins/ansible-lint`
4. **A4 · tflint adapter.** tflint runs with the sarif format and never runs --init. Joern is deferred (row 2).
   blocked by: none
   verify: `pnpm exec vitest run plugins/tflint`
5. **A5 · Batch A close-out.** Update `src/core/tools.test.ts:92-93` to 45 (joern and guarddog deferred).
   blocked by: A1, A2, A3, A4
   verify: `pnpm test && pnpm typecheck`

### Batch B · path-only adapters with new parsers and the BOM contract (7 tools)

6. **B1 · Betterleaks and patty adapters and parsers.** Capture both JSON reports; write `src/core/parsers/betterleaks.ts`, `src/core/parsers/patty.ts`, their tests, register both in `src/core/parsers/index.ts`, then `plugins/betterleaks/plugin.json` (pin v1.x, redaction assertion) and `plugins/patty/plugin.json` (optional `GITHUB_TOKEN` env name). Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/parsers/betterleaks.test.ts src/core/parsers/patty.test.ts plugins/betterleaks plugins/patty`
7. **B2 · cargo-audit and owasp-dep-scan adapters and parsers.** Capture `cargo audit --json` and the offline dep-scan JSON; write `src/core/parsers/cargo-audit.ts`, `src/core/parsers/dep-scan.ts`, their tests, register both, then the two manifests (opt-in, network notes). Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
   blocked by: none
   verify: `pnpm exec vitest run src/core/parsers/cargo-audit.test.ts src/core/parsers/dep-scan.test.ts plugins/cargo-audit plugins/owasp-dep-scan`
8. **B3 · syft and cdxgen code plugins (BOM contract).** `plugins/syft/plugin.json`, `plugins/syft/index.ts`, `plugins/syft/index.test.ts`, then the same for cdxgen; each writes bom.cdx.json inside `ctx.evidenceDir` (0600) and returns one info finding; both entries go into `tsconfig.build.json` and `src/release/pack-check.ts`.
   blocked by: none
   verify: `pnpm exec vitest run plugins/syft plugins/cdxgen`
9. **B4 · cyclonedx-cli adapter and cyclonedx parser.** Consumes a saved BOM file (needs C4); write `src/core/parsers/cyclonedx.ts`, its test, register it, and `plugins/cyclonedx-cli/plugin.json` plus test. Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
   blocked by: B3, C4
   verify: `pnpm exec vitest run src/core/parsers/cyclonedx.test.ts plugins/cyclonedx-cli`
10. **B5 · Batch B close-out.** Update `src/core/tools.test.ts:92-93` to 52.
    blocked by: B1, B2, B3, B4, A5
    verify: `pnpm test && pnpm typecheck`

### Batch C · the contract: two capabilities, CIDR, pluginDir, file targets

11. **C1 · Capability binary and mobile.** Add failing cases in `src/core/schema.test.ts`, extend `src/core/plugin.ts:4` and `src/core/schema.ts:12-20`, add the two entries to `src/core/report/asvs.ts` and assert them in `src/core/report/asvs.test.ts`. It also extends `src/core/parsers/index.test.ts` (today only the vitest-json and unknown-id cases, `src/core/parsers/index.test.ts:5-17`) to assert every `ParserIdSchema` option is registered (`parserAvailable`, `src/core/parsers/index.ts:120`).
    blocked by: none
    verify: `pnpm exec vitest run src/core/schema.test.ts src/core/report/asvs.test.ts src/core/parsers/index.test.ts && pnpm typecheck`
12. **C2 · CIDR host values.** Extend `HostSchema` (`src/core/schema.ts:23-29`) with an optional prefix and `assertTargetAllowed` (`src/core/target.ts:41-69`) with the network-address and loopback rules; cover accept/reject in `src/core/schema.test.ts` and `src/core/config.test.ts`.
    blocked by: C1
    verify: `pnpm exec vitest run src/core/schema.test.ts src/core/config.test.ts`
13. **C3 · pluginDir placeholder.** Correct the `CommandSpec` comment (`src/core/plugin.ts:67`), update the placeholder list and the mermaid substitute node at `docs/plugins.md:22` and `docs/plugins.md:38`, and add pluginDir to the placeholder map and regex (`src/core/runner.ts:419-426`); a `src/core/runner.test.ts` test named for pluginDir proves one substitution and no re-expansion.
    blocked by: C1
    verify: `pnpm exec vitest run src/core/runner.test.ts -t "pluginDir"`
14. **C4 · Regular-file path targets.** Relax `preflightPathTarget` (`src/core/runner.ts:88-130`) and test it in `src/core/runner.test.ts` under the name "file target".
    blocked by: C1
    verify: `pnpm exec vitest run src/core/runner.test.ts -t "file target"`
15. **C5 · Batch C close-out.** The full suite is green with no new plugin (the count stays 52).
    blocked by: C1, C2, C3, C4, B5
    verify: `pnpm test && pnpm typecheck`

### Batch G · bundled assets and the adapters that consume them (2 tools)

16. **G1 · Asset convention, wordlists, build copy and the provenance control.** Create `plugins/ffuf/assets/params.txt`, `plugins/ffuf/assets/PROVENANCE.md`, `plugins/gobuster/assets/dirs.txt`, `plugins/gobuster/assets/PROVENANCE.md` from SecLists (MIT); extend `scripts/build.mjs:32-45` to copy each plugin's `assets/` subtree and `src/release/pack-check.ts:85-95` to require every copied asset in the tarball (derived from the plugin dirs); add `src/core/plugin-assets.test.ts` that re-hashes every file a provenance record names.
    blocked by: C3
    verify: `pnpm exec vitest run src/core/plugin-assets.test.ts && pnpm run build && node -e "const fs=require('fs');for(const id of ['ffuf','gobuster'])if(fs.readdirSync('dist/plugins/'+id+'/assets').length===0)process.exit(1)"`
17. **G2 · kubeconform adapter and pinned schema directory.** Create `plugins/kubeconform/assets/schemas/VERSION`, `plugins/kubeconform/assets/schemas/PROVENANCE.md` and the pruned schema tree; write `src/core/parsers/kubeconform.ts`, its test, register it, and `plugins/kubeconform/plugin.json` with a `{pluginDir}` schema location and strict mode. Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: G1
    verify: `pnpm exec vitest run src/core/parsers/kubeconform.test.ts plugins/kubeconform && test "$(du -sb plugins/kubeconform/assets/schemas | cut -f1)" -le 8388608`
18. **G3 · conftest adapter and bundled policy directory.** Create `plugins/conftest/assets/policy/README.md` and the in-repo Rego policies; write `src/core/parsers/conftest.ts`, its test, register it, and `plugins/conftest/plugin.json` pointing at `{pluginDir}/assets/policy`. Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: G1
    verify: `pnpm exec vitest run src/core/parsers/conftest.test.ts plugins/conftest`
19. **G4 · YARA rules asset.** Create `plugins/yara/assets/rules/openscan-base.yar` and `plugins/yara/assets/rules/PROVENANCE.md` (in-repo MIT rules), consumed by F1.
    blocked by: G1
    verify: `pnpm exec vitest run src/core/plugin-assets.test.ts`
20. **G5 · Batch G close-out.** Update `src/core/tools.test.ts:92-93` to 54.
    blocked by: G2, G3, G4, C5
    verify: `pnpm test && pnpm typecheck`

### Batch D · URL tools behind allow-active (6 tools)

21. **D1 · katana and humble adapters and parsers.** Write `src/core/parsers/katana.ts` (endpoint inventory to evidence plus one summary finding), `src/core/parsers/humble.ts`, their tests, register both, and the two manifests with rate flags where the tool has one. Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C2
    verify: `pnpm exec vitest run src/core/parsers/katana.test.ts src/core/parsers/humble.test.ts plugins/katana plugins/humble`
22. **D2 · mdn-http-observatory and gobuster adapters and parsers.** Write `src/core/parsers/mdn-observatory.ts`, `src/core/parsers/gobuster.ts`, their tests, register both, and the two manifests (`plugins/gobuster/plugin.json` uses the G1 wordlist and a delay flag). Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: G1, C2
    verify: `pnpm exec vitest run src/core/parsers/mdn-observatory.test.ts src/core/parsers/gobuster.test.ts plugins/mdn-http-observatory plugins/gobuster`
23. **D3 · ffuf adapter and parser.** Write `src/core/parsers/ffuf.ts`, its test, register it, and `plugins/ffuf/plugin.json` using the G1 wordlist with a rate flag. Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: G1, C2
    verify: `pnpm exec vitest run src/core/parsers/ffuf.test.ts plugins/ffuf`
24. **D4 · schemathesis code plugin.** `plugins/schemathesis/plugin.json`, `plugins/schemathesis/index.ts` (spec path from `ctx.args`, NDJSON parsed in-process), `plugins/schemathesis/index.test.ts`, plus the `tsconfig.build.json` and `src/release/pack-check.ts` entries.
    blocked by: C2
    verify: `pnpm exec vitest run plugins/schemathesis`
25. **D5 · Batch D close-out.** Update `src/core/tools.test.ts:92-93` to 60.
    blocked by: D1, D2, D3, D4, G5
    verify: `pnpm test && pnpm typecheck`

### Batch E · host, domain and local-file tools (6 tools)

26. **E1 · testssl.sh and naabu adapters and parsers.** Write `src/core/parsers/testssl.ts`, `src/core/parsers/naabu.ts`, their tests, register both, and the two host manifests (testssl without DoS tests; naabu connect scan with -rate 100). Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C2
    verify: `pnpm exec vitest run src/core/parsers/testssl.test.ts src/core/parsers/naabu.test.ts plugins/testssl plugins/naabu`
27. **E2 · checkdmarc and OpenSCAP adapters and parsers.** Write `src/core/parsers/checkdmarc.ts`, `src/core/parsers/openscap.ts` (a bounded tag scanner, not a general XML parser), their tests, register both, and the two host manifests (OpenSCAP requires a datastream through `plugins.args`). Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C2
    verify: `pnpm exec vitest run src/core/parsers/checkdmarc.test.ts src/core/parsers/openscap.test.ts plugins/checkdmarc plugins/openscap`
28. **E3 · iptables-analyzer and cosign adapters.** Write `src/core/parsers/iptables.ts`, its test, register it, `plugins/iptables-analyzer/plugin.json` (AGPL-3.0, file target), and the cosign code plugin (`plugins/cosign/plugin.json`, `plugins/cosign/index.ts`, `plugins/cosign/index.test.ts`, local-image path mode, the public key read as a PATH from the `COSIGN_PUBLIC_KEY` env NAME - never a key value and never an arg, per `docs/plugins.md:64-65`) with its build entries. Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C2, C4
    verify: `pnpm exec vitest run src/core/parsers/iptables.test.ts plugins/iptables-analyzer plugins/cosign`
29. **E4 · Batch E close-out.** Update `src/core/tools.test.ts:92-93` to 66.
    blocked by: E1, E2, E3, D5
    verify: `pnpm test && pnpm typecheck`

### Batch F · binary and mobile tools (5 tools, including the promoted yara-x)

30. **F1 · yara and yara-x adapters (binary).** Write `src/core/parsers/yara.ts` handling both report shapes, its test, register it, and `plugins/yara/plugin.json` (rules from G4) and `plugins/yara-x/plugin.json` (the Wave 3 promotion, native JSON). Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C1, G4
    verify: `pnpm exec vitest run src/core/parsers/yara.test.ts plugins/yara plugins/yara-x`
31. **F2 · capa and FLOSS adapters and parsers.** Write `src/core/parsers/capa.ts`, `src/core/parsers/floss.ts` (strings kept in evidence only), their tests with a synthetic-token assertion, register both, and the two manifests. Contract edits for the new ids: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C1
    verify: `pnpm exec vitest run src/core/parsers/capa.test.ts src/core/parsers/floss.test.ts plugins/capa plugins/floss`
32. **F3 · quark-engine adapter and parser.** Write `src/core/parsers/quark.ts`, its test, register it, and `plugins/quark-engine/plugin.json` (mobile capability, GPL-3.0 recorded). Contract edits for the new id: `src/core/plugin.ts:34-64`, `src/core/schema.ts:29-60`, `src/core/parsers/index.ts:79`.
    blocked by: C1
    verify: `pnpm exec vitest run src/core/parsers/quark.test.ts plugins/quark-engine`
33. **F4 · Batch F close-out.** Update `src/core/tools.test.ts:92-93` to 71.
    blocked by: F1, F2, F3, E4
    verify: `pnpm test && pnpm typecheck`

### Batch H · Wave 3 re-verification and promotion

Each task runs the two primary-source calls for its rows (`gh api repos/<owner>/<repo>/license --jq .license.spdx_id` and `gh api repos/<owner>/<repo>/releases/latest --jq .tag_name`), rewrites the row's verdict in this file (removing `check pending`), and records the evidence. A promoted row is wired by H5.

34. **H1 · Verify rows 9, 11, 21 and 38.** Flawfinder licence, OpenTaint licence/release, leaktk release, and whether any kube-linter release fixes CVE-2026-33186.
    blocked by: none
    verify: `test -z "$(grep -E '^\| (9|11|21|38) \|.*pending' specs/tool-expansion/wave2-3-plan.md)" && test "$(grep -cE '^\| (9|11|21|38) \|.*checked [0-9]{4}-[0-9]{2}-[0-9]{2}:' specs/tool-expansion/wave2-3-plan.md)" -eq 4`
35. **H2 · Verify rows 45, 46, 47 and 59.** The tflint rulesets' licences and releases, and sslyze's real release tag.
    blocked by: none
    verify: `test -z "$(grep -E '^\| (45|46|47|59) \|.*pending' specs/tool-expansion/wave2-3-plan.md)" && test "$(grep -cE '^\| (45|46|47|59) \|.*checked [0-9]{4}-[0-9]{2}-[0-9]{2}:' specs/tool-expansion/wave2-3-plan.md)" -eq 4`
36. **H3 · Verify rows 63, 64 and 67.** sshlint maintenance, the maintained sshd linter, and seclens's release.
    blocked by: none
    verify: `test -z "$(grep -E '^\| (63|64|67) \|.*pending' specs/tool-expansion/wave2-3-plan.md)" && test "$(grep -cE '^\| (63|64|67) \|.*checked [0-9]{4}-[0-9]{2}-[0-9]{2}:' specs/tool-expansion/wave2-3-plan.md)" -eq 3`
37. **H4 · Verify rows 75 and 76.** binwalk's last release and ipsw's release/platform.
    blocked by: none
    verify: `test -z "$(grep -E '^\| (75|76) \|.*pending' specs/tool-expansion/wave2-3-plan.md)" && test "$(grep -cE '^\| (75|76) \|.*checked [0-9]{4}-[0-9]{2}-[0-9]{2}:' specs/tool-expansion/wave2-3-plan.md)" -eq 2`
38. **H5 · Promotion gate.** For every row that verified as adoptable, wire the adapter with the pattern of its nearest sibling task and add it to the promotion ledger in this file; for every row that failed, confirm its recorded reason matches the evidence. When it wires a row it first updates `src/core/tools.test.ts:92-93` and every recorded count (the Shapes line, the Wave 3 Counts line and I5's expected count) to the same new total, then runs the suite. No tool is wired whose licence or release is still unverified, and every ledger entry must name a real manifest.
    blocked by: H1, H2, H3, H4, F4
    verify: `node -e "const fs=require('fs');const t=fs.readFileSync('specs/tool-expansion/wave2-3-plan.md','utf8');const m=[...t.matchAll(/PROMOTED: (\d+)=([a-z0-9-]+)/g)];if(m.length===0)process.exit(1);for(const r of m)if(!fs.existsSync('plugins/'+r[2]+'/plugin.json')){console.error('no manifest for '+r[2]);process.exit(1)}" && pnpm test && pnpm typecheck && test -z "$(grep -E '^\| [0-9]+ \|.*pending' specs/tool-expansion/wave2-3-plan.md)"`
39. **H6 · Batch H close-out.** Confirm the Shapes line, the Wave 3 Counts line, I5's expected count and `src/core/tools.test.ts:92-93` all carry the same number after H5, and record the final promotion count in this file.
    blocked by: H5
    verify: `pnpm test && pnpm typecheck`

### Batch I · docs, counts, container record, TASKS and close-out

40. **I1 · docs/tools.md.** Add one row per new adapter (`docs/tools.md:16-56`), update the H1 and description (`docs/tools.md:3-6`), the pie (`docs/tools.md:58-63`; default-enabled stays 8 and opt-in is command adapters minus 8), the why-not-default list (`docs/tools.md:311-325`) and the network notes (`docs/tools.md:327-337`); move testssl.sh and naabu out of the deferred row (`docs/tools.md:308`) and keep Lynis/MobSF there with their reasons (`docs/tools.md:305`, `docs/tools.md:309`).
    blocked by: F4, H6
    verify: `pnpm exec vitest run src/docs-pages.test.ts src/docs-site.test.ts`
41. **I2 · Count sweep.** Update every surface that states the adapter count: `README.md`, `AGENTS.md`, `docs/plugins.md:24-27` (parser ids), `docs/owasp-asvs.md:68-75` (one row per new capability), `docs/index.html`, `docs/llms.txt`, `docs/_config.yml`, `docs/sarif-report.md`, `docs/owasp-top10-2025.md` and the guide sentence; the landing page stays a curated subset (Decision §7), so its prose says so while `TOOL_IDS` (`src/docs-site.ts:20-59`) is unchanged, and every edit stays inside the landing-page budget (`src/docs-site.ts:16`).
    blocked by: I1
    verify: `pnpm exec vitest run src/docs-site.test.ts && node scripts/check-marketing-claims.mjs`
42. **I3 · THIRD-PARTY-NOTICES.** One row per new tool with homepage and SPDX, the copyleft notes (Opengrep, SpotBugs + FSB, ansible-lint, testssl.sh, OpenSCAP, iptables-analyzer, tflint's BUSL component, quark-engine), and the bundled asset sources (SecLists MIT, kubernetes-json-schema Apache-2.0).
    blocked by: I1
    verify: `node -e "const n=require('fs').readFileSync('THIRD-PARTY-NOTICES.md','utf8');for(const s of ['opengrep','kubera','spotbugs','kube-score','tflint','ansible-lint','betterleaks','patty','cargo-audit','owasp-dep-scan','syft','cdxgen','cyclonedx','kubeconform','conftest','katana','humble','mdn-http-observatory','gobuster','ffuf','schemathesis','testssl','naabu','checkdmarc','openscap','iptables-analyzer','cosign','yara','yara-x','capa','floss','quark-engine','SecLists','kubernetes-json-schema'])if(!n.includes(s)){console.error(s);process.exit(1)}"`
43. **I4 · CHANGELOG.** Add entries under the existing Unreleased heading only.
    blocked by: I1
    verify: `node -e "const t=require('fs').readFileSync('CHANGELOG.md','utf8');if(t.split('## [Unreleased]').length!==2)process.exit(1);for(const s of ['yara-x','binary','mobile','CIDR'])if(!t.includes(s))process.exit(1)"`
44. **I5 · Container record and the derived doctor count.** No image change: `container/versions.json` and `docker/smoke-config.json` are untouched. Update `scripts/container-smoke.sh:49` and `scripts/container-smoke.sh:54` so the expected doctor row count is derived from the plugin manifests in the repo (the image carries them all, `Dockerfile:135`, `Dockerfile:161`) instead of the hardcoded 26; record `pnpm run test:container` as pending (no Docker daemon here) with the expected count 71.
    blocked by: I2
    verify: `pnpm run check:versions && node -e "const fs=require('fs');const t=fs.readFileSync('scripts/container-smoke.sh','utf8');if(t.includes('rows.length !== 26'))process.exit(1);if(!t.includes('plugin.json'))process.exit(1);const c=require('./docker/smoke-config.json');if(c.plugins.enable.length!==16)process.exit(1)"`
45. **I6 · TASKS.md work package 20.** Append a work package with exactly twelve rows: 20.1 batch A, 20.2 batch B, 20.3 batch C, 20.4 batch G, 20.5 batch D, 20.6 batch E, 20.7 batch F, 20.8 batch H, 20.9 batch I, 20.10 the full verification gate, 20.11 the review and security gates, 20.12 the operator-owned post-merge row (awaiting you). `TASKS.md` currently ends at work package 18 (`TASKS.md:216`), and 19.x belongs to the Wave 1 and pentest plans, so 20.x is the next free number; use the legend at `TASKS.md:5`.
    blocked by: I3, I4, I5
    verify: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md && node -e "const t=require('fs').readFileSync('TASKS.md','utf8');if((t.match(/^\| 20\./gm)||[]).length!==12)process.exit(1)"`
46. **I7 · Full gate over the final bytes.** Run verification commands 1-10, then dispatch reviewer and security over the review packet and record the verdicts in the work package's review row.
    blocked by: I6
    verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && pnpm test:e2e && pnpm run check:pack && pnpm run check:versions && node scripts/check-marketing-claims.mjs && python3 ~/.config/opencode/bin/plan-gate.py specs/tool-expansion/wave2-3-plan.md && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

## Research round 2026-12-17 — seven briefs, corrections to the batches above

Verified from upstream docs and source by seven parallel researchers. Where a row below differs
from the tool table above, this section wins.

### Batch A leftovers
- Joern stays deferred (confirmed): `joern-scan` has no findings JSON/SARIF export; --dump-to is query metadata and findings print as text.
- guarddog is adoptable after all: `guarddog pypi scan <dir|archive> --output-format json --no-sandbox` scans a local path (v3.2.0, Apache-2.0). Adopt in a later Batch A increment, documenting the Python + semgrep/yara runtime and the sandbox caveat; registry scans stay out.

### Batch B
- betterleaks: pin `--redact` in argv (the v2 report carries the secret at `findings[].match.value` otherwise) and decide v1 vs v2 before writing the parser (v2 is current; its envelope differs from v1).
- owasp-dep-scan: v7 CLI is `depscan scan <path> --format json` with `{"scans":[{...,"findings":[...]}]}`; v6 used a different invocation. Pin one major; v7 needs `depscan vdb download` once.
- cargo-audit: pass a lockfile with --file; without it the tool runs `cargo update --workspace`.
- cyclonedx-cli: a .NET tool; its JSON field names and exit codes are unverified, so capture a fixture first.
- syft/cdxgen stay code plugins (BOM written to evidence, one info finding).

### Batch D
- gobuster has no JSON output (`--format json` does not exist); its text `path (Status: n) [Size: n]` lines need a text parser, or drop gobuster.
- humble is a Python script (>=3.11) and its JSON is a file export (`-o json -of <file>`), not stdout; the parser reads the `"[n. ...]"` keyed object.
- katana writes JSONL to stdout; the endpoint is `request.url` (no top-level URL field).
- Exit-code tables for katana, humble, mdn-http-observatory, gobuster and ffuf are not documented upstream: capture them from a fixture.

### Batch E
- testssl.sh: `exclusive: true`, target last, --jsonfile-pretty to evidence; exit 0 only (no findings exit code) so parse the JSON for findings; --ids-friendly keeps scans non-intrusive.
- naabu: `-scan-type c -json -silent -rate 100 -top-ports 100` (connect scan needs no root).
- checkdmarc: JSON to stdout, no findings exit code; read `*.valid` and `warnings`.
- OpenSCAP: XML/ARF only (`--results-arf <evidence file>`); exit 2 means a rule failed, so `findings: [0, 2]` with `fatal: [1]`; it audits the local host, datastream via `plugins.args`.
- iptables-analyzer: AGPL-3.0; `--json`; exit 2 only with `--fail-on`/--min-grade; saved rules file as the path target.
- cosign: `--local-image <dir>` (path target) with the public key path from the `COSIGN_PUBLIC_KEY` env NAME; the exit code is the finding, so a non-zero exit is a finding, not a fatal.
- No new target kind is needed for these six.

### Batch F
- yara has no JSON output at all (text lines only); either write a text parser for rule + file or drop yara in favour of yara-x (`-o json`, stable `{version, matches[]}`).
- capa: `-j` JSON with embedded rules by default; the parser must drop `Match.captures`/`meta.argv`.
- FLOSS: `-j` JSON; `strings.*` are decoded plaintext and must stay in evidence only.
- quark-engine: `-o <file>` writes the JSON report (no stdout JSON) and rules are not bundled (`freshquark`), an operator-run asset decision; GPL-3.0 opt-in.
- Do not pass string-printing flags (`-s`) for yara/yara-x; add synthetic-token assertions to the yara, yara-x and capa parser tests as well as FLOSS.

### Batch G
- kubeconform: `-output json` (no SARIF) with `-schema-location <pluginDir>/assets/schemas` to stay offline; schemas from kubernetes-json-schema (licence unverified, prune to a size budget).
- conftest: `-o json` or `-o sarif` over `-p <pluginDir>/assets/policy`; exit 1 on failures.

### Batch H (Wave 3)
- 0 promote, 24 keep. Rows 45-47, 59, 63-67, 69, 72, 75, 76 now have verified licences; kube-linter (38) stays blocked on a fixed release for CVE-2026-33186; sshlint (63) stays blocked on maintenance; UAST-Grep (12) has no licence.
