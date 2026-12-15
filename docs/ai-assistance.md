---
layout: default
title: AI assistance
description: Opt-in, advisory AI triage for a finished OpenScan run.
---
# AI assistance (advisory)

`openscan ai explain <runId>` adds an **opt-in, advisory** AI review on top of a finished run. It
triages the findings that run recorded, drafts remediation, and writes a summary. It never changes
a finding, a severity, a baseline or an exit code, and it never touches the target tree.

```bash
# Local model (Ollama's OpenAI-compatible endpoint), no key:
node src/cli.ts ai explain <runId> --base-url http://127.0.0.1:11434/v1 --model llama3.1

# Any OpenAI-compatible endpoint, key read from an environment variable NAME:
OPENSCAN_AI_KEY=... node src/cli.ts ai explain <runId> \
  --base-url https://api.example.com/v1 --model <model> --api-key-env OPENSCAN_AI_KEY --allow-egress

# Print the machine-readable sidecar instead of the markdown summary:
node src/cli.ts ai explain <runId> --base-url ... --model ... --json
```

## Configuration

The same values can live in `openscan.config.json`; flags win over config. Everything is optional
and absent means the command has nothing configured:

```json
{
  "ai": {
    "baseUrl": "http://127.0.0.1:11434/v1",
    "model": "llama3.1",
    "apiKeyEnv": "OPENSCAN_AI_KEY",
    "maxFindings": 40
  },
  "safety": { "allowEgress": false }
}
```

`apiKeyEnv` names an environment variable; the key itself is read at use time and is never written
to the config, an artefact, a trace or a report. There is no implicit provider endpoint.

## Egress consent

- A **loopback** endpoint (`127.*`, `localhost`, `::1`) is local and needs no extra consent.
- Any **other host** is refused unless you pass `--allow-egress` (or set `safety.allowEgress`),
  mirroring `--allow-remote` for scans, and must use `https`. Cleartext `http` is accepted only for
  loopback. The refusal happens before a socket opens.
- `--allow-active` is unrelated: the AI command never sends traffic to the scanned target.

## What is sent, and what is not

Only a redacted projection of each finding: `id`, `plugin`, `rule`, `title`, `severity`, `message`,
`location` (file, line, column, URL), `owasp`, `cwe`, `remediation` and `confidence`. Strings are
capped and secret-shaped values are scrubbed.

Never sent: evidence files, `stdout.log`/`stderr.log`, work directories, source excerpts, the target
tree, or the API key. Findings are ordered by severity and the first `maxFindings` (default 40,
maximum 200) are sent in one request; the rest are counted as omitted.

## The artefact

Both files live under `.openscan/runs/<runId>/ai/` (mode 0600) and are written all-or-nothing:

- `annotations.json`:
  - `advisory: true`, `schemaVersion: 1`, `generatedAt`, `runId`
  - `provider: { kind: "openai-compatible", baseUrl, model }` and `promptSha256`
  - `summary` and `annotations[]`: `findingId`, `verdict` (`likely-true-positive` |
    `likely-false-positive` | `needs-review`), `rationale`, optional `remediationDraft`, `confidence`
  - `correlations[]`: related finding ids and a note
  - `stats`: findings, sent, annotated, dropped, omitted, inputChars
- `summary.md`: deterministic markdown rendered from the JSON.

An existing `ai/` pair is never overwritten; remove the run's `ai/` directory to re-run.

## Limits

The output is a suggestion, not a verdict. Findings are supplied as untrusted data and the reply is
validated against a strict schema, but a model can still be wrong or be swayed by text inside a
finding. Never treat an AI annotation as a suppression: check the code and the evidence yourself.
The web UI shows the review read-only at `GET /api/runs/<runId>/ai` (it requires the usual
`x-openscan-request: 1` header) and renders it as text, never HTML.
