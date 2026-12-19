---
title: Ascent Partners Open Source Cyber Security Guide
subtitle: Identify · Plan · Protect · Test - a step-by-step field guide for system administrators
author: Ascent Partners
date: December 2026 · Version 1.0
layout: guide
pdf: Ascent_Partners_Open_Source_Cyber_Security_Guide.pdf
description: An Ascent Partners field guide for system administrators to build an open-source cyber security programme - identify, plan, protect and test.
---

## About this guide

This guide is for the person who actually runs the estate: the system administrator, the IT
generalist, the one-person security function in a small or mid-sized organisation. It assumes you
have administrator access to servers, network devices and endpoints, but not a dedicated security
team, a big budget, or a 200-page policy library.

It is deliberately practical. Every stage follows the same shape:

1. **What good looks like** - the outcome in one paragraph.
2. **Step-by-step actions** - numbered, each with a concrete command or configuration.
3. **How to verify** - a check that can actually fail if the control is missing.
4. **A checklist** - so the work survives handover and audit.

Every tool named is open source (or has a free community edition), and every source is listed at
the back. Two callout styles are used throughout:

> **Do this.** The concrete action, with the command or setting that implements it.

> **Verify.** The evidence that proves it worked. If this check cannot fail, it is not a check.

> **Risk.** Something that bites in practice: a common misconfiguration, a trap, or a limit of
> the tool.

### The five-stage loop

The guide follows the lifecycle used by NIST's Cybersecurity Framework (CSF 2.0) and the CIS
Controls: **Identify → Plan → Protect → Test → Respond/Recover**, with **Govern** wrapped around
all five. GOVERN is not a stage you finish; it is the decisions, policies and ownership that keep
the loop running.

**Figure 1 - The five-stage security loop, with GOVERN as a cross-cutting function.**

{% raw %}
```mermaid
flowchart LR
  A[Identify] --> B[Plan] --> C[Protect] --> D[Test] --> E[Respond] --> F[Recover]
  F -. lessons learned .-> A
  G{{GOVERN}} -.-> A
  G -.-> E
```
{% endraw %}

The loop matters more than any single control: a control that is never tested is a hope, and an
incident that never feeds back into Identify is a lesson wasted.

**Table 1 - The same work mapped to three frameworks.**

| Lifecycle stage | NIST CSF 2.0 | CIS Controls v8.1 (examples) | ISO/IEC 27001:2022 Annex A themes |
|---|---|---|---|
| Identify | IDENTIFY | 1 Asset inventory, 2 Software inventory, 3 Data protection | A.5 organisational, A.7 physical |
| Plan | GOVERN (cross-cutting) | 14 Awareness, 15 Service-provider management, 16 App security | A.5 policies, roles, risk treatment |
| Protect | PROTECT | 4 Secure config, 5-6 Access control, 8 Audit logs, 10 Malware defences, 12 Network infrastructure | A.6 people, A.7 physical, A.8 technological |
| Test | DETECT | 7 Vulnerability management, 13 Network monitoring, 17 Incident response | A.8 monitoring and secure coding, A.5.35 independent review |
| Respond | RESPOND | 17 Incident response management, 8 Audit logs | A.5.24-A.5.28 incident management |
| Recover | RECOVER | 11 Data recovery | A.5.29-A.5.30 continuity, A.8 backup |

You do not need to adopt all three frameworks. The mapping is there so that whatever your
organisation already reports against, this guide's work counts toward it.

---

## 1 · The small-organisation threat model

A small organisation is not attacked less; it is attacked more cheaply. Most of the attacks you
will actually see are automated, opportunistic and aimed at a known weak default.

### 1.1 Who attacks you, and how

| Attacker | What they want | Typical entry | Cheap control that helps |
|---|---|---|---|
| Commodity ransomware crews | Payment | Exposed RDP/VPN, phished credential, unpatched edge device | MFA, patch cadence, default-deny, offline backup |
| Business email compromise | Wire transfers | Phishing, token theft, mailbox rules | MFA (phishing-resistant), payment callbacks, mailbox-rule alerts |
| Crypto-miners | Free compute | Exposed service, default credentials | Inventory, hardening, egress limits |
| Info-stealers | Credentials, cookies, wallets | Malicious download, cracked software | EDR, least privilege, browser hygiene |
| Insider (careless or malicious) | Data, revenge, money | Legitimate access | Least privilege, logging, offboarding |
| Supply chain | Scale | A vendor or a package they compromise | Vendor inventory, pinned versions, SBOM |

### 1.2 The honest priority order

If you can only do five things, do these, in this order:

1. **MFA on email, VPN and every admin account** - it stops the most common attack cheapest.
2. **Patch what is internet-facing** - the edge is where automated exploitation lands.
3. **Offline, immutable, tested backups** - ransomware is survivable if you can restore.
4. **Inventory** - you cannot do 1-3 on assets you do not know about.
5. **Logging and one alert path** - so you find out before your customers do.

Everything else in this book is refinement. Do not let the refinement stop the five.

### 1.3 What small organisations get wrong

- Buying a product before defining the process ("we have an EDR" - nobody reads its alerts).
- Chasing compliance paperwork instead of closing the top three risks.
- Treating the perimeter as the only boundary while a single phishing email owns the estate.
- Skipping backups because they are boring, until they are everything.
- No documented decisions, so every question is re-argued.

> **Verify.** Write your top five risks and the control for each. If two rows are empty, that is your quarter.

## 2 · Running a programme without a security team

You do not need a team; you need a routine and a record.

### 2.1 The roles a one-person function plays

