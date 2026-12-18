---
layout: default
title: "SARIF 2.1.0 Report Generator — One Report from 62 Security Tools"
description: "Run 62 open-source security tools through OpenScan and write one SARIF 2.1.0 report for code scanning and SARIF consumers, with rule help URIs and partial fingerprints."
---
# One SARIF 2.1.0 report from 62 security scanners

OpenScan normalises 62 open-source security tools into one finding schema and exports a **SARIF
2.1.0** document with `--format sarif`. It is a local CLI: nothing is uploaded and no hosted service
is involved. OpenScan maps findings to OWASP Top 10:2025 and is not certified against any standard.

## Run it locally

```bash
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format sarif --output openscan.sarif
```

The lab target is deliberately vulnerable and local-only; it binds `127.0.0.1:3000` and must never
be deployed. The output path is optional; without `--output` the SARIF document is written to
stdout.

## What the SARIF contains

- one run with the OpenScan driver and its version;
- one rule per distinct plugin + rule pair, with rule `helpUri` from the tool homepage where known;
- one result per finding with level derived from severity (`critical`/`high` → `error`,
  `medium` → `warning`, `low`/`info` → `note`);
- `partialFingerprints.openscanFingerprint` carrying the finding's stable fingerprint;
- CWE, OWASP Top 10:2025 and OWASP ASVS taxonomies plus `tool` metadata on each result;
- `codeFlows` from the source tool, when it reports them, preserved as thread flows with their locations and messages;
- `runs[0].properties.tools` with the tool inventory.

See [architecture](architecture.html) for the report contract and [CI integration](ci-integration.html)
for exit codes and a fail-on gate. The [tool catalogue](tools.html) lists every adapter and parser.

## Local run and trace

Each run writes `.openscan/runs/<runId>/` with `run.json`, `findings.json`, `trace.jsonl` and
evidence. Use `--output` and keep the stderr line (which prints `<runId>`) if you want to run
`node src/cli.ts trace <runId>`; on the stdout-only path the SARIF document carries no runId. No
telemetry is sent anywhere.
