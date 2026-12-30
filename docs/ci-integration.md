---
layout: default
title: "CI Integration — OpenScan --fail-on Gate and Exit Codes"
description: "Gate a pipeline on findings with openscan scan --fail-on: exit 2 at or above the threshold, 0 otherwise, 1 on error. Local SARIF output for code scanning."
---
# Security scanning in CI with OpenScan

OpenScan is a local CLI that exits with a code your pipeline can gate on. It uses no hosted
service, no telemetry and no account. OpenScan maps findings to OWASP Top 10:2025 and is not
certified against any standard.

## Exit codes

| code | meaning |
|---|---|
| 0 | scan completed and no finding met the `--fail-on` threshold |
| 1 | usage or run error (including a plugin error, timeout or parse failure) |
| 2 | a finding is at or above the `--fail-on` severity threshold |

`--fail-on <severity>` accepts `critical`, `high`, `medium`, `low` or `info`. `--sort
relevance|severity` controls the report order; `relevance` is the default (severity, then confidence,
corroboration, fixable, with `newSinceBaseline` as the last tie-breaker).
`--max-duration <ms>` (or `scan.budgetMs`) bounds the whole run: a plugin that has not started when
the budget expires is refused without spawning, and a running command adapter is stopped with its
partial findings kept. Exit codes are unchanged.
`report --targets <file> --target-concurrency <n>` scans targets through a bounded pool and prunes
runs once after the pool drains.
`compare <runA> <runB>` reports new, fixed and unchanged findings by fingerprint.
`replay` is a manual single-request tool (Repeater/Comparer equivalent), not a CI gate: it sends
one operator-selected saved request and records it under `.openscan/replays/`, so it is not run in
a pipeline step. `replay send --login <file>` runs a declarative login sequence first, requires
`--allow-credentialed` and stays a manual, credentialed tool.

## Baseline and new findings

Finding fingerprints are stable across runs. When a previous completed run exists for the same
target, a finding carries `newSinceBaseline` (`true` when its fingerprint did not appear in that
run). `relevance` sorting uses `newSinceBaseline` as the last tie-breaker, not the first key. To
compare two runs explicitly, use `node src/cli.ts compare <runA> <runB> [--json]`, which reports
new, fixed and unchanged findings by fingerprint. For a new-findings-only gate, read the JSON
report's `newSinceBaseline` field in your CI script; there is no hosted service or hidden state.
In SARIF, a result carries `baselineState` (`new`/`unchanged`) only when a baseline run exists, and
findings suppressed by `triage.suppress` appear as results with a `suppressions` entry from `scan`
(`report --targets --format sarif` carries only the suppressed count).

## Commands

```bash
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format sarif \
  --fail-on high --output openscan.sarif
node src/cli.ts scan --target targets/owasp-lab --preset owasp-l1 --format json \
  --fail-on medium --output openscan.json
```

DAST plugins such as `nuclei` and `zap-baseline` send traffic and need `--allow-active`; scanning a
non-loopback URL needs `--allow-remote`. Only scan targets you are authorised to test. The lab
target is deliberately vulnerable and must never be deployed.

```bash
# A templated request attack (sniper/battering-ram/pitchfork/cluster-bomb) from a JSON spec
node src/cli.ts scan --target https://staging.example --plugin attack \
  --attack-spec attack-spec.json --allow-active --format json --output attack.json
```

`--attack-spec <file>` is also forwarded by `report --targets` to each per-target scan; every row's
URL origin must equal the spec's template origin or that row fails the preflight (see
`docs/plugins.md`). An attack spec with an optional `authz` block replays each baseline hit with
low-privilege header overrides and reports `authz-bypass` findings:

```bash
node src/cli.ts scan --target https://staging.example --plugin attack \
  --attack-spec authz-spec.json --allow-active --allow-credentialed --format json --output authz.json
```

A saved request can be replayed by hand and compared with a later replay (see `docs/plugins.md`):

```bash
node src/cli.ts replay send probe.http --edit edit.json --authorization scope.json --json
node src/cli.ts replay send probe.http --login login.json --allow-credentialed --json
node src/cli.ts replay diff <replayA> <replayB> --json
```

## Example GitHub Actions step (operator-gated, unverified externally)

The snippet below is an example only; no workflow is committed to this repository and the upload
path has not been verified against GitHub code scanning from this repository. Copy it into your
own workflow, pin actions to a commit SHA and supply your own target path.

```yaml
- name: OpenScan
  run: node src/cli.ts scan --target targets/owasp-lab --plugin lab --format sarif --fail-on high --output openscan.sarif
- name: Upload SARIF
  if: always()
  uses: github/codeql-action/upload-sarif@<pinned-sha>
  with:
    sarif_file: openscan.sarif
```

See [SARIF report output](sarif-report.html), [architecture](architecture.html) and the
[tool catalogue](tools.html). For plugin authoring see [plugins](plugins.html).

## Regression-only gating

`--fail-on-new <severity>` exits 2 only for findings the previous run for the same target did not
have, so a pipeline can block regressions without failing on known debt. When no previous run
exists, every finding counts as new (fail closed) rather than passing silently. The baseline is
read from the run store under `.openscan/`: keep it on the operator's side, and never commit it or
restore it from an untrusted cache. `retest <runId>` replays a finished run's plugin set against
the recorded target, which is the natural retest step after a fix (consent flags are forwarded,
e.g. `retest <runId> --allow-active`). `retest` forwards `--attack-spec <file>` too, so supply it
again alongside the consent flags when the run used the `attack` plugin.