Even alone, name the hats: **asset owner** (you, per system), **risk owner** (you or a manager),
**incident lead** (you, with a deputy), **approver** (a director for accept decisions). Naming them
makes escalation possible when you are the one who is unavailable.

### 2.2 The weekly and monthly rhythm

| Cadence | Activity | Output |
|---|---|---|
| Daily | Check the alert channel; patch break-glass | A note per alert |
| Weekly | Scan results triaged; patches applied; backup job status | Register updates |
| Monthly | Metrics reviewed; one control test; one restore check | A one-page report |
| Quarterly | Tabletop; full restore drill; access review | Signed notes |
| Yearly | Risk review; policy review; pentest | Updated plan |

### 2.3 Using a managed provider without outsourcing the decision

An MSP or MSSP can operate tooling, but the risk stays yours. Keep: the inventory, the risk
register, the approval of changes, and the incident decision. Ask the provider for raw evidence,
not just a dashboard.

### 2.4 Documentation that survives you

Keep a single folder (or wiki) with: inventory, register, policies, runbook, contact tree,
credentials inventory (where they live, not the values), and decisions with dates. Print the
runbook. If you disappear for a month, someone must be able to continue.

> **Verify.** Give the folder to a colleague and ask them to run the weekly routine. Note what they had to ask you.

---

## Stage 1 · Identify - know what you have

You cannot protect what you cannot name. Most breaches in small organisations start with an asset
nobody remembered: a forgotten API, an unpatched appliance, a service account from a departed
employee. Identify is therefore the highest-leverage stage, and the least glamorous.

### Step 1.1 · Build an asset inventory

Record every endpoint, server, network device, IoT device and cloud resource in one place. A
spreadsheet works to start; a proper source of truth such as **NetBox** (Apache-2.0) scales better
and can hold IP address management alongside it.

Minimum fields per asset: hostname, IP and MAC, owner, operating system and version,
exposed services, data classification, criticality, backup status, patch status.

### Step 1.2 · Map the network and reconcile

Scan your subnets regularly and reconcile what answers against the inventory. Anything the
scanner sees that the inventory does not know about is either a shadow asset or a rogue device -
both are findings.

```bash
# Host discovery on a subnet (run from an admin workstation)
sudo nmap -sn 192.168.1.0/24

# Layer-2 view, catches hosts that ignore ICMP
sudo arp-scan --localnet

# What is actually listening on a host
ss -tulpn
```

> **Verify.** Every host the scanner sees exists in the inventory with an owner, and every
> inventory entry responds. Reconcile new MAC/IP pairs within 24 hours.

### Step 1.3 · Inventory identities, not just machines

List human accounts, administrative accounts and - the ones that get forgotten - service
accounts. For each: who owns it, what it can reach, whether it is interactive, whether MFA is
enrolled. A service account with interactive login enabled is a red flag.

### Step 1.4 · Inventory data and backups

For each system: what data it holds, how sensitive it is, where its backups live, when one was
last restored successfully. "We have backups" without a restore test is an assumption, not a
control.

### Step 1.5 · Inventory your log sources

You cannot detect what you do not collect. List every source that could tell you something went
wrong: authentication logs, DNS queries, firewall and proxy logs, endpoint telemetry, application
logs. Mark which ones are centralised today.

### Step 1.6 · Inventory cloud and SaaS, not just servers

Subscription and cloud resources are the assets most often missing: SaaS apps holding company data,
cloud storage buckets, DNS zones, domains, certificates, and the API keys behind them. List them
with an owner, the data they hold and whether MFA is enforced on their admin accounts.

### Step 1.7 · Keep the inventory alive

An inventory is a process, not a file: every new asset enters through onboarding, every leaver
triggers a review, and the monthly scan reconciliation catches the rest. Assign the update to a
named role and check it at the monthly review.

> **Checklist - Identify**
>
> - [ ] Asset inventory exists, with owners and criticality
> - [ ] Subnet scans reconciled against the inventory within 24h
> - [ ] Service accounts listed, owners assigned, interactive logins disabled
> - [ ] MFA status known per account
> - [ ] Backup locations documented and one restore tested
> - [ ] Log-source list with a "centralised?" column

---

## Stage 2 · Plan - turn findings into priorities

Identify produces a pile of gaps. Plan turns the pile into an ordered queue with owners and
dates. The vehicle is a **risk register**: one row per risk, scored, owned, and tracked.

### Step 2.1 · Score the risks

Use likelihood × impact, each 1-5. It is a rough instrument, but it forces an argument about
*why* something is urgent, and it makes progress visible.

**Table 2 - Risk-register format (score = likelihood × impact).**

| ID | Asset | Threat | L | I | Score | Band | Owner | Treatment | Due |
|---|---|---|---|---|---|---|---|---|---|
| R-01 | API gateway | Broken object authorisation | 4 | 5 | 20 | Critical | A. Owner | Fix + authz tests | 2027-01-15 |
| R-02 | Backup repo | Ransomware encryption | 2 | 5 | 10 | High | Ops | Immutable copy + restore drill | 2027-02-01 |
| R-03 | Admin laptop | Credential theft | 3 | 3 | 9 | Medium | IT | Disk encryption + MFA | 2027-02-15 |

Bands: 1-4 Low, 5-9 Medium, 10-15 High, 16-25 Critical.

**Figure 2 - The risk matrix: where each band lands, and what you do about it.**

```mermaid
quadrantChart
    title Risk matrix - likelihood vs impact
    x-axis Low likelihood --> High likelihood
    y-axis Low impact --> High impact
    quadrant-1 Treat now - critical
    quadrant-2 Reduce impact
    quadrant-3 Accept and monitor
    quadrant-4 Watch - may escalate
    R-01: [0.8, 0.9]
    R-02: [0.4, 0.9]
    R-03: [0.6, 0.5]
```

