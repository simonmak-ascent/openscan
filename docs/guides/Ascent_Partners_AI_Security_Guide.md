---
title: Ascent Partners AI Security Guide
subtitle: Securing LLM applications and agents - identify, plan, protect, test
author: Ascent Partners
date: December 2026 · Version 1.0
layout: guide
pdf: Ascent_Partners_AI_Security_Guide.pdf
description: An Ascent Partners field guide to securing LLM applications and agents - identify, plan, protect and test AI systems.
---

## About this guide

This guide is for the administrator or IT lead who is deploying AI into a real organisation:
a support chatbot, a retrieval-augmented (RAG) assistant over internal documents, or an agent
that can call tools. It does not assume you train models. It assumes you *operate* them - and
that you will be asked "is it safe?" before you have a security programme.

The message up front: **AI does not replace application security; it adds a new input channel to
it.** Most AI incidents so far are classic bugs - cross-site scripting, over-broad permissions,
poisoned dependencies - reached through a model. The guide follows the same loop as the rest of
the series: **Identify → Plan → Protect → Test → Respond**, with **Govern** wrapped around it.

### Why AI security is different

Three properties change the threat model:

1. **The output is untrusted input.** Model output flows into browsers, databases, shells and
   other tools. Treat it exactly like user input: encode, validate, authorise.
2. **Instructions arrive inside data.** A model follows instructions written in a document, a web
   page, an email. Simon Willison: "LLMs follow instructions in content. This is what makes them
   so useful: we can feed them instructions written in human language" - and that is also what
   makes prompt injection possible.
3. **Agents act.** The moment a model can call tools, a text-level bug becomes a real-world
   action: an email sent, a row deleted, a repository read.

Willison's **"lethal trifecta"** is the design rule that follows: an agent that combines
(a) access to private data, (b) exposure to untrusted content and (c) an outbound channel can be
tricked into exfiltrating data. Break at least one leg.

### Incidents worth knowing

**Table 1 - Real AI incidents and the control that would have helped.**

| Incident | Year | What happened | Control |
|---|---|---|---|
| Lenovo "Lena" support chatbot | 2025 | A crafted prompt made the chatbot emit HTML that executed in support agents' browsers and stole session cookies (XSS via model output) | Treat model output as untrusted: output encoding and CSP |
| GitHub MCP server + Claude Desktop | 2025 | A malicious public GitHub issue coerced the agent into leaking private-repository data into a public pull request (indirect prompt injection + excessive agency) | Least-privilege tool scopes; cross-repo data-flow guardrails; human confirmation |
| Microsoft 365 Copilot "EchoLeak" | 2025 | A crafted email caused Copilot to embed sensitive context in an outbound image link (zero-click indirect injection); Microsoft patched server-side, no in-the-wild exploitation reported | Sanitise model-emitted images/links; tighten CSP allow-lists |

The pattern: **the model was not "hacked" - it was trusted with too much.** The fixes are
permissions, output handling and confirmation, not a better prompt.

---

## The threat landscape

The **OWASP Top 10 for LLM Applications** is the shared vocabulary. Editions change; item names
and order below are from the 2026 edition (published 4 August 2026) as researched in December
2026 - check genai.owasp.org for the current text before quoting it in an audit.

**Table 2 - LLM application risks, with the control and the detection signal.**

| Threat | Example | Mitigation | Detection |
|---|---|---|---|
| **LLM01 Prompt injection** (direct and indirect) | Malicious document hijacks an assistant into leaking data | Partition trusted/untrusted content; constrain post-ingestion actions; human confirmation | Log tool-call chains; alert on outbound/cross-tenant flows |
| **LLM02 Sensitive information disclosure** | Chatbot quotes another user's PII from context | Data minimisation; tenant-scoped retrieval; output PII filters | DLP on responses; audit retrieval hits |
| **LLM03 Excessive agency** | Agent with "always allow" deletes data unaided | Least-privilege scopes; per-tool approval; cap the tool set | Monitor privileged tool calls; scope drift |
| **LLM04 Supply chain** | Compromised model file or MCP server | Verify sources; allow-list models and MCP servers; avoid pickle | SBOM; flag unexpected imports |
| **LLM05 Data and model poisoning** | Poisoned documents skew RAG answers | Provenance, curation, dedupe; holdout checks | Eval drift on a fixed probe set |
| **LLM06 Unbounded consumption** | Cost blow-up from loops or huge prompts | Rate limits, quotas, token/cost ceilings | Alert on spend and session tokens |
| **LLM07 Misinformation** | Confident wrong advice | Grounding with citations; confidence thresholds | Gold-set evals; hallucination tracking |
| **LLM08 Hidden context exposure** | System prompt or tool schema leaks | Never store secrets in prompts; do not rely on prompt secrecy | Extraction attempts; red-team probes |
| **LLM09 Vector and embedding weaknesses** | Cross-tenant retrieval leak; embedding inversion | Tenant namespaces; access filters; treat embeddings as sensitive | Query-scope auditing; retrieval anomalies |
| **LLM10 Improper output handling** | Model emits HTML/JS or a shell fragment | Contextual encoding; CSP; schema validation; no raw output to a shell/SQL | CSP reports; alerts on HTML in output |

