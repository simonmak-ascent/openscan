---
title: Ascent Partners API Security Guide
subtitle: A step-by-step guide to securing APIs - identify, plan, protect, test
author: Ascent Partners
date: December 2026 · Version 1.0
layout: guide
pdf: Ascent_Partners_API_Security_Guide.pdf
description: An Ascent Partners step-by-step field guide to securing APIs - identify, plan, protect and test.
---

## About this guide

APIs are where modern organisations keep their money, their customers and their automation - and
they are attacked at machine speed. This guide is for the administrator or small engineering team
that owns an API estate and needs to secure it without a dedicated AppSec department.

It follows the same loop as the rest of this series: **Identify → Plan → Protect → Test →
Respond**, with **Govern** wrapped around it. Each stage ends with checks you can run and
evidence you can file. The technical baseline is the **OWASP API Security Top 10:2023** (the
current edition as of December 2026), with **OWASP ASVS 5.0.0** (May 2025) as the deeper
verification standard.

> **Do this.** Treat every API endpoint as public until proven otherwise. The internet is full
> of scanners that already know the paths you forgot.

> **Verify.** If you cannot list an endpoint, with an owner and a spec, you cannot secure it -
> that is an Identify finding, not a documentation nit.

---

## Why APIs are different

- **They are designed to be called by machines**, so "unusual" behaviour (thousands of requests,
  one object ID after another) looks normal to the logs.
- **They carry valid credentials** in nearly every attack. Salt Labs' 1H 2026 telemetry reports
  that 99% of attack attempts come from authenticated sources, and 78% map to the OWASP API
  Security Top 10. Vendor telemetry is directional, not audited - but the direction matches
  every incident below.
- **They are forgotten.** Old versions, staging hosts and partner endpoints stay exposed long
  after the team that built them has moved on.

**Real breaches, and the control that would have helped:**

- **Optus (Australia, 2022)** - a 2018 coding error broke an access control on an internet-facing
  API subdomain; it had been fixed on the main domain but not there. About 9.5 million customers'
  data was exposed. *Control: API inventory plus decommissioning dormant endpoints (API9), and
  default-deny object authorisation (API1).* (ACMA statement, 22 May 2024; OAIC, 8 Aug 2025)
- **T-Mobile (US, 2023)** - data was obtained "through a single Application Programming Interface
  ('API') without authorization", affecting about 37 million accounts. *Control: per-endpoint
  rate limiting and behavioural monitoring (API4/API6).* (T-Mobile Form 8-K, 19 Jan 2023)
- **Peloton (2021)** - an unauthenticated API endpoint exposed customer data; after authentication
  was added, any member could still read other members' data (BOLA). *Control: object-level
  authorisation (API1).* (NowSecure, 8 Dec 2021)

---

## The API threat model

Every API request crosses trust boundaries. Draw them before defending them.

**Figure 1 - The request path and its trust boundaries.**

```mermaid
sequenceDiagram
  participant C as Client
  participant G as API Gateway
  participant S as Service
  participant D as Database
  C->>G: HTTPS request + token
  Note over G: Trust boundary: authenticate, rate-limit, validate
  G->>S: Forward with scoped identity
  S->>D: Query with object filters
  Note over S: Trust boundary: authorise every object and function
  D-->>S: Rows
  S-->>G: Response
  G-->>C: Filtered response
```

The two boundaries that matter most:

1. **Client → gateway**: who are you, and how much can you do? (Authentication, rate limits.)
2. **Service → data**: may *this* caller touch *this* object? (Authorisation - the boundary
   most breaches cross.)

---

## Stage 1 · Identify - the API inventory

You cannot protect an endpoint you do not know exists. An API inventory is one row per endpoint,
per host, per version.

### Step 1.1 · Enumerate hosts and versions

Sources: gateway configuration, DNS records, OpenAPI specs, SDKs, mobile app traffic captures,
load-balancer configs, and the codebase itself. Then reconcile with real traffic.

```bash
# Discover hosts and versions from DNS and banners
subfinder -d example.com -silent
httpx -l hosts.txt -title -tech-detect

# Compare declared routes with the OpenAPI spec
```

> **Verify.** Every host in DNS appears in the inventory, and every endpoint in the spec is
> reachable - or marked retired. Traffic to undeclared endpoints is a finding (API9).

### Step 1.2 · Record for each endpoint

Owner, version, exposure (public/partner/internal), data classes it returns, authentication
method, rate limits, spec location, deprecation date, and the downstream services it calls.

### Step 1.3 · Map authentication mechanisms

For each API: OAuth/OIDC, API key, mTLS, session cookie - and where tokens are issued, how long
they live, and what scopes exist.

### Step 1.4 · Map third-party dependencies

APIs you *consume* are part of your attack surface too (API10): partner APIs feed your database,
your LLM, your email. List them, with what data you send them.