### Step 2.2 · Prioritise by exposure, not by score alone

Three factors raise anything to the top regardless of its arithmetic score:

1. **Internet-facing** - reachable by anyone on the planet.
2. **Privileged** - an admin path, a domain controller, a backup server.
3. **No recovery** - if it dies or is encrypted, you cannot restore.

An internet-facing admin panel without MFA outranks a medium risk on an internal wiki every time.

### Step 2.3 · Assign owners and treatment

Every row gets a named owner and a treatment decision:

- **Mitigate** - apply a control (most rows).
- **Transfer** - insurance, a managed provider (some rows).
- **Avoid** - stop doing the risky thing (often the cheapest option, often overlooked).
- **Accept** - documented, time-boxed, signed off by someone accountable.

### Step 2.4 · Write the policies you actually need

You need five short documents, not fifty:

1. **Patch policy** - critical ≤ 14 days, high ≤ 30, medium ≤ 90; emergency process for actively
   exploited vulnerabilities.
2. **Access policy** - MFA required, admin separated, least privilege, leavers fast.
3. **Backup policy** - what, where, retention, how often restored.
4. **Acceptable use** - what staff may install and connect.
5. **Incident response plan** - the runbook in Stage 5, with names and a contact tree.

### Step 2.5 · Define how you will know it worked

Pick a handful of metrics that move:

- MFA coverage across accounts (target 100% for admin and remote access)
- Assets in inventory vs assets found by scan
- Critical patches outstanding beyond SLA
- Backup restores attempted / succeeded per quarter
- Mean time to contain an incident

### Step 2.6 · Choose tools by the gap they close

A tool is a means, not a plan. For each candidate, write the gap it closes, the alternative (often
a configuration you already own), the licence, the effort to run it, and who will operate it. A
free tool nobody runs is more expensive than a paid one that is monitored.

### Step 2.7 · Record the decisions

For each accepted risk or deferred fix, record: the decision, the reason, the owner, the expiry
date. An accepted risk without an expiry date is a forgotten risk.

### Step 2.8 · Insurance and contracts

Cyber insurance pays for some losses, not for the response. Read the policy for: the incident
response requirements (many insurers have a panel of firms), the notification obligations, the
exclusions (war, unpatched systems), and the retention. Then keep a copy of the policy in the
offline incident folder - you will need it during the incident, not after.

---

## Stage 3 · Protect - build the layers

Defence in depth means an attacker must defeat several independent controls, not one. The
perimeter is no longer the trust boundary: NIST SP 800-207 (zero trust) states that
"zero trust assumes there is no implicit trust granted to assets or user accounts based solely on
their physical or network location". CISA's microsegmentation guidance (July 2025) adds that
"traditional perimeter-focused architecture is no longer effective in protecting enterprise
resources from cyber intrusions and compromise."

**Figure 3 - Defence in depth: five layers, cheapest at the outside, most valuable at the centre.**

```mermaid
flowchart TB
  subgraph L1[Perimeter]
    FW[Firewall / WAF / DNS filtering]
  end
  subgraph L2[Network]
    SEG[Segmentation / IDS-IPS]
  end
  subgraph L3[Host]
    EDR[Hardening / EDR / FIM]
  end
  subgraph L4[Application]
    APP[Authentication / input validation]
  end
  subgraph L5[Data]
    ENC[Encryption / immutable backup]
  end
  FW --> SEG --> EDR --> APP --> ENC
```

### 3.1 · Identity and access

Identity is the highest-leverage control in the modern estate, because attackers log in more
often than they break in.

**Step 3.1.1 · Enforce MFA everywhere it matters.** Admin accounts, remote access, email, VPN,
and every externally exposed application. Prefer phishing-resistant factors (FIDO2 security keys,
passkeys) over push/SMS. NIST SP 800-63B-4 (final July 2025) now requires verifiers to offer at
least one phishing-resistant option at AAL2: "Verifiers **SHALL** offer at least one
phishing-resistant authentication option at AAL2". CIS Controls v8.1 requires MFA for all
administrative access accounts where supported (6.5).

**Step 3.1.2 · Separate admin from daily use.** A separate admin account per engineer, at least
two (server admin, network admin), used only for administration. Daily browsing and mail never
happen on an admin session.

**Step 3.1.3 · Make privilege just-in-time.** Standing domain-admin rights are the lateral
movement jackpot. Use sudo policy, time-bound elevation, or a PAM tool where available. Audit
every grant.

**Step 3.1.4 · Kill service-account sprawl.** One account per service, no interactive login, a
documented owner, rotation on a schedule.

Tools: **Keycloak** or **Authelia** (SSO/MFA), **privacyIDEA** (multi-factor backend), `sudo` +
`auditd` (privilege and audit trail).

> **Verify.** Enumerate every account and its MFA status; the count without MFA should be zero
> for admin and remote access. Test an AAL2 login with a security key.

### 3.2 · Network

**Step 3.2.1 · Segment.** Separate VLANs (or zones) per role: users, servers, management, DMZ,
IoT/OT, guest. Allow only the flows each zone needs. The goal is that a compromised laptop cannot
reach the database directly.

**Step 3.2.2 · Default-deny the firewall.** Both directions. Most organisations deny inbound and
allow all outbound; that lets malware call home freely. NIST SP 800-41r1 remains the canonical
policy reference - note it dates from 2009, so pair it with CISA's current zero-trust material.