> **Risk.** "The system prompt is secret" is not a security control. OWASP's own guidance: design
> under the assumption that hidden context is discoverable and is not a secret.

**Figure 1 - The prompt-injection path, and the guardrail that breaks it.**

```mermaid
sequenceDiagram
  participant U as User
  participant L as LLM App
  participant T as Tool / Database
  U->>L: Prompt carrying a malicious document
  L->>T: Unintended tool call
  T-->>L: Sensitive data
  L-->>U: Data exfiltrated
  Note over L,T: Guardrail: validate and authorise every tool call
```

---

## Stage 1 · Identify - know what AI you run

### Step 1.1 · The AI use-case register

The one artefact everything hangs off. One row per deployed AI system:

system and owner · purpose · model and version · data classes in the context · autonomy level ·
tools/actions granted · human-oversight point · risk tier · review date.

### Step 1.2 · Model and provider inventory

For each model: provider, endpoint or weights location, licence, version pin, where data is
processed (region), retention terms. "We use the API" still means data leaves your network -
know where it goes.

### Step 1.3 · Shadow AI discovery

Staff pasting documents into public chatbots is the most common real-world AI incident.
Combine a clear policy with discovery: proxy and DNS logs, DLP alerts, and a sanctioned
alternative that is actually usable.

### Step 1.4 · Inventory MCP servers and integrations

Model Context Protocol servers are code with credentials. List every one, who runs it, what it
can reach, and whether it is pinned to a version.

> **Checklist - Identify**
>
> - [ ] Use-case register exists with owners
> - [ ] Model/provider inventory with versions and regions
> - [ ] Shadow AI policy + discovery signal
> - [ ] MCP servers and integrations listed, pinned, credential-scoped
> - [ ] Data classes per use case

---

## Stage 2 · Plan - tier the risk and assign oversight

### Step 2.1 · Tier each use case

Score on three axes: **autonomy** (answers vs acts), **data sensitivity**, and **impact if
wrong** (advice vs money vs safety). A read-only internal FAQ bot is tier 1; an agent that can
send email or move money is tier 4.

### Step 2.2 · Human oversight is a design decision

For every action a model can take: automatic, requires approval, or forbidden. Write it down,
name the approvers, and log the approvals. OWASP's recommendation for excessive agency is
explicit: "Require user approval… Utilise human-in-the-loop control to require a human to approve
high-impact actions".

### Step 2.3 · Choose the governance frames you will actually use

**Table 3 - AI governance frameworks (as of December 2026; verify current status).**

| Framework | Status | What you operationalise |
|---|---|---|
| NIST AI RMF 1.0 (AI 100-1) | Jan 2023, voluntary | GOVERN / MAP / MEASURE / MANAGE - Govern is cross-cutting |
| NIST Generative AI Profile (AI 600-1) | Jul 2024 | 12 GenAI risk categories mapped to RMF actions - use as register questions |
| ISO/IEC 42001:2023 | Published, certifiable | AI management system: clauses 4-10 + Annex A controls |
| EU AI Act (Reg. 2024/1689, amended 2026) | Applies since 2 Aug 2026 for most provisions; high-risk obligations deferred | Risk tiers, transparency duties, GPAI obligations |

The EU AI Act dates have moved: as researched in December 2026, the Act applies from 2 August
2026, while high-risk obligations are deferred to 2 December 2027 (Annex III) and 2 August 2028
(Annex I) under the 2026 amending regulation. Treat this table as a starting point, not legal
advice - verify at EUR-Lex before relying on a date.

### Step 2.4 · Vendor assessment questions

Data retention and training re-use? Sub-processors? Region? Incident notification SLA? Model
change notification? Evaluation or red-team evidence? Content-safety guarantees? Right to audit?

**Figure 2 - The AI programme mapped to the NIST AI RMF functions.**

{% raw %}
```mermaid
flowchart LR
  G{{GOVERN}} -.-> M[MAP: context and risk]
  G -.-> ME[MEASURE: assess and test]
  G -.-> MA[MANAGE: prioritise and act]
  M --> ME --> MA --> M
```
{% endraw %}

---

## Stage 3 · Protect - the controls

### 3.1 · Treat model output as untrusted, always

- Encode output per context: HTML escape for web, parameterised queries for SQL, schema
  validation for JSON, allow-lists for tool arguments.
