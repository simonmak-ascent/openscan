---
layout: default
permalink: /guides/reporting-handoff.html
title: "From security report to action: a handoff template for small teams"
description: "A copyable decision record for assigning ownership, setting a review date and documenting closure."
---

# From security report to action

Suppose a manager opens a report on Friday and asks, “What needs my decision before Monday?” A count by severity won't tell them. Give them one short record for each decision, and keep the supporting evidence in an access-controlled location.

## Copy this into your private work tracker

| Field | What to write |
| --- | --- |
| Business consequence | Who could be affected, and what remains uncertain? |
| Decision requested | What should the accountable person approve or change? |
| Owner and deadline | Name one person and a date they have accepted. |
| Evidence | Reference the restricted record. Do not copy sensitive details into public channels. |
| Closure test | What will a reviewer need to see, and who will confirm it? |
| Exception | If deferred, record who accepted the risk, why and when that decision expires. |

## Worked example (fictional)

The customer support team changed roles last month. The latest access review has no recorded sign-off, so management cannot confirm that the current permissions are appropriate. This is an evidence gap, not proof of misuse.

**Decision:** Approve a two-hour review this week. Mei, the support lead, owns the review and will record the outcome by Friday, 15 January 2027, in private ticket DEMO-14.

**Closure:** On 18 January, the operations manager checks the signed review against the current staff list and confirms every exception has an owner and due date. If the review is incomplete, keep the ticket open and escalate the scheduling decision.

## Before you close the meeting

Ask the owner to repeat the next action and the reviewer to describe what would count as completion. If they disagree, revise the record now.

This is a manual companion to OpenScan reports, not an automated workflow or a certification. Share feedback through [OpenScan Discussions](https://github.com/simonmak-ascent/openscan/discussions/1) using fictional examples only.
