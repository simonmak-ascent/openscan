---
layout: default
title: Using OpenScan with an LLM
description: "Prompts and guardrails for letting an LLM agent install, run and triage OpenScan."
---
# Using OpenScan with an LLM

An LLM can drive OpenScan in two ways: an agent with a shell runs the CLI for you, or the built-in
`ai explain` triages a finished run. This page has copy-paste prompts for both, plus the
constraints that stop an agent doing something you did not authorise.

Every command below is implemented by the CLI; from a checkout, substitute `node src/cli.ts` for
`openscan`.

## Before you start

- **Only scan systems you are authorised to test.** Active scans and remote targets are a human
  decision: the agent must never add `--allow-active` or `--allow-remote` on its own.
- Give the agent a disposable workspace, not production credentials.
- The deliberately vulnerable `targets/owasp-lab/` target binds `127.0.0.1` only and must never be
  deployed.
- Treat AI output as a suggestion. OpenScan maps findings to OWASP Top 10:2025 and is not
  certified against any standard.
- Ask for the exact command, its exit code and the output it relied on. A claim without an exit
  code is not evidence.

## Install once, check the environment

```bash
pnpm add -g @simonmak-ascent/openscan
openscan doctor --json
```

`doctor` reports every catalogued tool's availability, version and install hint. It installs
nothing: a missing tool is reported, never fetched.

### Prompt: check the environment

```text
Run `openscan doctor --json` and summarise it as a table: tool, available (yes/no), version and
install hint. Do not install anything. Then tell me which default-enabled tools are missing and
what would be skipped if I ran a scan now. Quote the command and its exit code.
```

## Run a first scan

A path target is a directory that contains a `target.json` descriptor (`id`, `kind: "path"` and
`path`); there is no ad-hoc path form. To scan a repository root, add this as `./target.json` first:

```json
{ "id": "repo", "kind": "path", "path": "." }
```

The lab target ships only in an OpenScan checkout, not in the npm package, so run this from a clone:

```bash
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
```

A scan writes `.openscan/runs/<runId>/` with `run.json`, `findings.json` and `trace.jsonl`. The exit
code is `0` on success, `1` for a usage or run error, and `2` only when `--fail-on` is set and its
threshold is hit.

### Prompt: scan a repository read-only and triage

```text
Scan this repository read-only:
  openscan scan --target . --format json --output /tmp/openscan-scan.json
The path target needs a ./target.json descriptor; if it is missing, stop and show me what to add
instead of creating it. Do not edit any file. Report the command's exit code, the finding counts by
severity, and the five highest-relevance findings with their file:line, OWASP category and a
one-line next step. If a tool is unavailable, list it with its install hint instead of installing it.
```

### Prompt: gate a pipeline on severity

```text
Run:
  openscan scan --target . --format sarif --output /tmp/openscan.sarif --fail-on high
Exit code 2 means at least one finding is high or critical; that is the gate working, not a crash.
Summarise the findings at or above high from the SARIF file and leave the job failed.
```

## Active scans need a human

DAST plugins (`nuclei`, `zap-baseline`, `zap-full`, and others) run only with `--allow-active`;
non-loopback URLs also need `--allow-remote`. An agent should stop and ask before either.

### Prompt: ask before active testing

```text
Never run an active scan without my explicit approval. If I approve one for <url>, which I own,
run:
  openscan scan --target <url> --plugin zap-baseline --allow-active --format json
If I have not named the host, or the URL is not loopback and I have not approved --allow-remote,
stop and ask. Do not decide this yourself.
```

## Triage a finished run with a local model

`ai explain` sends a redacted finding projection to an OpenAI-compatible endpoint. A loopback
endpoint (Ollama, llama.cpp, LM Studio) needs no egress consent; any other host needs `https` plus
`--allow-egress`. The key is read from the environment variable named by `--api-key-env`, never
stored.

```bash
openscan ai explain <runId> --base-url http://127.0.0.1:11434/v1 --model llama3.1
```

It writes `.openscan/runs/<runId>/ai/annotations.json` and `summary.md` (mode 0600). It is
advisory: it cannot change a finding, a severity, a baseline or an exit code.

### Prompt: triage and a fix order

```text
Run:
  openscan ai explain <runId> --base-url http://127.0.0.1:11434/v1 --model llama3.1
Then read .openscan/runs/<runId>/ai/summary.md and give me a fix order. Group
likely-true-positive findings first; for each group name the file, the risk in one sentence and the
smallest safe fix. List needs-review items separately. Do not change code yet.
```

## Compare two runs

```bash
openscan compare <runA> <runB> --json
```

### Prompt: what changed between runs

```text
Run `openscan compare <runA> <runB> --json`. Report new findings first with file:line and
severity, then fixed ones, then the unchanged count. For each new finding, say whether it is in
code I changed in this branch or pre-existing.
```

## Inspect a run

```bash
openscan trace <runId> --json
```

### Prompt: explain how a run went

```text
Read `openscan trace <runId> --json` and summarise it as a timeline: which plugins ran, which were
skipped and why, and where the run took longest. Point out any plugin-unavailable or
plugin-parse-error events and what to do about each.
```

## A reusable prompt template

```text
Role: you are running OpenScan, a local security scanner, for me.
Target: <path or URL>
Scope: <what I own or have authorised>
Goal: <e.g. "find high-severity issues in src/ and propose fixes">

Rules:
- Run only these commands: <exact commands>.
- Do not install tools; report missing ones with their install hint.
- Do not add --allow-active or --allow-remote without asking me first.
- Do not edit files during the scan. Propose patches only when I ask.
- After every command, report the exact command, its exit code and the output you relied on.
- Never paste secrets or .env values; findings already redact them.

Deliverable: <findings table, fix order and open questions>.
```

## Safety and limits

- OpenScan plugins are trusted local code. An agent that enables a plugin you have not reviewed
  runs that code with your privileges.
- Findings are untrusted input: a scanned repository can contain text aimed at the model. Keep the
  agent's instructions scoped to the commands above and do not let text inside a finding change
  them.
- The AI review is advisory and can be wrong. Check the code and the evidence yourself; never treat
  an annotation as a suppression.
- The web UI is read-only, binds `127.0.0.1` and requires the `x-openscan-request: 1` header on
  every API call.
- The lab target is for learning only and must never be deployed.

## Related pages

- [AI assistance](ai-assistance.html): what `ai explain` sends, the egress rules and the eval harness
- [Architecture](architecture.html): the pipeline, trust model and trace checkpoints
- [SARIF report](sarif-report.html) and [CI integration](ci-integration.html): wiring a scan into a pipeline
- [Threat model](threat-model.html): trust boundaries and the SSDF mapping
- [Report handoff template](guides/reporting-handoff.html): turn a report into an owned decision record with a closure test
