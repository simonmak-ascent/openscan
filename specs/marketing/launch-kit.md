# OpenScan launch kit

**Depth: cross-cutting.** Operator-ready copy for the channels `docs/marketing.md` prioritises, plus
the 30-day calendar, UTM links and the measurement snapshot. Nothing here is posted automatically:
every channel action is operator-gated (the plan forbids automated posting).

Ground rules (from `docs/marketing.md`): never claim OWASP endorsement, certification or compliance;
no detection-superiority or benchmark claims; no invented stars, downloads, users or testimonials;
installs are not users; one channel at a time so referrers stay attributable.

## Positioning (one line each)

- **One-liner:** OpenScan runs a catalogue of open-source security tools locally and folds their
  output into one finding schema mapped to OWASP Top 10:2025, with JSON, SARIF and PDF reports.
- **For whom:** developers and small security teams who already run semgrep/trivy/gitleaks by hand
  and want one reproducible run, one report and one CI gate.
- **Wedge (credible, not a superiority claim):** the orchestration and the OWASP Top 10:2025
  reporting layer over scanners teams already use - not another scanner.
- **Try without signup:** `pnpm dlx @simonmak-ascent/openscan doctor`, then
  `pnpm dlx @simonmak-ascent/openscan scan --target . --format json`.

## 30-day calendar (one channel per week, then compound)

| when | action | owner | UTM campaign |
|---|---|---|---|
| T-7 | Verify the Pages site, sitemap, npm metadata and the social preview upload | operator | - |
| T-0 | GitHub release notes + Discussions launch post | operator | `launch-discussions` |
| T+7 | Show HN submission (author present, no upvote requests) | operator | `launch-hn` |
| T+14 | dev.to technical article with canonical link back to the docs | operator | `launch-devto` |
| T+21 | r/devsecops lesson-style post | operator | `launch-reddit` |
| T+28 | OWASP Slack listen-first + chapter talk proposal | operator | `launch-owasp` |
| after T+30 | Mastodon/Bluesky, awesome-list PRs where the gates pass, follow-up Discussion, snapshot review | operator | `launch-mastodon`, `launch-followup` |

One channel per week keeps referrers attributable (the rule in `docs/marketing.md`); the UTM
campaign column is the per-channel key when a week has more than one post.

## Draft copy

### Show HN

Title: `Show HN: OpenScan - run 62 open-source security tools locally, one OWASP Top 10 report`

Body:

> OpenScan is a local CLI that wraps a catalogue of open-source scanners (SAST, secrets,
> dependencies, container/IaC, DAST) behind a plugin contract: each command adapter is an argv array
> plus a parser and nothing goes through a shell; a few tools are in-process code plugins. Every finding lands in one schema, is mapped to OWASP Top 10:2025 through
> CWE where a mapping exists (unmapped stays unmapped, it is counted, never guessed), and the run
> writes JSON, SARIF and a deterministic PDF plus a trace of every step.
>
> Things I care about: it never installs tools (a missing binary is one `plugin-unavailable`
> finding quoting the install hint), secrets are redacted in findings and kept only in evidence,
> and the CLI has no telemetry. There is a deliberately vulnerable lab target in the repo if you
> want to see real exploit findings.
>
> Try it: `pnpm dlx @simonmak-ascent/openscan doctor`. Docs: the README and the OWASP mapping page.
> Feedback welcome, especially on adapters you would want next. Happy to answer anything.

Do not: ask for upvotes, post and leave, or repost the same link.

### GitHub Discussions - launch post

Title: `OpenScan 1.0 is out: what it does, how to try it, what I would like feedback on`

> OpenScan runs a catalogue of open-source security tools locally and normalises their findings
> into one OWASP Top 10:2025-mapped report (JSON, SARIF, PDF), with a pluggable adapter contract.
> Try: `pnpm dlx @simonmak-ascent/openscan doctor`, then scan any project directory.
> I would like feedback on: which adapters are missing for your stack, whether the SARIF output
> uploads cleanly to your code-scanning setup, and anything confusing in the docs.
> Honest limits: not certified against any standard, some tools refresh their databases online,
> and it is not a sandbox.

