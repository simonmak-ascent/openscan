---
layout: default
title: OpenScan architecture
description: "OpenScan architecture: plugin pipeline, trace checkpoints, trust model, report formats and severity/relevance rules."
---
# OpenScan architecture

## Pipeline

```mermaid
flowchart LR
  CLI["src/cli.ts"] --> CFG["config.ts<br/>openscan.config.json"]
  CLI --> DOC["doctor.ts<br/>availability · version · hint"]
  CFG --> REG["registry.ts<br/>discover · validate · availability"]
  DOC --> REG
  REG --> RUN["runner.ts<br/>timeout · env allowlist · caps"]
  RUN --> CMD["command adapter<br/>plugin.json argv + parser"]
  RUN --> CODE["code plugin<br/>index.ts run(ctx)"]
  CMD --> TOOL["open-source tool"]
  CODE --> TOOL
  TOOL --> PARSE["parsers/*.ts<br/>raw output → RawFinding"]
  PARSE --> NORM["findings.ts<br/>severity · CWE→OWASP · fingerprints"]
  NORM --> DEDUPE["dedupe<br/>per plugin"]
  DEDUPE --> RELEV["relevance.ts<br/>severity → confidence → corroboration → fixable → new"]
  RELEV --> REPORT["report/{json,sarif,pdf}.ts"]
  DEDUPE --> STORE[".openscan/runs/&lt;runId&gt;/<br/>run.json · findings.json · trace.jsonl · evidence"]
  STORE --> WEB["src/web/server.ts<br/>127.0.0.1:3001 · read-only"]
  STORE --> TRACE["cli.ts trace &lt;runId&gt;"]
```

## Scan lifecycle

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant CLI as cli.ts
  participant CFG as config.ts
  participant REG as registry.ts
  participant TGT as target.ts
  participant RUN as runner.ts
  participant PLG as plugin
  participant PRS as parsers
  participant FND as findings.ts
  participant RPT as report + store

  User->>CLI: scan target --plugin --format --fail-on
  CLI->>CFG: load openscan.config.json with Zod
  CFG-->>CLI: pluginDirs · enable/disable · safety flags
  CLI->>TGT: load target descriptor and preflight
  alt target invalid or symlink escape
    TGT-->>CLI: error and exit 1
  else target valid
    CLI->>REG: discover and validate manifests
    CLI->>CLI: DAST guard: explicit request without --allow-active fails exit 1, implicit is skipped and traced
    CLI->>RUN: run selected plugins
    loop each plugin
      alt binary or entry unavailable
        RUN->>FND: plugin-unavailable (info, install.hint)
      else code plugin
        RUN->>PLG: run(ctx) in-process
        PLG-->>FND: RawFinding[]
      else command adapter
        RUN->>PLG: spawn argv (no shell)
        PLG-->>RUN: exit code plus capped stdout/stderr
        RUN->>PRS: parseOutput(parserId, stdout)
        PRS-->>FND: RawFinding[]
      end
      FND->>FND: normalise (baseline → newSinceBaseline) · fingerprint · dedupe
      RUN->>RPT: trace checkpoint in trace.jsonl
    end
    RUN-->>RPT: run.json + findings.json + evidence
    RPT->>RPT: relevance sort
    RPT-->>CLI: JSON / SARIF / PDF
    CLI-->>User: report and exit 0, 2 (--fail-on) or 1
  end
```

## Plugin preflight state machine

```mermaid
stateDiagram-v2
  [*] --> Discovered
  Discovered --> Validated: manifest passes Zod schema
  Discovered --> [*]: invalid manifest aborts discovery (RegistryError, exit 1)
  Validated --> Disabled: not enabled
  Validated --> Enabled: enabled in config or --plugin id
  Enabled --> Guarded: target kind and safety flags
  Guarded --> Skipped: implicit DAST without --allow-active
  Guarded --> [*]: explicit DAST request without --allow-active (CLI error, exit 1)
  Guarded --> Unavailable: binary or code entry absent
  Guarded --> Runnable: guard passes
  Unavailable --> [*]: plugin-unavailable finding with install.hint
  Skipped --> [*]: traced skip, process never starts
  Runnable --> Parsed: command adapter exit code is a findings exit
  Runnable --> Normalised: code plugin returns RawFinding[] directly
  Runnable --> Failed: unexpected exit, timeout, abort or throw
  Parsed --> [*]: RawFinding[] to normalise
  Normalised --> [*]: RawFinding[] to normalise
  Parsed --> Failed: parser throws (plugin-parse-error)
  Failed --> [*]: plugin-error, plugin-timeout, plugin-aborted or plugin-parse-error finding