> **Checklist - Identify**
>
> - [ ] Host + version inventory reconciled with DNS and traffic
> - [ ] OpenAPI spec per service, or an explicit "spec missing" finding
> - [ ] Auth mechanism documented per API
> - [ ] Data classes per endpoint
> - [ ] Third-party APIs consumed listed

---

## Stage 2 · Plan - classify and prioritise

### Step 2.1 · Classify by exposure and sensitivity

**Table 1 - A simple classification that drives the queue.**

| Class | Example | Minimum bar |
|---|---|---|
| Public, read-only | Marketing content | Rate limits, WAF, schema validation |
| Authenticated, personal data | Customer profile | Object-level authz, short-lived tokens, full logging |
| Authenticated, money/privileged | Payments, admin, transfers | mTLS or step-up auth, strict authz tests, anomaly alerts |
| Partner / machine-to-machine | B2B integrations | mTLS or client credentials, scoped keys, contract tests |
| Internal only | Service-to-service | Network policy, mTLS, still authenticated |

### Step 2.2 · Map the OWASP API Top 10 to your estate

**Table 2 - The OWASP API Security Top 10:2023, with the defence and the detection signal.**

| Threat | Example | Defence | Detection |
|---|---|---|---|
| **API1 BOLA** - trusts client-supplied object IDs | Enumerating other tenants' records | Per-object authorisation on every ID-bearing request; unpredictable IDs; authz tests in CI | 403/404 clusters per token; one token reading many object IDs |
| **API2 Broken Authentication** | Brute force bypassing login rate limit | MFA; anti-brute-force on login *and* reset; validate JWT alg/exp; never use API keys as user auth | Repeated 401/200 on auth endpoints; login bursts per account |
| **API3 BOPLA** - property-level exposure | Response returns internal fields; client sets `role` | Response allow-list; reject unknown input fields; never bind request body to the model | Unexpected response fields; writes to privileged properties |
| **API4 Unrestricted Resource Consumption** | SMS loops, huge page sizes, costly queries | Per-key limits, quotas, max page size, timeouts, cost budgets | Spend velocity, 429 rates, queue depth, p99 |
| **API5 BFLA** - function-level authz | User calls `/admin/users/delete` | Deny-by-default; per-route role check; test with low-priv tokens | Admin routes hit by non-admin tokens; 200 where 403 expected |
| **API6 Sensitive Business Flows** | Scalping, referral farms, seat-booking abuse | Business-layer limits: fingerprinting, CAPTCHA, flow timing, block proxies | Non-human timing; registration spikes |
| **API7 SSRF** | Webhook URL → cloud metadata | Egress allow-list; block link-local/metadata IPs; no redirects; don't echo raw responses | Outbound calls to private IPs; DNS rebinding |
| **API8 Security Misconfiguration** | Debug endpoint, verbose errors, permissive CORS | Hardened baseline; debug off in prod; generic errors; restricted CORS/methods | Config drift; error spikes; CORS anomalies |
| **API9 Improper Inventory** | Old `/v1` still exposed | Living inventory per host+version; decommission dormant endpoints; OpenAPI in CI | Traffic to undeclared versions; endpoints absent from spec |
| **API10 Unsafe Consumption of APIs** | Trusting partner data blindly | TLS everywhere; validate third-party data; redirect allow-list; timeouts | Outbound redirects to unknown hosts; anomalous partner payloads |

### Step 2.3 · Score and schedule

Reuse the risk register from the Cyber Security Guide: likelihood × impact, owner, due date.
Internet-facing BOLA on personal data is a "fix this week" item, not a backlog item.

---

## Stage 3 · Protect - the controls that matter

### 3.1 · Authenticate properly

**Step 3.1.1 · Choose the mechanism by use case.**

**Table 3 - Which credential for which caller.**

| Caller | Use | Avoid |
|---|---|---|
| User-delegated (web/mobile) | OAuth 2.1 / OIDC authorisation code + PKCE (S256) | Implicit grant, password grant |
| Service-to-service | Client credentials with private_key_jwt or mTLS | Long-lived static API keys |
| High-assurance B2B | mTLS (RFC 8705) + scopes | Shared symmetric secrets |
| Low-risk, non-user, per-client | API keys, rotated, scoped to read-only | API keys as user authentication |

RFC 9700 (OAuth 2.0 Security Best Current Practice, January 2025) is explicit: the resource
owner password grant "MUST NOT be used", and "Authorization servers MUST support PKCE". OAuth
2.1 is still a draft (draft-ietf-oauth-v2-1 as of December 2026) - follow RFC 9700 today.

**Step 3.1.2 · Keep tokens short-lived and audience-bound.** Access tokens in minutes, refresh
tokens rotated, `aud` validated, algorithm pinned (no `alg: none`, no HS/RS confusion).

