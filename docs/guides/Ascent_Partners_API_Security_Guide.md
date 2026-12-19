---
title: Ascent Partners API Security Guide
subtitle: A practitioner's book on securing APIs - identify, plan, protect, test, respond
author: Ascent Partners
date: December 2026 · Version 2.0
layout: guide
pdf: Ascent_Partners_API_Security_Guide.pdf
description: A book-length Ascent Partners guide to securing APIs across the five-stage loop, with the OWASP API Top 10 as its backbone.
---

## About this book

APIs are where modern organisations keep their money, their customers and their automation - and
they are attacked at machine speed. This book is for the administrator, small engineering team or
security engineer who owns an API estate and needs to secure it without a dedicated AppSec
department.

It follows the same loop as the rest of this series: **Identify → Plan → Protect → Test →
Respond**, with **Govern** wrapped around it. Each stage ends with checks you can run and evidence
you can file. The technical baseline is the **OWASP API Security Top 10:2023** (the current edition
as of December 2026), with **OWASP ASVS 5.0.0** (May 2025) as the deeper verification standard.

> **Do this.** Treat every API endpoint as public until proven otherwise. The internet is full
> of scanners that already know the paths you forgot.

> **Verify.** If you cannot list an endpoint, with an owner and a spec, you cannot secure it -
> that is an Identify finding, not a documentation nit.

### Who this is for

| Reader | Start with |
|---|---|
| Developer or tech lead | Parts I, IV and V |
| Security engineer | Parts I, II, V and VI |
| IT lead or administrator | Parts II, III, VII and the appendices |
| Auditor or risk owner | Chapters 3, 9-11, the checklists and the glossary |

### How to use this book

1. Read Part I once. It sets the vocabulary (BOLA, BFLA, BOPLA) that the rest of the book uses.
2. Work Parts II-VI on one API estate at a time, highest-value endpoint first.
3. Use Appendix A as the control checklist, Appendix C as the authorisation test matrix and
   Appendix D as the incident-runbook template.

### Conventions

- **Do this.**, **Verify.**, **Risk.** and **Checklist** boxes are marked in bold.
- Tables are numbered where the text refers to them (Table 1, Table 2, …); the rest are inline.
- Figures are Mermaid diagrams.
- Commands are examples; check each tool's own documentation for current flags.
- This book is general security advice, not a substitute for a professional assessment of your
  specific environment, and not legal advice.

---

## Part I · Foundations

## 1 · Why APIs are different

- **They are designed to be called by machines**, so "unusual" behaviour (thousands of requests,
  one object ID after another) looks normal to the logs.
- **They carry valid credentials** in nearly every attack. Salt Labs' 1H 2026 telemetry reports
  that 99% of attack attempts come from authenticated sources, and 78% map to the OWASP API
  Security Top 10. Vendor telemetry is directional, not audited - but the direction matches
  every incident below.
- **They are forgotten.** Old versions, staging hosts and partner endpoints stay exposed long
  after the team that built them has moved on.
- **They are the product.** For many organisations the API *is* the business, so an outage or a
  data leak is not an IT incident but a business one.

### 1.1 Real breaches, and the control that would have helped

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

The pattern across all three: the breach was not a clever exploit. It was a missing check on an
endpoint nobody was watching.

### 1.2 The API estate

An "API estate" is every interface your organisation exposes or consumes: REST, GraphQL, gRPC,
SOAP, WebSocket, webhooks, mobile backends, partner integrations, internal service-to-service calls.
Each has an owner, a version, a data classification and a lifecycle. Most breaches happen on the
part of the estate that is not in anyone's inventory.

> **Verify.** Ask three engineers "how many APIs do we run?" Write down the three answers. The
> spread is your inventory gap.

---

## 2 · The API threat model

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

### 2.1 The four questions per request

For any request, the service must answer:

- **Who is calling?** (Authentication - a verified principal, not a claim.)
- **What may they do?** (Function-level authorisation.)
- **Which objects may they touch?** (Object-level authorisation.)
- **How much, how fast?** (Rate, quota, size limits.)