```

## Trust boundaries

```mermaid
flowchart TB
  subgraph LOCAL["Trusted local core — runs as your user"]
    CLI["CLI + config"]
    CORE["registry · runner · parsers · findings"]
    PLUG["Reviewed plugins<br/>command adapters + code plugins"]
  end
  subgraph BOUNDED["Bounded inputs and processes"]
    TOOL["Tool child process<br/>argv array · no shell<br/>allowlisted env · caps · timeout"]
    RAW["Captured stdout/stderr<br/>10 MiB / 1 MiB · JSON depth 64"]
    TARGET["Target tree or URL<br/>symlink-escape + hostile-name preflight"]
    UI["Loopback UI/API<br/>127.0.0.1:3001 · read-only<br/>x-openscan-request: 1"]
  end
  subgraph DURABLE["Private run artefacts"]
    STORE[".openscan/runs/runId<br/>0700 dirs · 0600 evidence<br/>O_EXCL / O_NOFOLLOW"]
  end
  CLI --> CORE
  CORE --> PLUG
  PLUG --> TOOL
  TOOL --> RAW
  RAW --> CORE
  TARGET --> CORE
  UI --> CORE
  CORE --> STORE
```

## Trace checkpoints

Every run writes `trace.jsonl` (mode 0600, one JSON object per line, strings capped at 500
characters, no raw tool output). The checkpoints are the same for every plugin:

```mermaid
sequenceDiagram
  participant R as runner
  participant T as trace.jsonl
  participant P as plugin
  R->>T: run-start (target, plugins)
  R->>T: plugin-start (kind)
  R->>T: preflight (state, binaries)
  alt binary or entry missing
    R->>T: plugin-unavailable (hint)
  else available
    R->>P: exec (argv, timeout, env allowlist)
    P-->>R: exit code, stdout, stderr
    R->>T: exec (code, timedOut, truncated, durationMs)
    R->>T: parse (parser, findings, limit?)
    P-->>T: plugin-checkpoint (name: plugin:<event>, via ctx.trace)
    R->>T: normalise (raw, normalised)
    R->>T: dedupe (before, after)
  end
  R->>T: report (format) per requested format
  R->>T: run-end (findings, durationMs)
