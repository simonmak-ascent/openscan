---
layout: default
title: "OWASP Top 10:2025 Security Scanner — Map Findings by CWE"
description: "Map SAST, secrets, dependency and IaC findings to OWASP Top 10:2025 via CWE. OpenScan runs 24 open-source security tools locally and exports JSON, SARIF and PDF reports."
---
# OWASP Top 10:2025 scanner with CWE mapping

OpenScan wraps 24 open-source security tools behind one finding schema and maps findings to the
**OWASP Top 10:2025** (A01–A10 plus LLM01 for prompt injection). It is a local scanner: it does not
upload findings, and OpenScan is **not certified against any standard and does not claim to be
compliant**.

## The 11 mapped ids

| id | OWASP Top 10:2025 category |
|---|---|
| A01 | Broken Access Control (incl. SSRF) |
| A02 | Security Misconfiguration |
| A03 | Software Supply Chain Failures |
| A04 | Cryptographic Failures |
| A05 | Injection |
| A06 | Insecure Design |
| A07 | Authentication Failures |
| A08 | Software or Data Integrity Failures |
| A09 | Security Logging & Alerting Failures |
| A10 | Mishandling of Exceptional Conditions |
| LLM01 | Prompt Injection |

## How mapping works

- Each plugin returns a `RawFinding` with an optional CWE list or an explicit `owasp` override
  (for example the lab's `LLM01` challenge).
- `mapOwasp` checks an explicit override first, then maps the first matching CWE through a
  project-maintained CWE → OWASP Top 10:2025 crosswalk in `src/core/owasp.ts`.
- A finding with no override and no mapped CWE stays **unmapped** and is counted as unmapped in the
  report summary — OpenScan never guesses.
- The crosswalk is maintained by this project; it is not an official OWASP 2025 CWE mapping and
  does not use MITRE's CWE view for the OWASP Top 10:2025.
- Some adapters do not extract CWE ids from their tools' output, so their findings stay unmapped;
  see the [tool catalogue](tools.html) for each adapter's behaviour.

For the ASVS 5.0 Level 1/2 view, see [OWASP ASVS coverage](owasp-asvs.html). The landing overview is
at [OpenScan · OWASP mapping](index.html#owasp).

## FAQ

### Does OpenScan certify OWASP Top 10:2025 or ASVS compliance?

No. OpenScan maps findings to OWASP Top 10:2025 and is not certified or compliant against any
standard. ASVS coverage reports carry `reported`, `checked-no-finding` and `not-covered` states and
are never a compliance certificate.

### What happens when a finding has no CWE?

It is reported as **unmapped** and counted in the summary. OpenScan never invents an OWASP category
for a finding.

### Is the CWE → OWASP mapping official?

No. It is a project-maintained heuristic table in `src/core/owasp.ts`; the OWASP Top 10:2025
catalogue lives at <https://owasp.org/Top10/2025/>.

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "Does OpenScan certify OWASP Top 10:2025 or ASVS compliance?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "No. OpenScan maps findings to OWASP Top 10:2025 and is not certified or compliant against any standard."
      }
    },
    {
      "@type": "Question",
      "name": "What happens when a finding has no CWE?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "It is reported as unmapped and counted in the summary. OpenScan never guesses an OWASP category."
      }
    },
    {
      "@type": "Question",
      "name": "Is the CWE to OWASP mapping official?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "No. It is a project-maintained heuristic table in src/core/owasp.ts. The OWASP Top 10:2025 catalogue lives at https://owasp.org/Top10/2025/."
      }
    }
  ]
}
</script>
