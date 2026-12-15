# OWASP Lab 2025

A deliberately vulnerable web, API and LLM application for exploring the
[OWASP Top 10:2025](https://top10.owasp.org/2025/) with **evidence**: every exploit has to leave a
proof you can inspect, not just a score.

- **A01** proves it by reading another user's secret.
- **A05** proves command injection by `touch`-ing a file you can see afterwards.
- **A09** proves a missing audit trail by showing the transfer exists and the log does not.

The app is a single Node.js server (no framework, so the vulnerable code is the code you read),
with a small browser UI at `http://127.0.0.1:3000`.

> **Warning.** This application is intentionally insecure. It binds to `127.0.0.1` only and must
> never be deployed or exposed. Loopback is still reachable by any local process or user on the
> machine, and the command-injection and install-script challenges really execute shell commands
> as your user. Run it in a throwaway container or VM if you want isolation. The A08 challenge
> mutates the shared `Object.prototype` until you restart the server.

## Quick start

From this directory:

```bash
pnpm start          # http://127.0.0.1:3000
pnpm test           # 21 lab tests — the lab's contract
pnpm typecheck      # tsc --noEmit
```

From the OpenScan repository root, the lab is a target: `node src/cli.ts scan --target targets/owasp-lab --plugin lab`.

Requires Node >= 24 (TypeScript is run directly by Node's type stripping, and the database is the
built-in `node:sqlite`).

## How the evidence works

`evidence/` (gitignored) collects the proofs. Each captured challenge writes `evidence/<id>.json`
with the flag and what the exploit did; some challenges write extra files (`a03-postinstall.txt`,
`cmd-proof.txt`, `llm-injected.txt`). The UI's **Evidence** panel lists them; `GET /api/evidence`
returns the same as JSON.

## Challenges

| id | OWASP 2025 | Weakness |
|---|---|---|
| A01 | Broken Access Control | `GET /api/accounts/:id` never checks `x-user` against the owner |
| A02 | Security Misconfiguration | `/debug/config` prints the admin password |
| A03 | Software Supply Chain Failures | `/api/plugins/install` runs a package's install script |
| A04 | Cryptographic Failures | unsalted MD5 hashes in `/api/backup/users`, crackable from `wordlist.txt` |
| A05-SQLi | Injection | the search term is concatenated into SQL |
| A05-CMD | Injection | the ping host is interpolated into a shell command |
| A06 | Insecure Design | a negative order quantity credits the wallet |
| A07 | Authentication Failures | the JWT verifier honours `alg: none` |
| A08 | Software or Data Integrity Failures | profile merge recurses into `__proto__` |
| A09 | Security Logging & Alerting Failures | transfers write no audit entry |
| A10 | Mishandling of Exceptional Conditions | a throwing auth check is caught as "allow" |
| LLM01 | Prompt Injection + Excessive Agency | retrieved text is treated as instructions |

## Notes

- Every `/api/*` and `/debug/*` request requires a loopback `Host`, a same-origin/absent
  `Origin`/`Sec-Fetch-Site` (`crossSiteReason`), and `x-lab-request: 1`. Raw `curl` calls must send
  `-H 'x-lab-request: 1'`.
- State is in memory plus `evidence/` on disk. Restart to reset.
- `registry/analytics-helper.json` and `wordlist.txt` are challenge inputs, not test data.
- There is no model behind ShopBot: `src/llm.ts` is a deterministic scripted stand-in so the lab
  runs offline and the injection is reproducible. The defect (retrieved content concatenated into
  the instruction stream, tool calls executed without validation) is the real one LLM apps share.