```

`cli.ts trace <runId>` prints `seq | at | event | plugin | summary`; the local UI renders the same
events as a run timeline. The PDF's **What was not checked** section is derived from
`plugin-unavailable`, `exec.timedOut`, `exec.truncated` and `parse.limit`.

## Trust model

- No auto-install, ever: a missing binary produces one `plugin-unavailable` finding quoting
  `install.hint`; no process is spawned.
- Command adapters spawn argv arrays with no shell; the environment is an allowlist (`PATH`, `HOME`,
  `LANG`, `TMPDIR`, manifest `env` names, `OPENSCAN_*` paths); output is capped (10 MiB stdout,
  1 MiB stderr); a timeout kills the process group.
- Target preflight rejects a hostile leading-dash target name, symlinks that resolve outside the
  target root (inside `node_modules`, only links into the target's own ancestor pnpm workspace
  store are allowed), a tree too large to preflight (fail closed), and skips only `.git` metadata.
- Parsers reject JSON nested deeper than 64 levels. Evidence files are written with `O_EXCL` /
  `O_NOFOLLOW` at mode 0600 through a file descriptor.
- Code plugins are TypeScript in-process: trusted code, **not a sandbox**. Node's permission model is
  explicitly not a sandbox either.
- The local web server binds `127.0.0.1`, is read-only, requires `x-openscan-request: 1` plus a
  loopback `Host` and same-origin `Origin`/`Sec-Fetch-Site`, and sets CSP `object-src 'none'` and
  `X-Content-Type-Options: nosniff` on every response.
- Consent is the `--allow-active` / `--allow-remote` flags AND, when a record is supplied, an
  in-scope authorization record (`--authorization <file>`): a record can only narrow a run. Host,
  port, initial path and the validity window are enforced when a plugin starts (not mid-run);
  methods and rate are recorded only.

## Authorization scope

`scan --authorization <file>` loads a strict JSON record (`src/core/scope.ts`): `owner`,
`engagement`, optional `contact` and `note`, `hosts[]` (exact host, `*.suffix` wildcard, IP or CIDR,
each with optional `ports`, `pathPrefixes`, `methods`), optional `rate`, exactly one of `window` or
`expiresAt`, and optional `evidence {ref, sha256?}`. It never replaces `--allow-active` /
`--allow-remote`: the CLI refuses an out-of-scope target before any run directory exists, and the
runner re-checks before every spawn (a `scope-refused` outcome, trace event and finding). Loopback
targets are exempt. The decision summary is written to run.json as `scope.authorization` (outcome,
hosts, union of entry fields, the record's SHA-256 and `evaluatedAt`) beside the existing
`--scope-note` / `--scope-owner` fields. There is no signature: the record is a *recorded*
authorisation, not a verified one, because no local trust anchor exists. Methods and rate are
recorded, not enforced: the runner cannot see or throttle requests inside an external tool.

## Triage policy

`triage.suppress` in `openscan.config.json` records findings an operator has accepted, so they leave the report and the `--fail-on` gate without leaving the run:

```json
{
  "triage": {
    "suppress": [
      { "rule": "javascript.express.security.audit.xss", "path": "test/**", "reason": "test fixture" },
      { "fingerprint": "<64-hex finding id>", "reason": "accepted risk, review 2027-01-31" }
    ]
  }
}
```

An entry needs a `fingerprint` (the finding's `id`) or a `rule`; `path` is an optional glob that narrows a rule (`*` within one segment, `**` across segments). Matching findings are excluded from the JSON, SARIF, PDF and web reports and from the exit code, and `summary.suppressed` counts them. The run store keeps every finding in `findings.json`, so this is a reporting decision, not deletion. Suppression only hides findings that exist: a plugin that did not run is still reported through its outcome. The raw run store, the trace and `ai explain` still see every finding.

## Diff scoping

`scan --changed-only <git-range>` keeps only findings inside the lines `git diff <range>` added, for a path target: a file-level finding survives when its file changed, a line finding only inside an added hunk. The range is one revision expression validated against a conservative charset (it can never be read as a flag), the tool's path is normalised against the target root before matching, and `summary.outsideDiff` counts what was left out. It is a review aid for a pull request, not a scope control: `--authorization` and the DAST consent flags still apply.

## Performance and the run deadline

`scan --max-duration <ms>` (or `scan.budgetMs`, 0 = off) arms one abort signal for the whole run: a
plugin that has not started after the deadline is refused without spawning, a running command
adapter is stopped and keeps the findings it already printed, and a code plugin keeps its existing
abort outcome (`plugin-aborted`, error). The deadline is decided once at run start and recorded in
run metadata; exit codes stay 0, 1 and 2.

Tool versions are probed once per binary per process (the memo lives for the process lifetime; an
injected probe is never cached), and the CLI builds the tool inventory once and shares it between
the run and the report. Command-adapter stdout and stderr stream into the per-plugin evidence files
as they arrive, under the same byte caps and truncation marker as before, so a timeout keeps what was
captured.

`report --targets` runs targets through a bounded pool (`--target-concurrency`, default 1) and
prunes run directories once after the pool drains, never while a sibling target is still writing.
The optional incremental cache (`scan.cache`, default off) is only consulted for path targets and
deterministic, non-DAST, non-exclusive, non-secret command adapters; its key covers the manifest
hash, tool version, argv, target content hash, scope flags, a settings digest and the OpenScan
version, and a hit writes the cached stdout to the evidence file without starting a process. Entries
never outlive the run store: every prune drops cache entries older than the oldest kept run, in a
single scan and at the deferred batch drain alike.

## What OpenScan adds

| tool | value OpenScan adds beyond the tool's own output |
|---|---|
| semgrep | CWE metadata normalised into one schema and mapped to OWASP Top 10:2025; registry-rule licence caveat shown |
| gitleaks | secret values redacted in findings (kept in raw evidence), repeats deduped by fingerprint |
| trivy | vulnerabilities, misconfigurations and secrets merged into one schema with fixed-version hints |
| osv-scanner | advisory severity on the shared scale, advisory ids as rules; parser does not extract CWE → unmapped |
| pnpm audit | runs inside the target workspace with no new binary, mapped to the shared severity scale |
| nuclei | DAST matches normalised behind an explicit `--allow-active` guard |
| bandit | Python SAST via `bandit-json`: severity, CWE ids, locations; source excerpts never copied |
| gosec | Go SAST reusing the shared `sarif` parser (`cwd: target`, `./...`) |
| njsscan | Node SAST via `njsscan-json`: rule-keyed maps flattened with CWE mapping |
| trufflehog | secrets via `trufflehog-jsonl`: raw value never in findings; `--no-verification --fail`, exit 183 |
| grype | dependencies/container via `grype-json`: severity scale, fixable and fixed-version remediation |
| checkov | IaC and secrets via `checkov-json`: failed checks flattened (object or array results) |
| hadolint | Dockerfile lint via `hadolint-json` in the target root (`cwd: target`) |
| zap-baseline | passive DAST via `zap-json`: string `riskcode`/`cweid` coerced, progress lines tolerated, behind `--allow-active` |
| zap-full | active DAST (opt-in) over the shared ZAP scan module, behind `--allow-active`, budget capped by `scan.codeTimeoutMs` |
| doctor | `openscan doctor [--json]`: availability, version and install hint for every catalogued tool; never installs or probes an absent binary |
| lab | the lab's exploit suite reported as OWASP-mapped findings with evidence |

## Deliberate non-goals

Four things a commercial peer offers that OpenScan does not, each a decision rather than an omission.

**A hosted policy and portfolio layer.** OpenScan is a local CLI with no server, account or upload: a report is a file you keep. There is no cross-team dashboard, central policy engine or shared triage database. The trade is deliberate: nothing leaves the machine, there is no service to trust, and the same binary works offline. Triage state and history are local (`triage.suppress` in the config, runs under `.openscan/runs`), not a multi-tenant service.

**A composite risk score.** Findings are ordered by a documented lexicographic key (severity → confidence → corroboration → fixable → new since baseline), not a 0-100 score. Tool-status findings (`plugin-*` rules and `scope-refused`) sort after every other finding regardless of severity. A composite would need weights that local data cannot defend (no EPSS/KEV feed, no asset criticality), and the project treats a made-up score as worse than an explicit order. Severity says how bad a finding is if exploited; it is not a risk score for your setup.

**Compliance mappings beyond OWASP Top 10:2025 and ASVS 5.0.** Peers ship PCI-DSS, ISO 27001 or HIPAA views. OpenScan maps only what it can source: CWE to OWASP Top 10:2025, and ASVS requirement ids from the vendored crosswalk that is labelled as derived. A finding with no mapping is counted as unmapped, never guessed. Adding a framework means adding its authoritative mapping, not a plausible table.

**Its own detection engine.** OpenScan orchestrates open-source tools through plugins and normalises their output; it does not implement its own static or dynamic analysis. The value is one schema, one run record and one report over many engines, and new detection arrives as a plugin rather than as core code.

Where a peer capability was a real gap rather than a choice, the local equivalent is now in the report: triage state, diff scoping, finding age and code flows.

## Report formats

| format | consumer | notes |
|---|---|---|
| JSON (`--format json`) | scripts, the UI | canonical: `runId`, `target`, `plugins`, `summary` (counts + headline/topActions + `changes`: baseline compared, new vs known + `suppressed`/`outsideDiff`), `tools[]`, `findings[]` sorted by relevance; a finding carries `firstSeen` from the oldest matching run in the store |
| SARIF 2.1.0 (`--format sarif`) | code scanning and SARIF consumers | `tool.driver.informationUri`, rule `helpUri` from the tool homepage, result `properties.tool`, `runs[0].properties.tools`, `partialFingerprints.openscanFingerprint` |
| PDF (`--format pdf`) | people | deterministic, zero dependency: cover, contents with internal page links, executive summary, severity dashboard, OWASP table, numbered findings with an index, scope and method, ASVS coverage, glossary and tool inventory, clickable links and PDF bookmarks |

```mermaid
flowchart LR
  RUN[".openscan/runs/runId<br/>run.json + findings.json"] --> J["JSON report<br/>summary · tools[] · findings[]"]
  RUN --> S["SARIF 2.1.0<br/>rules · helpUri · partialFingerprints"]
  RUN --> P["PDF report<br/>deterministic · zero dependency"]
  RUN --> T["trace.jsonl<br/>CLI trace + UI timeline"]
  J --> CI["--fail-on threshold<br/>exit 2 when matched"]