**Step 3.1.3 · Manage keys like passwords.** No secrets in code or env dumps; a vault or managed
store; rotation on a schedule and on suspicion.

> **Verify.** A token from service A is rejected by service B (`aud` check). A login without
> MFA is denied. Expired tokens are rejected. `grep -r` the repo for keys: zero hits.

### 3.2 · Authorise every object and every function

This is where breaches happen (API1 and API5). Authentication says *who*; authorisation says
*what may they touch*.

**Step 3.2.1 · Object-level check on every ID.** Any ID from the client - path, query, body,
header - gets an ownership/permission check server-side against the authenticated principal.

**Step 3.2.2 · Function-level check on every route.** Deny by default; an explicit role or scope
per route and method; no "hidden" admin routes.

**Step 3.2.3 · Test with two tenants.** The only convincing test: log in as tenant A and try to
read tenant B's object. It must return 403/404.

**Figure 2 - The BOLA attack path: a valid token meets a missing object check.**

```mermaid
sequenceDiagram
  participant A as Attacker with valid token
  participant G as API Gateway
  participant S as Service
  A->>G: GET /api/invoices/1001
  G->>S: authenticated as user A
  S->>S: fetch invoice 1001 without owner check
  S-->>A: invoice 1002 data
  Note over S: Fix - filter by owner_id in the query
```

> **Code pattern.** `SELECT ... WHERE id = $1 AND owner_id = $2` - the ownership condition in the
> query, not in a post-fetch `if` that someone can forget. Never trust the client to send the
> owner ID.

### 3.3 · Validate input, constrain output

- **Input**: enforce the OpenAPI schema at the boundary - max lengths, array sizes, page size,
  reject unknown properties (Zod-style parse at the route). The schema is the contract.
- **Output**: allow-list response fields per endpoint (API3). Never serialise the database row
  directly.
- **Errors**: generic in production, detailed in logs with a request ID.

> **Verify.** Send an object with an extra `isAdmin: true` field - it must be rejected or ignored,
> never applied. Request `?page_size=1000000` - it must be capped.

### 3.4 · Resist abuse

- **Rate limits and quotas** per consumer and per route; return `429` with `Retry-After`.
- **Business-flow limits** for the flows attackers automate (registration, password reset,
  checkout, coupon redeem).
- **SSRF defence** for any endpoint that fetches a URL: allow-list egress, block link-local and
  cloud metadata addresses, disable redirects.

Gateway options: **Kong OSS** (rate-limiting plugin; the advanced plugin is Enterprise) or
**Apache APISIX** (`limit-count`; local counters multiply by instance count - use the `redis`
policy for a shared counter).

### 3.5 · Transport and secrets

TLS 1.3 (1.2 minimum), HSTS, no HTTP redirect on API routes (ASVS 4.1.2). End-to-end TLS to
resource servers is recommended (RFC 9700 §2.6). Secrets in a vault, referenced by ID.

### 3.6 · Gateway and inventory hygiene

A gateway (Kong OSS, APISIX, Envoy with `ext_authz`) centralises authentication, rate limits and
logging. Version paths (`/v1`), publish `Deprecation` and `Sunset` headers, and keep the inventory
from Step 1.1 alive - decommissioning dormant endpoints is a security control, not housekeeping.

### 3.7 · Log and monitor

Log structured fields: `timestamp, request_id, client_id, route, method, status, latency_ms,
bytes_out, authz_decision, user_agent`. Alert on:

- 401/403 spikes per client or IP
- 429 spikes
- p99 latency drift
- bytes_out per client (enumeration)
- new paths
- 5xx spikes after deploys

---

## Stage 4 · Test - put the checks in CI

**Figure 3 - A CI pipeline that gates on API security.**

```mermaid
flowchart LR
  A[Commit] --> B[Unit + contract tests]
  B --> C[Semgrep SAST]
  C --> D[Schemathesis from OpenAPI]
  D --> E[Trivy SCA / image scan]
  E --> F[Secret scan]
  F --> G[Merge]
  G --> H[Nightly ZAP baseline]
  H --> I[Manual BOLA/BFLA review]
  I --> J[Release]
```

**Table 4 - The gates, and what each is for.**

| Tool | Role | Gate |
|---|---|---|
| Schemathesis | Property-based tests generated from OpenAPI | PR: blocking; a run that tested nothing exits `2` |
| Semgrep | SAST for authz/validation patterns | PR: blocking on high |
| Trivy | SCA, container and IaC scanning | PR + nightly |
| Dependabot | Dependency updates | Always-on |
| OWASP ZAP | Baseline passive scan; active + authz via Automation Framework | Nightly + pre-release |
| ffuf | Endpoint/parameter fuzzing | Scheduled, staging only |
| Burp Suite Community | Manual triage | Manual |
| Contract tests | Schema diff / consumer-driven | PR: blocking |