If a request reaches the database without all four answers, the database is the security boundary
- which means there is none.

### 2.2 The attacker's view

An attacker with a valid token looks exactly like a customer. What distinguishes them is
*behaviour*: volume, sequence, breadth of object IDs, unusual hours, automation fingerprints. That
is why detection (chapter 17) and object-level authorisation are the same fight.

> **Verify.** Take one endpoint and write the four answers on a card. Give the card to a
> developer who did not write it and ask them to find the check in the code for each.

---

## 3 · The OWASP API Security Top 10 in depth

**Table 1 - The OWASP API Security Top 10:2023, with the defence and the detection signal.**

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

### 3.1 BOLA (API1) - the breach you will actually have

Broken Object Level Authorisation happens when the endpoint accepts an object ID and checks only
that the caller is logged in. The fix is one line in the query (`AND owner_id = $2`) and one habit
in review (every ID from the client is checked). It is first because it is both the most common
and the most damaging.

### 3.2 Broken authentication (API2)

Common shapes: weak login rate limiting, credential stuffing without MFA, JWT validation bugs
(`alg: none`, algorithm confusion, missing `exp`/`aud`), password-reset token leakage, and API keys
treated as user identity.

### 3.3 BOPLA (API3) - property-level

The response returns fields the caller should not see (`internal_notes`, `ssn`, `role`), or the
request body is bound straight to the model so a caller can set `role`. Fix on both sides:
allow-list the response, reject unknown input.

### 3.4 Resource consumption (API4) and business flows (API6)

These are the availability and economics risks. Cap everything a client controls: page size, file
size, array length, query complexity, expensive filters. Then cap the business flows - the ones
that cost you money when automated.

### 3.5 BFLA (API5) and inventory (API9)

Function-level authorisation is per-route and per-method, deny-by-default. Inventory is its
prerequisite: you cannot protect an admin route you forgot you had.

### 3.6 SSRF (API7) and unsafe consumption (API10)

Any endpoint that fetches a URL on the user's behalf is an SSRF candidate: webhooks, image import,
PDF generation, link previews. Allow-list egress and block metadata addresses. On the consumption
side, a partner API is untrusted input; validate it like a user request.

### 3.7 Misconfiguration (API8)

Defaults are insecure: debug endpoints, verbose errors, permissive CORS, `TRACE` enabled, default
accounts. A hardened baseline plus drift detection catches what a code review misses.

> **Verify.** For each Top 10 item, write one line: "In our estate this would look like … and the
> check is …". If you cannot, that item is unreviewed.

---

## Part II · Identify

## 4 · The API inventory

You cannot protect an endpoint you do not know exists. An API inventory is one row per endpoint,
per host, per version.

### 4.1 Enumerate hosts and versions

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

### 4.2 What to record per endpoint

Owner, version, exposure (public/partner/internal), data classes it returns, authentication
method, rate limits, spec location, deprecation date, and the downstream services it calls.

### 4.3 Shadow APIs

Shadow APIs are endpoints that exist in traffic but in no spec - the mobile app calls them, an
old integration uses them, someone deployed a debug route. Find them by comparing gateway access
logs to the inventory, and by parsing mobile app traffic. Then either document them or kill them.

### 4.4 Authentication mechanisms

For each API: OAuth/OIDC, API key, mTLS, session cookie - and where tokens are issued, how long
they live, and what scopes exist. Draw one diagram per auth flow; the flow is where the bugs are.

### 4.5 Third-party APIs consumed

APIs you *consume* are part of your attack surface too (API10): partner APIs feed your database,
your LLM, your email. List them, with what data you send them and what you do with their response.

### 4.6 Data classification

Per endpoint, record what data it returns and accepts: public, internal, personal, financial,
regulated. This drives the classification in chapter 5 and the retention rules.

