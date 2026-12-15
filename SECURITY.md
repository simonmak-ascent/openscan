# Security policy

## Reporting a vulnerability

Open a private security advisory on the GitHub repository
(https://github.com/simonmak-ascent/openscan/security/advisories/new). Do not open a public issue
for a vulnerability.

Please include: what you found, how to reproduce it, the affected file or version, and the impact
you expect.

We aim to acknowledge a report within **14-day** response period (a 14-day target from receipt) and
to agree a disclosure timeline with the reporter before publishing a fix.

## Scope

- OpenScan runs locally; its web UI binds `127.0.0.1` only and is read-only.
- Plugins are trusted local code by design: a malicious plugin is not a vulnerability in OpenScan.
- The `targets/owasp-lab/` application is **intentionally vulnerable** and is out of scope. Never
  deploy it or report its deliberate weaknesses.
- Secrets found in scanned targets are redacted in findings but remain in `.openscan/` raw evidence,
  which is gitignored and written private (0700/0600).