**Manual authorisation review is not optional.** Automated scanners are bad at BOLA because they
do not know what "another tenant's object" means. Once per release: two accounts, two tenants,
walk every object-bearing endpoint.

> **Checklist - Test**
>
> - [ ] OpenAPI spec is the source of truth and tested in CI
> - [ ] Schemathesis runs and fails on error
> - [ ] SAST, SCA and secret scanning in the pipeline
> - [ ] Nightly ZAP baseline against staging
> - [ ] Two-tenant BOLA/BFLA walkthrough done this release
> - [ ] Rate limits verified with a load test
> - [ ] Alerts in 3.7 configured and tested

---

## Stage 5 · Respond - the API incident playbook

API incidents move fast and often involve a valid credential. The first hour:

1. **Revoke and rotate.** Kill the affected tokens/keys, rotate secrets, force re-auth.
2. **Block the client.** Rate-limit or block the offending consumer at the gateway.
3. **Preserve evidence.** Gateway and service logs, request IDs, body sizes, source IPs - hash
   before copying.
4. **Scope it.** Which objects were read? `bytes_out` and request counts per client tell you.
5. **Notify.** Per your legal and regulatory obligations (personal data mandates specific
   deadlines in many jurisdictions).
6. **Fix the class.** Patch the authz check, add the regression test, update the Top-10 mapping.

---

## Your first 30/60/90 days

| Days | Deliverables |
|---|---|
| 0-30 | Inventory of hosts/endpoints/versions; OpenAPI spec per service or a gap list; auth mechanism documented; MFA and token lifetime review; two-tenant BOLA test on the highest-value endpoint |
| 31-60 | Gateway in front (authn + rate limits); object/function authz fixed on the top endpoints; input validation at the boundary; structured logs + four alerts; Schemathesis/Semgrep/Trivy/Dependabot in CI |
| 61-90 | Nightly ZAP; manual authz walkthrough per release; deprecation register and Sunset headers; incident playbook drilled; SDK/spec published internally |

---

## The open-source toolbox

| Tool | Purpose | Licence note |
|---|---|---|
| Kong OSS / Apache APISIX / Envoy | API gateway | Apache-2.0 |
| Keycloak | Identity provider (OIDC) | Apache-2.0 |
| OpenAPI 3.1 + Zod | Contract and validation | Apache-2.0 / MIT |
| Schemathesis | Property-based API tests | MIT |
| Semgrep CE | SAST | LGPL-2.1 (engine) |
| Trivy | SCA / image / IaC | Apache-2.0 |
| OWASP ZAP | DAST | Apache-2.0 |
| ffuf | Fuzzing | Apache-2.0 |
| Burp Suite Community | Manual testing | Proprietary free edition |
| Vault / OpenBao | Secrets | BUSL 1.1 (Vault 1.15+) / MPL-2.0 (OpenBao) |

---

## Practice in this repository

The repository ships the **OWASP Lab 2025**, a deliberately vulnerable web/API application, as a safe local target. Run it with `pnpm install && pnpm start` (Node >= 24, `http://127.0.0.1:3000`) and never expose it.

API-relevant challenges: **A01** broken access control (`/api/accounts/:id` never checks `x-user` against the owner - the BOLA pattern from section 3.2), **A07** authentication failures (the JWT verifier honours `alg: none`), **A05-SQLi**, **A09** missing audit logging, and **LLM01**.

```bash
# A01: alice reads account 2, which belongs to bob
curl -s -H 'x-lab-request: 1' -H 'x-user: alice' http://127.0.0.1:3000/api/accounts/2
```

Then add the ownership check server-side and re-run it - it must fail. Install, evidence and safety details are in the appendix of the Open Source Cyber Security Guide.

---

## References

1. OWASP API Security Top 10:2023 - https://owasp.org/API-Security/editions/2023/en/0x00-header/
2. OWASP ASVS 5.0.0 - https://asvs.owasp.org/ (May 2025)
3. RFC 9700, Best Current Practice for OAuth 2.0 Security - https://www.rfc-editor.org/rfc/rfc9700.html (Jan 2025)
4. OAuth 2.1 draft - https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
5. CISA/ACSC/NSA advisory AA23-208A on IDOR - https://www.cisa.gov/news-events/cybersecurity-advisories/aa23-208a (Jul 2023)
6. T-Mobile Form 8-K - https://www.sec.gov/Archives/edgar/data/1283699/000119312523010949/d641142d8k.htm (19 Jan 2023)
7. Schemathesis CI documentation - https://schemathesis.readthedocs.io/en/stable/guides/cicd/
8. OWASP ZAP - https://www.zaproxy.org/
9. Kong / APISIX documentation - https://docs.konghq.com / https://apisix.apache.org/docs/

*This guide is general security advice, not a substitute for a professional assessment of your
specific environment.*