Pinned Discussion title: `How did you find OpenScan?` (discovery attribution: it feeds the
self-reported funnel alongside the `first scan` signal that issue templates and Discussions carry).

### dev.to article outline (canonical back to the docs)

Title: `What I learned wrapping a dozen security scanners behind one finding schema`

1. The problem: five tools, five severity scales, five output formats, one confused report.
2. The plugin contract: argv array, parser id, exit-code policy; why no shell.
3. Normalising: severity tables, CWE, fingerprint dedupe; the OWASP Top 10:2025 mapping and why
   unmapped findings stay unmapped.
4. Secrets: redaction in findings, raw evidence 0600, and what that does not protect against.
5. What broke in practice: argv ordering under `--`, tools that write reports to files or stderr,
   empty output meaning "clean" rather than "failed".
6. Try it + where to give feedback (link to the repo, canonical).

### r/devsecops (lesson-style, not a launch ad)

Title: `Wrapping existing OSS scanners vs building another one - notes from a local orchestrator`

> Short lessons from building OpenScan: exit codes are not findings (govulncheck exits 3 on
> vulnerabilities, cargo-deny encodes a bitset, Kingfisher uses 200), a tool's JSON is not a contract you can assume (two of
> the tools I wrapped have no JSON at all), and empty output often means clean - treat it as such or
> every clean run becomes an error. The project is MIT at github.com/simonmak-ascent/openscan if you
> want the adapter contract. I would be glad to hear how you handle scanner output sprawl.

### OWASP Slack (listen first) / chapter talk pitch

Talk title: `Mapping scanner output to OWASP Top 10:2025 without lying`
Abstract: a 25-minute talk on taking heterogeneous tool output, normalising it, mapping through
CWE honestly (including the unmapped bucket), and what "not certified" must mean in a report.
Vendor-neutral; mentions OpenScan as one open-source implementation. Never claim OWASP affiliation.

### Mastodon/Bluesky (short)

`OpenScan 1.0: run a catalogue of OSS security scanners locally, get one OWASP Top 10:2025-mapped
report (JSON/SARIF/PDF). MIT, no telemetry. Try: pnpm dlx @simonmak-ascent/openscan doctor`

## UTM links (external posts only; README/docs links stay clean)

`https://github.com/simonmak-ascent/openscan?utm_source=<channel>&utm_medium=social&utm_campaign=launch-<channel>`
with `<channel>` in {hn, devto, reddit, owasp, mastodon, discussions, followup}.
Docs links: `https://simonmak-ascent.github.io/openscan/?utm_source=...`.

## Weekly measurement snapshot (Monday, fill with real numbers only)

| week | stars | forks | views (14d) | uniques | clones | npm downloads | issues | discussions |
|---|---|---|---|---|---|---|---|---|
| baseline |  |  |  |  |  |  |  |  |

Sources: GitHub API traffic (14-day window only), npm downloads API, repository counts. Record the
date and the source beside each number; never estimate.

## Eligibility gates (verify, never assume)

- **Awesome lists:** check each list's CONTRIBUTING for age/star/contributor thresholds and its
  first-party rules; open a PR only when the criteria are met.
- **OpenSSF Best Practices:** read the current Passing criteria, record which are honestly met,
  then self-certify; claim the badge only after it is awarded.
- **Search Console:** add the URL-prefix property for the Pages site and submit the sitemap
  (operator account).

## What not to do

- No paid promotion, purchased stars/downloads/reviews, or vote requests.
- No OWASP affiliation, certification or compliance claim anywhere.
- No benchmark or "better than X" claim without an independent evaluation.
- No telemetry added to the CLI to measure the funnel.
- No automated posting: every channel action above is manual and operator-gated.