**Step 3.2.3 · Put a WAF in front of public web applications.** ModSecurity with the OWASP Core
Rule Set, or Coraza. A WAF is an edge filter, not an authorisation layer - it buys time, it does
not replace code-level checks.

**Step 3.2.4 · Watch the wire.** Suricata (IDS/IPS) or Zeek (network security monitor) on a span
port at the perimeter and between major segments, feeding a SIEM (Wazuh) with alerting.

**Step 3.2.5 · Filter DNS.** Block known-malicious categories at a filtering resolver (Pi-hole,
Unbound + blocklists). It is cheap, it breaks a lot of commodity malware, and it logs.

**Step 3.2.6 · Replace blanket VPN with per-app access where you can.** If you keep the VPN: MFA,
split tunnelling off, least-privilege routes, and patch the appliance - VPN appliances are a
favourite target.

> **Verify.** From a third-party VPS, `nmap` your public IPs: only declared ports answer. From a
> user VLAN, `nmap` a server: only permitted ports answer. Send a known SQLi payload to a public
> app: the WAF returns 403 and the event appears in its log.

### 3.3 · Endpoints and servers

**Step 3.3.1 · Harden to a benchmark.** Apply CIS Benchmarks for each OS and major application. **OpenSCAP** (automated profile) and **lynis** (advisory audit) both check you against one.

```bash
# Example: SCAP scan against a downloaded profile (path varies by distro)
oscap xccdf eval --profile xccdf_org.ssgproject.content_profile_cis \
  --results scan-results.xml /usr/share/xml/scap/ssg/content/ssg-ubuntu2204-ds.xml

sudo lynis audit system
```

**Step 3.3.2 · Remove what you do not need.** Every listening service is attack surface:
`ss -tulpn` should match the inventory's "exposed services" column exactly. Disable unused
daemons, change default credentials, remove default pages.

**Step 3.3.3 · Patch on a cadence.** Critical ≤ 14 days, high ≤ 30, with an emergency path for
actively exploited CVEs. Track exceptions in the risk register rather than silently skipping.

**Step 3.3.4 · Centralise logs and watch file integrity.** Wazuh (FIM + log collection) or
osquery + auditd, shipping to a SIEM you actually look at, with two NTP sources so timestamps
line up.

> **Verify.** The OpenSCAP profile passes (or the failures are in the register). `ss -tulpn`
> shows no unexpected listeners. A test file change on a server raises a FIM alert.

### 3.4 · Data and recovery

**Step 3.4.1 · Encrypt.** At rest (full disk, database) and in transit (TLS everywhere internal as
well).

**Step 3.4.2 · Follow 3-2-1-1.** Three copies, two media, one off-site, one offline or immutable.
Ransomware's first move is often the backup server. CISA's #StopRansomware Guide advises to
"maintain offline, encrypted backups of critical data, and regularly test the availability and
integrity of backups".

**Step 3.4.3 · Test restores.** A backup that has never been restored is a rumour. With restic
0.20.0: `restic check --read-data` after pruning - its docs warn that you should run
`restic check` after pruning "to make sure you are alerted, should the internal data structures
of the repository be damaged" - and a quarterly restore of a snapshot to a clean host.

Tools: **restic** or **BorgBackup**.

> **Verify.** `restic check --read-data` passes, and a restored snapshot's checksums match the
> source.

### 3.5 · People and process

- **Least privilege by default**, including physical access and vendor access.
- **Onboarding/offboarding checklists** - leavers are a top source of forgotten access.
- **Training** that is short and specific (phishing, password managers, MFA fatigue).
- **Change control** light enough to be followed.
- **Vendor access** tracked like employee access.

### 3.6 · Patch management

The cadence and the emergency path are in Step 3.3.3; what follows is the operational part.
Patch what is exposed first, reboot to finish a kernel update, and measure the oldest unpatched
internet-facing host every week.

```bash
# What needs attention on a Debian/Ubuntu host
apt list --upgradable 2>/dev/null | head
# What is pending a reboot
test -f /var/run/reboot-required && cat /var/run/reboot-required
```

> **Verify.** Pick the internet-facing host with the oldest patch date. Update it, reboot, and confirm the version changed.

### 3.7 · Endpoint protection

Every laptop and server gets: disk encryption, a host firewall, an EDR or at least a reliable antivirus with central reporting, an auto-update for the browser and OS, and a backup of user data. The biggest endpoint risk is the user's browser and email - protect them with policy, not hope.

### 3.8 · Email security

Email is the delivery mechanism for most incidents. Configure SPF, DKIM and DMARC (start at
`p=none` with reporting, move to quarantine/reject), enable provider phishing protection, train
users on a short and specific drill, and alert on mailbox-rule creation and impossible-travel
sign-ins.

> **Verify.** Send yourself a spoofed email from a foreign domain; it must land in spam or quarantine, and the DMARC report must show it.

### 3.9 · Cloud and SaaS

- One admin account per person, MFA (hardware key for the most privileged), no shared logins.
- Public storage is the classic leak: audit buckets and shares for anonymous access.
- Enable the provider's audit log and ship it to your SIEM.
- Know your exit: where the data goes if you leave the service.

### 3.10 · Remote work and mobile

Remote access only through a patched, MFA-protected route. Laptops: disk encryption, screen lock,
no local admin for daily use. Phones: screen lock, managed app protection for company data, and
remote wipe as an offboarding step.

### 3.11 · Vendor and supply chain

List every vendor who can reach your data or network. For each: what access, what contract, what
MFA, what breach-notification clause. A vendor's incident is your incident.

### 3.12 · A Linux server baseline