> **Checklist - Identify**
>
> - [ ] Host + version inventory reconciled with DNS and traffic
> - [ ] OpenAPI spec per service, or an explicit "spec missing" finding
> - [ ] Auth mechanism documented per API
> - [ ] Data classes per endpoint
> - [ ] Third-party APIs consumed listed
> - [ ] Shadow APIs found by log reconciliation and resolved

---

## Part III · Plan

## 5 · Classify and prioritise

### 5.1 A classification that drives the queue

**Table 2 - A simple classification that drives the queue.**

| Class | Example | Minimum bar |
|---|---|---|
| Public, read-only | Marketing content | Rate limits, WAF, schema validation |
| Authenticated, personal data | Customer profile | Object-level authz, short-lived tokens, full logging |
| Authenticated, money/privileged | Payments, admin, transfers | mTLS or step-up auth, strict authz tests, anomaly alerts |
| Partner / machine-to-machine | B2B integrations | mTLS or client credentials, scoped keys, contract tests |
| Internal only | Service-to-service | Network policy, mTLS, still authenticated |

### 5.2 Score and schedule

Reuse a standard risk register: likelihood × impact, owner, due date. Then apply two overrides:

- **Internet-facing BOLA on personal data is "fix this week"**, not a backlog item.
- **Anything that can move money or delete data needs its authz tests before its next release.**

### 5.3 Ownership and policy

Each API needs an owner (a team, not a person who may leave), a documented policy for who may call it, and an SLA for fixing findings. Write the policy down: which classes may be internet-facing, what authentication each class needs, what logging is mandatory.

### 5.4 The roadmap

Sequence by exposure × data sensitivity × ease of fix. A common order: inventory → authz on the top five endpoints → gateway rate limits → logging and alerts → CI tests → the rest.

> **Verify.** Sort your endpoints by classification and confirm the top of the list matches where you would spend next week.

---

## Part IV · Protect

## 6 · Authentication

### 6.1 Choose the mechanism by use case

**Table 3 - Which credential for which caller.**

| Caller | Use | Avoid |
|---|---|---|
| User-delegated (web/mobile) | OAuth 2.1 / OIDC authorisation code + PKCE (S256) | Implicit grant, password grant |
| Service-to-service | Client credentials with private_key_jwt or mTLS | Long-lived static API keys |
| High-assurance B2B | mTLS (RFC 8705) + scopes | Shared symmetric secrets |
| Low-risk, non-user, per-client | API keys, rotated, scoped to read-only | API keys as user authentication |

RFC 9700 (OAuth 2.0 Security Best Current Practice, January 2025) is explicit: the resource owner
password grant "MUST NOT be used", and "Authorization servers MUST support PKCE". OAuth 2.1 is
still a draft (draft-ietf-oauth-v2-1 as of December 2026) - follow RFC 9700 today.

### 6.2 Tokens

- **Short-lived**: access tokens in minutes; refresh tokens rotated on use.
- **Audience-bound**: validate `aud` so a token for service A is useless at service B.
- **Algorithm-pinned**: reject `alg: none`, reject algorithm confusion (HS256 accepted where RS256
  is expected), and validate `exp`, `nbf` and `iss`.
- **Revocable**: know how a stolen token is killed (short life, denylist, or introspection).

### 6.3 Keys and secrets

No secrets in code or environment dumps; a vault or managed store; rotation on a schedule and on
suspicion. A key is a password with no lockout.

### 6.4 Session and cookie APIs

If the API uses cookies: `HttpOnly`, `Secure`, `SameSite`, anti-CSRF tokens for state-changing requests, and a rotation on privilege change.

> **Verify.** A token from service A is rejected by service B (`aud` check). A login without MFA
> is denied. Expired tokens are rejected. `grep -r` the repo for keys: zero hits.

---

## 7 · Authorisation

This is where breaches happen (API1 and API5). Authentication says *who*; authorisation says
*what may they touch*.

### 7.1 Object-level check on every ID

Any ID from the client - path, query, body, header - gets an ownership/permission check
server-side against the authenticated principal.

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

### 7.2 Function-level check on every route