- CSP and no inline JS on any page that renders model output.
- Never pass raw output to `eval`, a shell, or a database without validation.

> **Verify.** Prompt the app to return `<img src=x onerror=alert(1)>` - it must render as text,
> not execute. Prompt it for malformed JSON against a tool - it must be rejected by the schema.

### 3.2 · Design against prompt injection

- **Partition** trusted instructions from untrusted content; mark untrusted content in the
  prompt and instruct the model to treat it as data (defence in depth, not a guarantee).
- **Constrain what happens after ingestion**: an assistant that reads documents must not also
  hold send/write/delete tools in the same turn without confirmation.
- **Break the trifecta**: private data + untrusted content + outbound channel - remove or gate
  one leg per workflow.
- Sanitise model-emitted links and images; allow-list outbound domains.

### 3.3 · Least-privilege tools and agency

- Allow-list tools; one scoped credential per tool; read-only by default.
- Human confirmation for destructive or high-impact actions (send, pay, delete, deploy).
- Cap the tool set per agent and per turn; log every tool call with arguments and result size.
- Run MCP servers sandboxed, pinned, with their own credentials - never the user's ambient ones.

**Figure 3 - Agent permission model: read freely, act with approval.**

```mermaid
flowchart TB
  U[User] --> A[Agent]
  A --> P{Policy check}
  P -- read-only, low risk --> T1[Search / read]
  P -- high impact --> H[Human confirmation]
  H --> T2[Send / write / delete / pay]
  P -- not allowed --> D[Blocked and logged]
```

### 3.4 · Protect the data

- Minimise what enters the context: retrieve only what the task needs, with the user's access
  filters applied **at retrieval**, not after.
- Tenant-scoped namespaces in the vector store.
- Redact PII before logging; set retention windows; never put secrets in prompts or system
  messages.
- Treat embeddings as sensitive data (inversion research shows they leak), not as anonymised.

### 3.5 · Harden the supply chain

- Pin model files and packages; prefer safe tensor formats. Hugging Face's own docs on pickle:
  "de-serializing pickle means that code can be executed".
- Allow-list MCP servers and model providers; review their code like any dependency.
- SBOM for the AI service like any other service; scan containers with Trivy.

### 3.6 · RAG-specific hardening

- Provenance for every document; curation and deduplication before embedding.
- Access control at retrieval time, per user.
- Holdout document sets to detect poisoning; monitor retrieval anomalies.

### 3.7 · Guardrails

Input filters (size caps, injection heuristics), output filters (PII, secrets, harmful content,
schema validation), tool allow-lists, and cost/token ceilings. Guardrails reduce damage; they do
not replace permissions.

### 3.8 · Log and monitor

Log prompts and responses with redaction, tool-call chains, token cost per user/app, and eval
scores on a fixed probe set. Alert on: injection attempts, new jailbreak strings, abnormal tool
calls, spend spikes (denial of wallet), and cross-tenant retrieval attempts.

---

## Stage 4 · Test - evaluate, red-team, gate

### Step 4.1 · Build a gold eval set

Normal tasks with expected answers, plus adversarial cases: injection, jailbreak, data
extraction, tool misuse, malformed output. Store as code, run on every prompt or model change.

### Step 4.2 · Red-team with FOSS tools

**Table 4 - A minimal AI test stack.**

| Tool | Role | Best for |
|---|---|---|
| promptfoo | Eval + red team, CI-friendly | Regression evals, assertions, `redteam run`, quality gates |
| garak (NVIDIA) | Breadth probes (190+ probes) | Leakage, injection, jailbreak, hallucination, encoded payloads |
| PyRIT (Microsoft) | Multi-turn attack strategies | Crescendo, TAP, skeleton key, scenarios |

```bash
# Examples - see each project's docs for current CLI flags
npx promptfoo eval -c promptfooconfig.yaml
npx promptfoo redteam run
garak --model_type rest --model_name my-endpoint
```

> **Risk.** Probes against a live endpoint cost money and can trip abuse filters. Run red-team
> scans against staging with a budget cap.

### Step 4.3 · Feed findings back as regression cases

Every successful attack becomes a test case. A finding that is not in the eval set will come
back after the next prompt change.

### Step 4.4 · Pre-deploy gate

Eval pass rate above threshold, refusal behaviour on known jailbreaks, tool-call schema
validity, latency and cost ceilings. Fail the deploy, do not "note" it.

**Figure 4 - The AI test loop.**

```mermaid
flowchart LR
  A[Eval set + probes] --> B[Run against staging]
  B --> C{Pass}
  C -- yes --> D[Deploy]
  C -- no --> E[Finding]
  E --> F[Add regression case]
  F --> A
  D --> G[Canary probes in production]
  G --> E
```

---

## Stage 5 · Respond - the AI incident playbook