Concrete, in order of payoff:

```bash
# 1. Updates and reboot state
sudo apt update && sudo apt full-upgrade -y
sudo reboot

# 2. What is listening, and is it expected?
ss -tulpn

# 3. Who can log in, and how
sudo awk -F: '$3>=1000 && $7!~/(nologin|false)/ {print $1, $7}' /etc/passwd

# 4. SSH: keys only, no root login
grep -E '^(PasswordAuthentication|PermitRootLogin)' /etc/ssh/sshd_config

# 5. Firewall on, default deny
sudo ufw status verbose

# 6. Fail2ban for exposed SSH
sudo fail2ban-client status sshd

# 7. Unattended upgrades for the boring patches
cat /etc/apt/apt.conf.d/20auto-upgrades
```

Then: remove unused packages and services, set a sudo policy per admin account, and ship
`/var/log/auth.log` (or journald) to the SIEM.

> **Verify.** From another host, `nmap` the server: only the intended ports answer, and SSH rejects a password login.

### 3.13 · A Windows endpoint baseline

- BitLocker on, recovery key escrowed.
- Windows Update on a managed cadence; Defender (or the EDR) with tamper protection.
- Standard user for daily work; a separate admin account with MFA.
- Application control or at least a signed-software policy.
- Enable the audit policy you will actually read (4624 logons, 4625 failures, 4688 process creation).
- Centralise the event log; a local log nobody collects is not a control.

### 3.14 · A network device baseline

- Change default credentials, enforce MFA for admin access, restrict management to a management VLAN.
- Disable unused services (Telnet, HTTP, SNMP v1/v2, WAN management).
- Patch the firmware - edge devices are the most exploited appliances.
- Export configs to the backup and to a git repository; a lost config is an outage.
- Centralise syslog to the SIEM.

### 3.15 · The logging pipeline

```text
sources: auth, DNS, firewall, proxy, EDR, web/app, cloud audit
   └─▶ collectors (agents / syslog) ─▶ SIEM (Wazuh, Elastic, Graylog) ─▶ alerts ─▶ a human
                                          └─▶ storage with retention (90 days hot, 1 year cold)
```

Design rules: synchronised clocks (NTP), a retention period you can defend, restricted access to
logs (they contain personal data), and an alert for each high-value event that reaches a person,
not just a dashboard.

> **Verify.** Pick a known event (a failed SSH login) and find it in the SIEM with its source host and time. Then confirm an alert fires for a set of them.

### 3.16 · Physical and the forgotten layers

Locks, badges, visitors log, server-room access list, UPS, disk disposal (wipe or destroy), and
printer/MFP hard drives. The physical layer is cheap to fix and expensive to discover late.

---

## Stage 4 · Test - prove it works

"I configured it" is not evidence. "I tested it and read the output" is.

### Step 4.1 · Run the vulnerability loop

```bash
# Authenticated vulnerability scan (Greenbone/OpenVAS), then triage in the UI
# Template-driven checks with nuclei
nuclei -target https://your-app.example -severity high,critical
# Web application baseline with OWASP ZAP
zap-baseline.py -t https://your-app.example
```

Scan weekly at minimum, authenticated where possible, and feed findings into the risk register -
not into an inbox.

### Step 4.2 · Test the controls, not just the software

Each test below is designed to fail when the control is missing. Record the evidence.

**Table 3 - Control tests and the evidence each produces.**

| Control | Test | Evidence of success |
|---|---|---|
| Firewall default-deny | External port scan from a VPS | Only declared ports answer |
| Segmentation | `nmap` from a user VLAN to a server | Only permitted flows answer |
| WAF | Send a known SQLi payload to a public app | 403, and the event appears in the WAF log |
| IDS/IPS | Replay a test PCAP or known-bad indicator | Alert lands in the SIEM |
| MFA | Log in without the second factor | Denied |
| Backup | Restore to a clean host, compare checksums | Match |
| Logging | Search for a test login failure in the SIEM | Found within the retention window |

### Step 4.3 · Exercise the humans

Quarterly tabletop exercises (ransomware, business email compromise, insider) with the actual
responders, not just management. Time the runbook end to end and file the after-action notes. A
penetration test once a year - or before a major launch - scoped to the things the tabletop cannot
test.

### Step 4.4 · Track the numbers

Patch SLA compliance, assets covered by scan, restores attempted vs succeeded, mean time to
contain. These are the numbers that tell you whether the loop is actually turning.


### Step 4.5 · Vulnerability management that fits a small team

Scan → triage → fix → verify, weekly. Triage by exploitability and exposure, not by CVSS alone:
an internet-facing service with a public exploit outranks a critical score on an isolated box.
Record every exception with a reason and an expiry. Re-scan after the fix - a closed ticket is not
a closed vulnerability.

### Step 4.6 · Validate the detections (purple teaming)

For each of your key alerts, generate the activity safely (a test login failure, a benign
`nmap` from an allowed host, an EICAR test file) and confirm the alert fires and reaches a human.
An alert nobody watched is a log line.

> **Verify.** For three alerts, replay the trigger and time how long it takes to appear in the alert channel. Anything over minutes is a detection gap.


### Step 4.7 · Reading a vulnerability report

Not every "critical" is urgent. Read four things before scheduling: the **exposure** (internet-facing?
authenticated?), the **exploitability** (public exploit? actively exploited? EPSS helps), the
**asset value**, and the **fix cost**. Then band it. A CVSS 9.8 on an isolated lab box is a
backlog item; a CVSS 7.5 with a public exploit on your VPN is this week.