Deny by default; an explicit role or scope per route and method; no "hidden" admin routes. Put the check in middleware that wraps the route, so a new route cannot be born unprotected (or is born denied).

### 7.3 Property-level

Allow-list response fields per endpoint; reject unknown input fields; never bind the request body directly to the database model.

### 7.4 Test with two tenants

The only convincing test: log in as tenant A and try to read tenant B's object. It must return 403/404. Automate it (Appendix C); chapter 20 runs the full walk.

### 7.5 The authorisation matrix

Write it down: principals (anonymous, user, admin, partner) × resources × actions. Then assert the matrix in tests. The matrix is also the design review - gaps show up as empty cells.

> **Verify.** Two accounts, two tenants, every object-bearing endpoint. Any 200 on another tenant's object is a release blocker.

---

## 8 · Input validation and output handling

### 8.1 Input

- Enforce the OpenAPI schema at the boundary: max lengths, array sizes, page size, enum values,
  formats.
- Reject unknown properties (a strict parse, e.g. Zod `.strict()`), so a caller cannot smuggle
  fields.
- Validate semantic constraints too: this account ID belongs to this user, this amount is within
  limits, this state transition is legal.

### 8.2 Output

- Allow-list response fields per endpoint (API3). Never serialise the database row directly.
- Errors: generic in production, detailed in logs with a request ID.
- Encode per sink if the API returns HTML or is embedded in one.

### 8.3 Content types and parsing

Reject unexpected content types, cap body size, and do not deserialise untrusted formats (pickle,
Java serialisation, YAML with unsafe loaders) without a safe mode.

> **Verify.** Send an object with an extra `isAdmin: true` field - it must be rejected or ignored,
> never applied. Request `?page_size=1000000` - it must be capped.

---

## 9 · Abuse resistance and resource limits

### 9.1 Limits

- **Rate limits and quotas** per consumer and per route; return `429` with `Retry-After`.
- **Size limits** on body, page size, upload, array length and query complexity (GraphQL depth and
  cost).
- **Timeouts** and concurrency caps to the downstream.
- **Cost budgets** for anything that calls a paid dependency (LLM, SMS, email, maps).

### 9.2 Business-flow limits

For the flows attackers automate (registration, password reset, checkout, coupon redeem),
add timing checks, CAPTCHA or proof-of-work where the UX allows, device fingerprinting, and
velocity limits per identity and per IP.

### 9.3 SSRF defence

For any endpoint that fetches a URL: allow-list egress, block link-local and cloud metadata
addresses (`169.254.169.254`, `fd00:ec2::254`), disable redirects (or re-validate each hop), and
never echo the raw fetched response.

Gateway options: **Kong OSS** (rate-limiting plugin; the advanced plugin is Enterprise) or
**Apache APISIX** (`limit-count`; local counters multiply by instance count - use the `redis`
policy for a shared counter).

> **Verify.** Run a load test at 2× your limit and confirm 429s with `Retry-After`, no 5xx, and no queue growth beyond your cap.

---

## 10 · Transport, secrets and headers

- TLS 1.3 (1.2 minimum), HSTS, no HTTP redirect on API routes (ASVS 4.1.2).
- End-to-end TLS to resource servers is recommended (RFC 9700 §2.6).
- Secrets in a vault, referenced by ID; never in logs or error messages.
- Security headers where they apply: `Cache-Control: no-store` on sensitive responses, CORS restricted to known origins, no wildcard with credentials.
- Remove `Server`/`X-Powered-By` version banners.

> **Verify.** `curl -sI` a sensitive endpoint: no `Server` version, `no-store`, and a CORS origin that is not `*` when credentials are allowed.

---

## 11 · Gateway and inventory hygiene

A gateway (Kong OSS, APISIX, Envoy with `ext_authz`) centralises authentication, rate limits and
logging. Version paths (`/v1`), publish `Deprecation` and `Sunset` headers, and keep the inventory
from chapter 4 alive - decommissioning dormant endpoints is a security control, not housekeeping.