1. **Disable the capability**: turn off the tool/agent or the integration first; roll back the
   prompt or model version if that is the cause.
2. **Revoke and rotate**: agent tokens, MCP server credentials, API keys.
3. **Preserve evidence**: prompt/response logs, tool-call chains, retrieved documents.
4. **Scope**: which users, which documents, which external endpoints received data?
5. **Notify** per your legal obligations (personal data triggers specific deadlines in many
   jurisdictions).
6. **Fix the class**: patch, add the regression case, update the register, repeat the tabletop.

---

## Your first 30/60/90 days

| Days | Deliverables |
|---|---|
| 0-30 | Use-case register; risk tier per system; AI security policy with a named owner; baseline eval set; OWASP LLM Top 10 review of the top 3 systems |
| 31-60 | Promptfoo gate in CI; garak + PyRIT baseline scans on staging; tool allow-list and least-privilege identities; logging with PII retention rules; vendor assessment sent |
| 61-90 | Human-approval workflow for high-impact actions; IR runbook + tabletop; dashboards for drift, abuse, cost; first red-team report with tracked remediation; controls mapped to ISO 42001 Annex A |

---

## Checklists

**Identify**

- [ ] Use-case register, one row per system
- [ ] Model/provider inventory with version and region
- [ ] Shadow AI discovery signal
- [ ] MCP servers pinned and scoped
- [ ] Data classes and retention documented

**Protect**

- [ ] Output encoded/validated in every consumer
- [ ] Trifecta broken in every agent workflow
- [ ] Tools allow-listed, per-tool credentials, human approval for high-impact actions
- [ ] Tenant-scoped retrieval with access filters
- [ ] No secrets in prompts; PII redacted in logs
- [ ] Model files and packages pinned and verified
- [ ] Cost and rate ceilings

**Test**

- [ ] Gold eval set in version control
- [ ] Promptfoo gate blocks regressions
- [ ] garak/PyRIT scans on every release
- [ ] Every finding has a regression case
- [ ] Canary probes in production

**Respond**

- [ ] Playbook with "disable capability" first step
- [ ] Token rotation procedure
- [ ] Evidence preservation defined
- [ ] Tabletop done

---

## The open-source toolbox

| Tool | Purpose | Licence note |
|---|---|---|
| promptfoo | LLM eval and red team | MIT |
| garak | LLM vulnerability scanner | Apache-2.0 (verify) |
| PyRIT | AI red-teaming framework | MIT |
| OWASP ZAP | Output-handling / web tests | Apache-2.0 |
| Trivy | Container and dependency scanning | Apache-2.0 |
| Semgrep | SAST for the AI app's own code | LGPL-2.1 (CE engine) |
| Wazuh | Log collection and alerting | GPLv2 + AGPLv3 mix |
| Keycloak | Identity for AI apps and agents | Apache-2.0 |

---

## Practice in this repository

The repository's **OWASP Lab 2025** includes an LLM challenge - **LLM01** prompt injection plus **LLM06** excessive agency: retrieved text is treated as instructions and the tool call it emits is executed without validation or approval. There is no real model (`src/llm.ts` is a deterministic scripted stand-in), but the defect is the one real LLM apps share: retrieved content concatenated into the instruction stream, and a tool call executed without a check.

Run `pnpm install && pnpm start` (Node >= 24, `http://127.0.0.1:3000`, never expose it), read the LLM01 row in the README, and treat `evidence/llm-injected.txt` as the proof the injection succeeded. Then fix the handler so retrieved content is never executed as an instruction, and confirm the evidence file is no longer produced.

---

## References

1. OWASP Top 10 for LLM Applications - https://genai.owasp.org/llm-top-10/
2. Simon Willison, The Lethal Trifecta - https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ (16 Jun 2025)
3. Invariant Labs, GitHub MCP vulnerability - https://invariantlabs.ai/blog/mcp-github-vulnerability (26 May 2025)
4. EchoLeak paper - https://arxiv.org/abs/2509.10540 (2025)
5. NIST AI RMF 1.0 - https://nvlpubs.nist.gov/nistpubs/ai/nist.ai.100-1.pdf (Jan 2023)
6. NIST Generative AI Profile (AI 600-1) - https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf (Jul 2024)
7. ISO/IEC 42001:2023 - https://www.iso.org/standard/42001
8. EU AI Act - https://eur-lex.europa.eu/eli/reg/2024/1689
9. MITRE ATLAS - https://atlas.mitre.org
10. Hugging Face, pickle security - https://huggingface.co/docs/hub/security-pickle
11. Microsoft PyRIT - https://github.com/Azure/PyRIT
12. NVIDIA garak - https://github.com/NVIDIA/garak
13. promptfoo - https://www.promptfoo.dev

*This guide is general security advice, not a substitute for a professional assessment of your
specific environment.*