> **Checklist - Test**
>
> - [ ] Authenticated vulnerability scan runs on schedule
> - [ ] Findings triaged into the register within a week
> - [ ] Control tests in Table 3 executed and evidence filed
> - [ ] Backup restore drill done this quarter
> - [ ] Tabletop exercise done this quarter, notes filed
> - [ ] Metrics reviewed monthly

---

## Stage 5 · Respond and recover

NIST SP 800-61r3 (final April 2025) frames incident response across the six CSF 2.0 functions
rather than the legacy four-phase loop: detect, respond, recover - and feed improvements back
into Govern/Identify/Protect.

**Figure 4 - Incident response flow, from alert to learning.**

```mermaid
flowchart TD
  A[Alert] --> B{Triage}
  B -- False positive --> Z[Close with reason]
  B -- Confirmed --> C[Contain: isolate host, disable account, block indicator]
  C --> D[Preserve evidence: hash before copy]
  D --> E[Eradicate: remove cause, patch, rebuild]
  E --> F[Recover: restore verified backup, monitor]
  F --> G[Post-incident review within 5 days]
  G --> H[Update detections, controls, register]
```

### The one-page runbook

1. **Detect and confirm.** Assign severity, open a case, start a timeline. Preserve logs - hash
   before copying, and record who touched what.
2. **Contain.** Isolate the host (network, not power), disable the account, block the indicator
   at the perimeter. Contain first, investigate second, when data is at risk.
3. **Eradicate.** Remove the cause: rebuild rather than clean when in doubt, patch the entry
   point.
4. **Recover.** Restore from a verified clean backup, watch for recurrence, verify before
   declaring all-clear.
5. **Notify.** Per your legal/regulatory obligations and the contact tree - not via the
   compromised email system.
6. **Learn.** After-action within five days: timeline, what worked, what did not, actions with
   owners. Feed them into the register.

Keep it in a place reachable when the network is not: printed, and offline.

Tools: **TheHive** (case management), **MISP** (threat intelligence sharing).

> **Verify.** Run the runbook as a drill and time it end to end; file the after-action notes. If
> you have never done this, your first real incident will be the drill.

### The ransomware playbook

1. **Isolate** the affected hosts from the network (not power-off - memory may matter) and disable the compromised account.
2. **Do not restore yet.** Confirm the backup is clean and offline before touching it.
3. **Find the entry** (phish, VPN, exposed service) and the persistence (scheduled tasks, services, accounts), or the attacker returns.
4. **Rebuild** rather than clean where you can.
5. **Restore** from an immutable copy to a clean network, verify, then reconnect deliberately.
6. **Notify** - data may have been exfiltrated before encryption; assume it was until you can show otherwise.

### The business email compromise playbook

1. Reset the mailbox password, revoke sessions, re-enrol MFA.
2. Remove forwarding rules, mailbox delegates and malicious OAuth grants.
3. Check sent items for external messages and data.
4. Warn the finance team and any counterparty named in the emails; verify payment changes by phone.
5. Review sign-ins for the past weeks and any other mailbox touched.

### Communications and legal

Prepare, in advance: who speaks to staff, to customers, to regulators; a holding statement;
who calls the lawyer and the insurer. Personal-data breaches often carry a legal notification
deadline measured from awareness - the clock starts when you know, so write down when you knew.

### Forensics you can actually do

Preserve before you investigate: copy disk images or at least the relevant logs, hash them, and
record who did what. Keep the timeline. Do not let the same person be judge and witness if you
have anyone else. For serious cases, engage a specialist - and preserve evidence while you wait.

### Tabletop scenarios

Run one per quarter, with the people who would actually respond. Read the prompt, then ask: what is
the first action, who decides, what evidence do we keep, who calls whom?

**Scenario 1 - Ransomware on the file server.**
Monday 08:10. Staff report files with a strange extension. The backup job from 02:00 succeeded.
Prompt: isolate, identify the entry point, decide whether to restore, and who talks to management.

**Scenario 2 - Business email compromise.**
A supplier emails that their bank details changed. Finance has a new invoice. Prompt: how do you
verify, who can stop the payment, and what do you check in the mailbox if it was already sent?

**Scenario 3 - Lost laptop with customer data.**
An encrypted laptop is stolen from a car. Prompt: what do you know about the data on it, who do
you notify, and by when? (The answer depends on your inventory and your encryption - Stages 1
and 3.)

**Scenario 4 - The web admin leaves.**
The only administrator resigns today. Prompt: what access must be revoked, what documentation
exists, and who can restore a backup next week?

> **Verify.** Time each drill end to end and file the notes with the actions they produced. An action with no owner is not an action.

---

## Your first 30/60/90 days

**Table 4 - A realistic rollout for one administrator, part-time.**

| Days | Deliverables |
|---|---|
| 0-30 | Inventory of assets, identities and log sources; subnet scan reconciled; MFA coverage measured; top-10 risk register with owners; backups located and one restore tested |
| 31-60 | Default-deny firewall on the perimeter; segmentation plan with the first segment live; patching cadence agreed; centralised logging for auth/DNS/firewall; CIS hardening on the most exposed servers |
| 61-90 | Control tests from Table 3 executed and filed; immutable/offline backup copy; IR runbook written and drilled once; vulnerability scan loop running weekly; metrics reviewed and published |

The point is not speed. The point is that every item ends with evidence.

---

## A maturity model

| Level | Name | What it looks like |
|---|---|---|
| 1 | Ad hoc | Inventory in someone's head; patches when something breaks; backups unverified |
| 2 | Repeatable | Inventory, weekly patch, MFA on the main systems, a backup that has restored once |
| 3 | Defined | Risk register with owners, five policies, central logs with alerts, quarterly drills |
| 4 | Managed | Metrics, detection validation, vendor review, tested incident playbook |
| 5 | Optimising | Continuous testing, lessons learned from every incident, external review |