Rules that keep an estate from rotting:

- One public entry point per environment; internal services are not directly reachable.
- Every route in the gateway is in the inventory and the spec.
- Old versions get a Sunset date and then actually stop.
- Staging is not public; if it must be, it is authenticated.

> **Verify.** `dig` every API hostname you own and check each one answers only through the gateway. Any direct-to-service response is an inventory finding.

---

## 12 · GraphQL

GraphQL moves the risk around: one endpoint, many operations.

- **Introspection** in production is often a finding; disable it or gate it.
- **Depth and cost limits** - a query can be an amplification attack.
- **Field-level authorisation** - each resolver returning an object checks ownership, like BOLA.
- **Batched and aliased queries** multiply a request; cap them.
- **Persisted queries** allow-list the operations the client may send.
- Reject mutations that change server-side state without the same checks as REST.

> **Verify.** Send a deeply nested query and an aliased batch of 1000. Both must be refused by cost limits, not by luck.

---

## 13 · gRPC, WebSockets and event APIs

- **gRPC**: mTLS or token metadata, per-method authorisation, message size caps, deadlines. Reflection off in production.
- **WebSockets**: authenticate at the handshake *and* authorise each message; validate origin; cap message size and rate; re-authenticate on expiry.
- **Webhooks (inbound)**: verify the signature (HMAC with a timestamp, reject replays), then validate the payload.
- **Webhooks (outbound)**: treat the destination as untrusted - it is a URL from a partner or user, so it is an SSRF and a redirect risk.
- **Queues/events**: authenticate producers and consumers; do not trust the payload because it came from the broker.

> **Verify.** Connect a WebSocket, let the token expire, and send a message. It must be refused.

---

## 14 · File upload and download

- Cap size and type; sniff the real type, do not trust `Content-Type`.
- Store outside the web root with a generated name; serve through an authorised endpoint.
- Scan for malware where the file is shared onward.
- Never let a user-chosen filename reach a path (`../../etc/passwd`).
- Download endpoints are object-level authorisation endpoints too (BOLA).

> **Verify.** Upload a `.pdf` that is really an HTML file, and a file named `../x`. Both must be handled safely.

---

## 15 · CORS, CSRF and browser-facing APIs

- CORS: an explicit origin allow-list; `Access-Control-Allow-Credentials` never with `*`.
- CSRF: if the API authenticates with cookies, state-changing requests need a CSRF token or `SameSite` plus origin checks.
- Do not put tokens in URLs (logs, referrers, history).

> **Verify.** Send a state-changing request from a foreign origin with a cookie - it must be refused.

---

## 16 · Logging and monitoring

Log structured fields: `timestamp, request_id, client_id, route, method, status, latency_ms,
bytes_out, authz_decision, user_agent`. Alert on:

- 401/403 spikes per client or IP
- 429 spikes
- p99 latency drift
- bytes_out per client (enumeration)
- new paths
- 5xx spikes after deploys

Logs hold personal data: set a retention window, redact tokens and bodies, and restrict access. A request ID that ties gateway, service and database logs together is the single most useful field in an investigation.

> **Verify.** Take one request ID and find it in the gateway, service and database logs. If any hop cannot, your incident investigation will be slow.

---

## 17 · Detection and abuse analytics

- Per-token object-ID entropy: one token reading hundreds of sequential IDs is BOLA in progress.
- Peer-group comparison: a client's request mix vs others on the same route.
- Outbound egress from the API to new destinations (SSRF, exfiltration).
- Spend and SMS/email velocity (denial of wallet).
- New user-agent or client version spikes.

Start with three rules, tune them, review monthly.

> **Verify.** For each rule, produce the alert from a synthetic event and say who responds.

---

## Part V · Test

## 18 · Contract and property-based testing

The OpenAPI spec is the contract. Test it in two directions:

- **Contract tests**: the implementation matches the spec (status codes, schemas, required fields,
  error shapes), and the spec matches what consumers expect (consumer-driven contracts).
