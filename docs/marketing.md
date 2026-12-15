---
layout: default
title: "OpenScan marketing measurement and claim rules"
description: "OpenScan marketing measurement funnel, claim rules, channel priority and operator-owned checklist."
sitemap: false
---
# OpenScan marketing measurement and claim rules

This is the internal measurement and claim-governance document for OpenScan marketing. It is not
indexed in the sitemap. The planning artefact is `specs/marketing/plan.md` on GitHub.

## Funnel

| stage | metric | source | limitation |
|---|---|---|---|
| discover | stars, forks, watchers | GitHub API | lagging signal; bots can distort |
| visit | views, uniques, referrers, paths | GitHub traffic API | 14-day window only; referrers exclude search and GitHub |
| install | npm downloads, release asset downloads | npm point/range API, GitHub Releases | installs are not unique users |
| first scan | self-reported | issue template / Discussions | CLI must not phone home |
| share | report requests, feature asks | Discussions / issues | proxy only |
| contribute | issues, PRs, Discussions | GitHub API | none material |

GitHub Pages has no native analytics here. The CLI has no telemetry, no phone-home code and no
postinstall script; evidence stays local under `.openscan/`. Never claim installs equal users.

## Cadence and UTM policy

- Use UTM-tagged links (`utm_source`, `utm_medium`, `utm_campaign`) in external channel posts; keep
  internal README and docs links clean.
- Run one channel at a time so referrers can be attributed.
- Take a weekly Monday snapshot of GitHub traffic, npm downloads and issues/Discussions into a dated
  table; baseline, day 7, day 14, then a 30/60/90-day cadence.
- Record actual observed numbers and their source. Do not invent ratings, stars, downloads, users,
  keyword volumes or testimonials.

## Claim rules

- OpenScan maps findings to OWASP Top 10:2025 and is not certified or compliant against any
  standard. Never claim OWASP endorsement or affiliation.
- Not a hosted service; not a security sandbox; offline operation is not solved in v1 because some
  tools refresh databases.
- No detection-superiority claim without an independent benchmark; no composite risk score.
- The deliberately vulnerable `targets/owasp-lab/` target is for learning only and must never be
  deployed.
- Do not add a project-site `docs/robots.txt`; it is inert at `/openscan/`. The sitemap is generated
  at `/openscan/sitemap.xml` by `jekyll-sitemap`.

## Channel priority (operator-gated)

1. Publish release and npm metadata; add the example reports; verify the Pages site and sitemap.
2. Submit to LibHunt; start the OpenSSF Best Practices self-certification (badge only after passing).
3. Show HN (one hand-written submission, author present, tryable without signup, no upvote requests).
4. Technical dev.to article with canonical link back; Hashnode cross-post.
5. GitHub Discussions and launch issue follow-up; a pinned "How did you find OpenScan?" Discussion.
6. r/devsecops lesson-style post, then r/cybersecurity only if the account is active there and
   first-party promo rules are verified; avoid r/netsec for launch.
7. OWASP Slack listen-first, vendor-neutral chapter talk proposal, and OWASP Reusable Security
   Pipelines interop issue; never claim OWASP affiliation.
8. Product Hunt (low fit for a local CLI), Mastodon/Bluesky (medium fit), LinkedIn/X/Medium (low).
9. Awesome-list PRs only when the first-party eligibility criteria are met: for example
   `analysis-tools-dev/static-analysis` requires at least 6 months public, at least 20 stars and
   more than one human contributor; `rezmoss/awesome-security-pipeline` requires at least 1 month
   old, at least 5 stars, update within 12 months and affiliation disclosure. Check each list's
   current CONTRIBUTING page first; never mass-submit.

## Operator checklist

See the operator-gated checklist in `specs/marketing/plan.md` (GitHub:
<https://github.com/simonmak-ascent/openscan/blob/main/specs/marketing/plan.md>) for the dated
sequence, Search Console sitemap submission, UTM cadence and stop/go review. External accounts,
posting and submissions remain operator-owned.