```

## How findings are normalised and merged

```mermaid
flowchart LR
  R["RawFinding<br/>rule · severity · message<br/>file/line/url · cwe[] · owasp?"] --> N["normaliseFinding<br/>title defaults to rule<br/>fingerprint · baseline → newSinceBaseline"]
  N --> O{"OWASP mapping"}
  O -- "explicit owasp override" --> OID["e.g. A05:2025 or LLM01:2025"]
  O -- "else first matching CWE" --> OID
  O -- "no override and no CWE match" --> UNMAP["unmapped, never guessed"]
  OID --> D["dedupeFindings<br/>same fingerprint: max severity<br/>union cwe/evidence · sum corroboration"]
  UNMAP --> D
  D --> S["report/CLI relevance sort<br/>severity → confidence → corroboration → fixable → newSinceBaseline<br/>tool-status findings (plugin-*, scope-refused) last"]
  S --> OUT["JSON · SARIF · PDF · UI"]
```

## Severity and relevance

Severity is `critical` / `high` / `medium` / `low` / `info`, mapped per tool in
`src/core/findings.ts`. Relevance is a documented lexicographic order, not a composite score:

1. severity (higher first)
2. confidence (higher first; absent last)
3. corroboration (number of merged findings)
4. fixable (true first)
5. new since the previous run for the same target (true first)

Ahead of all of these, tool-status findings (`plugin-*` rules and `scope-refused`) sort after
every other finding regardless of severity.

EPSS and KEV are deliberately not fetched in v1: they are network enrichment, and FIRST warns that
combining EPSS with an ordinal severity has no interpretable meaning.