- **Property-based tests** (Schemathesis): generate requests from the spec and assert invariants -
  no 5xx, response matches schema, no data leaks in error messages.

```bash
# Example - see Schemathesis docs for current flags
schemathesis run openapi.json --url http://127.0.0.1:8080 --checks all
```

A run that tested nothing is a failure: configure it to exit non-zero when no operation was
exercised.

> **Verify.** Break one response schema deliberately; the contract test must fail.

---

## 19 · Fuzzing and DAST

- **Fuzzing** (ffuf, wfuzz): parameters, headers, path segments, with a wordlist and a filter that
  ignores the boring responses. Staging only, rate-limited.
- **DAST** (OWASP ZAP): baseline passive scan on every deploy; active scan and authenticated scan
  before release; the ZAP Automation Framework for a repeatable plan.
- **API-specific**: schema fuzzing (invalid types, huge values, unicode, nulls), mass assignment
  probes, and content-type confusion.

Authenticated scans find far more - but the credentials are the risk. Use a dedicated scan account with least privilege, and keep its token out of logs.

> **Verify.** Run the DAST scan with and without authentication. The difference in findings is the value of the auth setup.

---

## 20 · Authorisation testing

Automated scanners are bad at BOLA because they do not know what "another tenant's object" means.
This test is manual or purpose-built, once per release:

1. Two accounts in two tenants, each with a few objects.
2. For every object-bearing endpoint: as tenant A, request tenant B's object by ID.
3. Expect 403/404 - never 200, and never a different object's 200.
4. Repeat for function-level: as a normal user, call every admin route.
5. Record the matrix result (Appendix C).

Do it with a script that walks the spec, so "every endpoint" is not a wish.

> **Verify.** The matrix has a row for every endpoint and a cell for every principal, with no empty cells.

---

## 21 · SAST, SCA and secret scanning

- **SAST** (Semgrep): authz patterns, injection sinks, hardcoded secrets, unsafe deserialisation.
- **SCA** (Trivy, osv-scanner, Dependabot): dependencies, container images, IaC.
- **Secret scanning** (gitleaks): the repository and the CI history, not just the working tree.

These find the classes of bug that are cheap to find statically; they do not replace the authz walk.

---

## 22 · Putting the gates in CI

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

**Manual authorisation review is not optional** - chapter 20 owns the two-tenant walk and
Appendix C is its matrix.

### 22.1 Release criteria

A release is allowed when the PR gates pass, the nightly scan has no new high findings, the authz
matrix is complete for the release's endpoints, and the inventory and spec are current. An override
is logged with an owner.

> **Checklist - Test**
>
> - [ ] OpenAPI spec is the source of truth and tested in CI
> - [ ] Schemathesis runs and fails on error
> - [ ] SAST, SCA and secret scanning in the pipeline
> - [ ] Nightly ZAP baseline against staging
> - [ ] Two-tenant BOLA/BFLA walkthrough done this release
> - [ ] Rate limits verified with a load test
> - [ ] Alerts in chapter 16 configured and tested

---

## Part VI · Respond

## 23 · The API incident playbook

API incidents move fast and often involve a valid credential. The first hour:

1. **Revoke and rotate.** Kill the affected tokens/keys, rotate secrets, force re-auth.
2. **Block the client.** Rate-limit or block the offending consumer at the gateway.
3. **Preserve evidence.** Gateway and service logs, request IDs, body sizes, source IPs - hash
   before copying.
4. **Scope it.** Which objects were read? `bytes_out` and request counts per client tell you.
5. **Notify.** Per your legal and regulatory obligations (personal data mandates specific
   deadlines in many jurisdictions).
6. **Fix the class.** Patch the authz check, add the regression test, update the Top-10 mapping.

### 23.1 Scenario playbooks