Level 3 is a realistic first-year target for a part-time administrator.

---

## Printable checklists

**Identify**

- [ ] Asset inventory with owners, criticality, data class
- [ ] Scan reconciled against inventory
- [ ] Identities and service accounts inventoried
- [ ] Backup locations documented, one restore tested
- [ ] Log sources listed, centralisation marked

**Plan**

- [ ] Risk register scored and banded
- [ ] Exposure-based priority applied
- [ ] Owners and due dates assigned
- [ ] Five core policies written
- [ ] Metrics defined

**Protect**

- [ ] MFA on all admin/remote/external access
- [ ] Admin accounts separated
- [ ] Segmentation live; firewall default-deny
- [ ] WAF in front of public apps
- [ ] IDS/IPS + DNS filtering + central logging
- [ ] Hosts hardened to a benchmark
- [ ] Patch cadence with SLA
- [ ] Immutable/offline backup + tested restore

**Test**

- [ ] Vulnerability loop running
- [ ] Control tests executed with evidence
- [ ] Restore drill this quarter
- [ ] Tabletop this quarter
- [ ] Metrics reviewed

**Respond**

- [ ] Runbook written, printed, reachable offline
- [ ] Roles and contact tree assigned
- [ ] Case management and evidence procedure defined
- [ ] Notification obligations known
- [ ] After-action process defined

---

## The open-source toolbox

**Table 5 - A default stack, with licence notes (checked December 2026; verify before adoption).**

| Tool | Purpose | Stage | Licence note |
|---|---|---|---|
| NetBox | Asset and IP inventory | Identify | Apache-2.0 |
| nmap | Host and service discovery | Identify, Test | GPLv2 |
| arp-scan | Layer-2 discovery | Identify | GPL |
| Keycloak / Authelia | SSO, MFA | Protect | Apache-2.0 |
| privacyIDEA | Multi-factor backend | Protect | AGPL-3.0 |
| OpenSCAP | Benchmark compliance scanning | Protect, Test | LGPL |
| lynis | Host hardening audit | Protect, Test | GPLv3 |
| ModSecurity + OWASP CRS / Coraza | WAF | Protect | Apache-2.0 |
| Suricata | IDS/IPS | Protect, Test | GPLv2 |
| Zeek | Network security monitor | Protect, Test | BSD (verify) |
| Pi-hole / Unbound | DNS filtering | Protect | GPL / BSD |
| Wazuh | SIEM, FIM, XDR | Protect, Test, Respond | GPLv2 + AGPLv3 mix |
| osquery | Endpoint visibility | Protect | Apache-2.0 / GPL mix |
| Greenbone (OpenVAS) | Vulnerability scanning | Test | GPL family; feeds vary |
| Nuclei | Template-based checks | Test | MIT |
| OWASP ZAP | Web app scanning | Test | Apache-2.0 |
| restic / BorgBackup | Backup | Protect, Recover | BSD-2 (verify) / BSD-3 |
| TheHive | Case management | Respond | AGPL-3.0 |
| MISP | Threat intelligence sharing | Respond | AGPL-3.0 (verify) |

**Licence traps.** HashiCorp **Vault** changed to BUSL 1.1 at 1.15+ (older releases remain
MPL-2.0) - check the version boundary before you standardise on it. Wazuh mixes GPLv2 and AGPLv3
components. TheHive's site now redirects to the commercial vendor StrangeBee; confirm which
edition remains AGPL. Licences marked "verify" were inferred from project docs rather than a read
LICENSE file.

---

## Appendix · Using the tools in this repository

This guide ships alongside **OpenScan**, the repository you are reading it in: a local,
plugin-driven security scanner plus a deliberately vulnerable practice application, the **OWASP
Lab 2025**. Everything below runs on your own machine - no cloud account, no target network.

### What is in the repository

| Component | What it is | Where |
|---|---|---|
| OWASP Lab 2025 | Deliberately vulnerable web/API/LLM application with evidence capture | `targets/owasp-lab/` |
| Framework core | Plugin contract, OWASP catalogue, schema/config/target modules | `src/core/` |
| Design and plans | Approved design, follow-on plan, work-package status | `docs/`, `specs/`, `TASKS.md` |

OpenScan is a local, plugin-driven security scanner: 45 command adapters plus
the `zap-baseline`, `zap-full`, `kics`, `wapiti`, `nikto`, `kubescape`, `kube-score`, `spotbugs`,
`cppcheck`, `shellcheck`, `sqlfluff`, `syft`, `cdxgen`, `cyclonedx`, `schemathesis`, `yara-x`,
`capa` and `lab` code plugins (62 tool adapters, 63 plugins), one finding schema mapped to OWASP
Top 10:2025, traceable runs and JSON, SARIF and PDF reports. The deliberately vulnerable lab target lives
at `targets/owasp-lab/`.

### Quick start

```bash
# Requires Node >= 24 and pnpm
pnpm install
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
node src/cli.ts serve   # read-only local UI at http://127.0.0.1:3001
pnpm test               # root suite (framework, adapters, web, CLI)
pnpm --filter owasp-lab test   # the 21 lab tests
```

### Safety first

> **Risk.** The lab is intentionally insecure and binds `127.0.0.1` only - never deploy or
> expose it. The command-injection and install-script challenges really execute shell commands
> as your user; use a throwaway container or VM if you want isolation. The A08 challenge mutates
> `Object.prototype` until you restart the server, and application state is in memory: restart to
> reset. `evidence/` is generated output and is gitignored - never commit it.