| Scenario | First move | Then |
|---|---|---|
| BOLA enumeration | Revoke the token; block the client | Count objects read; notify if personal data |
| Leaked API key | Rotate the key; check its usage | Scope the damage; add abuse rules |
| SSRF to metadata | Block egress; rotate cloud credentials | Check for credential use |
| Auth bypass (JWT bug) | Disable the accepting service; rotate signing keys | Force re-auth; audit tokens |
| Third-party API compromise | Pause the integration | Validate stored data; notify the partner |
| DDoS / cost attack | Rate-limit and cache | Contact the upstream; review limits |

### 23.2 Forensics

Keep the raw logs and a timeline. A request ID chain (gateway → service → database) is your best evidence. Record the token IDs (hashed), not the tokens.

### 23.3 After

A short post-incident note: timeline, root cause, which control missed it, the regression test, and the inventory update.

> **Verify.** Tabletop one scenario. Time "revoke the token" and "block the client" - each should be minutes with a named person who can do it.

---

## Part VII · Run it

## 24 · Your first 30/60/90 days

| Days | Deliverables |
|---|---|
| 0-30 | Inventory of hosts/endpoints/versions; OpenAPI spec per service or a gap list; auth mechanism documented; MFA and token lifetime review; two-tenant BOLA test on the highest-value endpoint |
| 31-60 | Gateway in front (authn + rate limits); object/function authz fixed on the top endpoints; input validation at the boundary; structured logs + four alerts; Schemathesis/Semgrep/Trivy/Dependabot in CI |
| 61-90 | Nightly ZAP; manual authz walkthrough per release; deprecation register and Sunset headers; incident playbook drilled; SDK/spec published internally |

---

## 25 · A maturity model

| Level | Name | What it looks like |
|---|---|---|
| 1 | Ad hoc | No inventory; authz fixed when someone notices; no tests |
| 2 | Repeatable | Inventory exists; authz checks on some endpoints; basic logging |
| 3 | Defined | Spec per service; CI gates; authz matrix per release; incident playbook |
| 4 | Managed | Metrics; abuse analytics; gateway centralisation; sunset process |
| 5 | Optimising | Continuous testing; threat-model updates from incidents; external audit |

Most teams with a handful of APIs sit at level 1-2. Level 3 is the realistic first-year target.

---

## 26 · Metrics and reporting

- **Coverage**: % of endpoints in the inventory with a spec and an owner.
- **Authz**: % of object-bearing endpoints covered by the two-tenant test.
- **Quality**: open findings by severity and age; mean time to fix.
- **Testing**: CI pass rate; % of releases with a completed authz matrix.
- **Exposure**: number of public endpoints; number of deprecated-but-live versions.
- **Detection**: alerts fired; mean time to acknowledge.

---

## Appendices

## Appendix A · Control checklist

- [ ] Inventory per host/version, reconciled with traffic (ch. 4)
- [ ] Spec exists per service (ch. 4, 18)
- [ ] Classification and owner per endpoint (ch. 5)
- [ ] OAuth/OIDC with PKCE; short-lived, audience-bound tokens (ch. 6)
- [ ] Object-level authz on every ID; function-level on every route (ch. 7)
- [ ] Input schema enforced; response allow-listed (ch. 8)
- [ ] Rate, size, cost and business-flow limits (ch. 9)
- [ ] TLS, HSTS, security headers, vaulted secrets (ch. 10)
- [ ] Gateway in front; old versions sunset (ch. 11)
- [ ] GraphQL depth/cost limits, field authz (ch. 12)
- [ ] gRPC/WS/webhook auth and limits (ch. 13)
- [ ] Upload/download constraints (ch. 14)
- [ ] CORS/CSRF correct for browser clients (ch. 15)
- [ ] Structured logs, retention, alerts (ch. 16)
- [ ] Abuse analytics (ch. 17)
- [ ] Contract + property tests; DAST; SAST/SCA/secrets in CI (ch. 18-22)
- [ ] Two-tenant authz matrix per release (ch. 20, Appendix C)
- [ ] Incident playbook drilled (ch. 23)

## Appendix B · OpenAPI hardening

- Every response has a schema (no `additionalProperties: true` on sensitive objects).
- Every parameter has `maxLength`/`maximum`/enum where it can.
- Error responses are documented and generic.
- Security schemes declared per operation; no operation inherits "none" by accident.
- Cite the spec in the repo and generate the client from it.

## Appendix C · Authorisation test matrix

```text
| endpoint | method | anonymous | user A | user A (tenant B object) | admin | partner |
|----------|--------|-----------|--------|--------------------------|-------|---------|
| /v1/x    | GET    | 401       | 200    | 403/404                  | 200   | 200     |
```

Fill every cell with the expected code, then assert it. An empty cell is an untested decision.

## Appendix D · Incident runbook template

```text
Title:            <what happened>
Start / detected: <time / how>
Systems:          <API, version, environment>
Data at risk:     <classes, volume estimate>
Containment:      <token revoked? client blocked? capability disabled? by whom, when>
Scope evidence:   <request ids, bytes_out, object ids>
Notification:     <who, when, obligation>
Root cause:       <the missing control>
Regression test:  <test name>
Follow-ups:       <inventory, docs, training>
```

## Appendix E · Glossary

- **BOLA** - broken object level authorisation (API1).
- **BFLA** - broken function level authorisation (API5).
- **BOPLA** - broken object property level authorisation (API3).
- **Consumer** - the client calling an API.
- **Contract** - the OpenAPI (or gRPC/protobuf) description of an API.
- **DAST/SAST/SCA** - dynamic, static and software-composition analysis.
- **mTLS** - mutual TLS; both sides present certificates.
- **PKCE** - proof key for code exchange, required for public OAuth clients.
- **Shadow API** - an endpoint live in traffic but absent from the inventory.
- **SSRF** - server-side request forgery (API7).
- **Tenant** - an isolated customer/organisation boundary.
- **Token** - the credential a caller presents; validate, do not trust.

## Appendix F · The open-source toolbox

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

## Appendix G · Practice in this repository

The repository ships the **OWASP Lab 2025**, a deliberately vulnerable web/API application, as a
safe local target. Run it with `pnpm install && pnpm --filter owasp-lab start` (Node >= 24,
`http://127.0.0.1:3000`) and never expose it.

API-relevant challenges: **A01** broken access control (`/api/accounts/:id` never checks `x-user`
against the owner - the BOLA pattern from chapter 7), **A07** authentication failures (the JWT
verifier honours `alg: none`), **A05-SQLi**, **A09** missing audit logging, and **LLM01**.

```bash
# A01: alice reads account 2, which belongs to bob
curl -s -H 'x-lab-request: 1' -H 'x-user: alice' http://127.0.0.1:3000/api/accounts/2
```

Then add the ownership check server-side and re-run it - it must fail. Install, evidence and safety
details are in the appendix of the Open Source Cyber Security Guide.

## Appendix H · References

1. OWASP API Security Top 10:2023 - https://owasp.org/API-Security/editions/2023/en/0x00-header/
2. OWASP ASVS 5.0.0 - https://asvs.owasp.org/ (May 2025)
3. RFC 9700, Best Current Practice for OAuth 2.0 Security - https://www.rfc-editor.org/rfc/rfc9700.html (Jan 2025)
4. OAuth 2.1 draft - https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
5. CISA/ACSC/NSA advisory AA23-208A on IDOR - https://www.cisa.gov/news-events/cybersecurity-advisories/aa23-208a (Jul 2023)
6. T-Mobile Form 8-K - https://www.sec.gov/Archives/edgar/data/1283699/000119312523010949/d641142d8k.htm (19 Jan 2023)
7. Schemathesis CI documentation - https://schemathesis.readthedocs.io/en/stable/guides/cicd/
8. OWASP ZAP - https://www.zaproxy.org/
9. Kong / APISIX documentation - https://docs.konghq.com / https://apisix.apache.org/docs/
10. OWASP Web Security Testing Guide - https://owasp.org/www-project-web-security-testing-guide/

*This guide is general security advice, not a substitute for a professional assessment of your
specific environment.*