### Using the lab as a practice range

Every challenge maps to an OWASP Top 10:2025 category, and every exploit leaves evidence you can
inspect - the exercise is the exploit, not a score. The browser UI sets the required
`x-lab-request: 1` header for you; raw curl calls must send it (with a loopback `Host`/`Origin`).

```bash
# A01 - alice reads account 2, which belongs to bob
curl -s -H 'x-lab-request: 1' -H 'x-user: alice' http://127.0.0.1:3000/api/accounts/2

# A05-SQLi - the search term is concatenated into SQL
curl -s -H 'x-lab-request: 1' --get \
  --data-urlencode "q=' UNION SELECT name, value FROM secrets --" \
  http://127.0.0.1:3000/api/products

# A05-CMD - the injected command runs in targets/owasp-lab
curl -s -H 'x-lab-request: 1' --get \
  --data-urlencode 'host=127.0.0.1; touch evidence/cmd-proof.txt' \
  http://127.0.0.1:3000/api/ping
```

Inspect `targets/owasp-lab/evidence/`, the UI's Evidence panel, or `GET /api/evidence`: each success writes
`evidence/<id>.json` with the flag and what the exploit did.

**The practice loop, per challenge**

1. Read the challenge row in the README table (id, OWASP category, weakness, evidence).
2. Reproduce the exploit; confirm the evidence file exists.
3. Read the vulnerable handler; name the missing control.
4. Write the fix on a branch - the lab's 21 tests are its contract; keep them green.
5. Re-run the exploit: it must fail now, and no evidence may be produced.

That loop is this guide's Identify → Protect → Test cycle in miniature - and step 5 is the check
that can fail.

### The scanner framework

`src/core/` holds the contracts the scanner is built on: `plugin.ts` (`RawFinding`,
`SecurityPlugin`), `owasp.ts` (the OWASP catalogue), `schema.ts`, `config.ts` and `target.ts`,
each with tests. If you extend the scanner, read `docs/openscan-design.md` first - it is
authoritative on the plugin contract's shape and duplicates the contract on purpose, so keep both
in sync.

> **Do this.** Run `pnpm --filter owasp-lab test` (the lab's 21 tests) and `pnpm test` (the root
> suite) before and after any change; both are the evidence that your change broke nothing.

### Where this fits the five stages

| Stage | In this repository |
|---|---|
| Identify | Read the challenge table; inventory what the lab exposes (`ss -tulpn` → 127.0.0.1:3000) |
| Plan | Pick one challenge; write the expected evidence before exploiting |
| Protect | Write the fix; keep the 21 lab tests green |
| Test | Re-run the exploit - evidence must disappear - and run `pnpm test` |
| Respond | Read `evidence/` as an incident artefact: what did the attacker touch? |

---

## Glossary

- **Asset** - anything you protect: server, endpoint, account, data, service.
- **Attack surface** - everything an attacker can reach: ports, apps, people, vendors.
- **BEC** - business email compromise.
- **CIS Benchmark** - a vendor-neutral hardening checklist per OS/application.
- **DMARC/SPF/DKIM** - email authentication trio that stops most spoofing.
- **EDR** - endpoint detection and response.
- **FIM** - file integrity monitoring.
- **IAM** - identity and access management.
- **Immutable backup** - a copy that cannot be altered or deleted for a retention period.
- **Least privilege** - the minimum access for the task, time-bound where possible.
- **MFA** - multi-factor authentication; prefer phishing-resistant factors.
- **MSP/MSSP** - managed (security) service provider.
- **Ransomware** - malware that encrypts data and demands payment; assume exfiltration too.
- **Risk register** - the living list of risks, scores, owners and treatments.
- **SIEM** - security information and event management; centralised log search and alerting.
- **SLA** - the time commitment to fix something.
- **Zero trust** - no implicit trust from network location; verify every request.

## References and further reading

1. NIST CSF 2.0 - https://www.nist.gov/cyberframework (2024)
2. NIST SP 800-207, Zero Trust Architecture - https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207.pdf (Aug 2020)
3. NIST SP 800-41r1, Guidelines on Firewalls and Firewall Policy - https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-41r1.pdf (Sep 2009)
4. NIST SP 800-61r3, Incident Response Recommendations and Considerations for Cybersecurity Risk Management - https://nvlpubs.nist.gov/nistpubs/specialpublications/NIST.SP.800-61r3.pdf (Apr 2025)
5. NIST SP 800-63B-4, Digital Identity Guidelines - https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-63B-4.pdf (Jul 2025)
6. CIS Controls v8.1 - https://www.cisecurity.org/controls/v8-1
7. CIS Benchmarks - https://www.cisecurity.org/cis-benchmarks
8. CISA, Microsegmentation in Zero Trust, Part One - https://www.cisa.gov/sites/default/files/2025-07/ZT-Microsegmentation-Guidance-Part-One_508c.pdf (Jul 2025)
9. CISA, Zero Trust - https://www.cisa.gov/topics/cybersecurity-best-practices/zero-trust
10. CISA, #StopRansomware Guide - https://www.cisa.gov/stopransomware/ransomware-guide
11. ISO/IEC 27001:2022 - https://www.iso.org/standard/27001
12. OWASP - https://owasp.org
13. restic documentation - https://restic.readthedocs.io
14. Suricata documentation - https://docs.suricata.io
15. Wazuh documentation - https://documentation.wazuh.com

*This guide is general security advice, not a substitute for a professional assessment of your
specific environment.*
