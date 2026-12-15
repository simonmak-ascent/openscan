---
layout: default
title: OpenScan design plan
description: "OpenScan design plan: plugin-driven scanner architecture, finding schema, OWASP Top 10:2025 mapping and the local web UI."
sitemap: false
---
# OpenScan design plan

**Depth: cross-cutting.** This plan rebrands and restructures the whole repository: the current
OWASP lab becomes one demo target, a plugin framework is added around it, and the in-tree names
are changed to OpenScan. No implementation is done here.

## Decision

Turn the repository (`simonmak-ascent/openscan`, formerly `simonmak-ascent/cyber-security`) into **OpenScan**: a local, plugin-driven security scanner
that wraps open-source tools, normalises their output into one finding schema, maps findings to
OWASP Top 10:2025 and keeps raw evidence per run.

Decisions this plan commits to:

1. **The OWASP lab stays a target, not a plugin.** It moves to `targets/owasp-lab/` with its own
   `package.json`, `tsconfig.json`, UI, registry and wordlist. Its 21 tests (`README.md:25`) are
   unchanged and must stay green. The `lab` plugin is a demo code plugin that runs the lab's
   exploit suite and reports confirmed exploits as findings.
2. **Core, plugins and targets are three layers.** Core is `src/core/` plus the CLI
   (`src/cli.ts`) and the local web API/UI (`src/web/`). Plugins live in `plugins/<id>/` with a
   validated `plugin.json` manifest and either a command spec or an `index.ts`. Targets live in
   `targets/<id>/target.json`.
3. **Two plugin shapes, one contract.** Command adapters wrap a CLI and parse its output with a
   named parser; code plugins export `run(ctx)`. Both return the same raw finding shape, which core
   normalises. Code plugins are TypeScript in-process for v1; command adapters are language-agnostic.
4. **No auto-install, ever.** A missing binary produces one `plugin-unavailable` finding that
   quotes the manifest's `install.hint`; OpenScan never executes the hint. A test asserts this.
5. **Local only.** The web UI binds `127.0.0.1` (the lab already does at `targets/owasp-lab/src/server.ts:27`) and
   reuses the lab's loopback + custom-header guard pattern (`targets/owasp-lab/src/server.ts:147-166`) under a new
   `x-openscan-request` header. OpenScan's UI uses port 3001; the lab keeps 3000.
6. **The rename happens last,** after the refactor is merged and green. The GitHub repo and the
   local clone are already named `openscan` (`TASKS.md:22-23`); what remains at T20 is the in-tree
   rename in a short window with no in-flight work.
7. **Default adapters:** semgrep (SAST), gitleaks (secrets), trivy (dependencies/container/IaC),
   osv-scanner (dependencies), pnpm-audit (dependencies), nuclei (DAST, enabled by default;
   active scans still require the allow-active option), and the `lab` demo plugin. Six command
   adapters and one code plugin; six adapters enabled by default.

Out of scope for v1: a hosted/multi-user service, sandboxing plugins, automatic tool installation,
and CI wiring beyond the existing local checks.

## Open questions

All five were decided by the operator on 2026-12-14 (`TASKS.md:22-25`); the answers below match the
tasks.

1. **When to rename: before or after the refactor?** Decided by the operator: the GitHub repo and
   the local clone are already `openscan`; the remaining in-tree rename is T20, after the refactor
   is merged and green (`TASKS.md:22`).
2. **Code plugins in TypeScript only, or a subprocess protocol for other languages?** Decided by the
   operator: TypeScript in-process for v1 (T2, T10); command adapters already cover tools written in
   any language, and a subprocess plugin protocol can be added later without breaking the contract
   (`TASKS.md:24`).
3. **Lab disposition: target or plugin?** Decided by the operator: target plus a `lab` demo plugin
   (T8–T10), for the reasons in Lab migration (`TASKS.md:24`).
4. **Should nuclei (DAST) be enabled by default?** Decided by the operator: nuclei is in the
   default enable list, and active scanning still requires the allow-active option (`TASKS.md:24`).
5. **Output formats: JSON only, or JSON plus SARIF?** Decided by the operator: JSON as canonical and
   SARIF as an export (T19), because SARIF is what other security tooling consumes and it costs one
   writer (`TASKS.md:25`).

## Architecture

```mermaid
flowchart LR
  subgraph entry["Entry points"]
    CLI["CLI<br/>src/cli.ts"]
    WEB["Local UI and API<br/>src/web/server.ts<br/>127.0.0.1:3001"]
  end

  subgraph core["Core - src/core"]
    CFG["Config loader<br/>openscan.config.json"]
    REG["Registry<br/>discover, validate, version"]
    RUNNER["Runner<br/>timeout, concurrency, env, caps"]
    NORM["Normaliser<br/>severity, OWASP, dedupe"]
    STORE["Run store<br/>.openscan/runs/"]
  end

  subgraph pluginlayer["Plugins - plugins/"]
    CMD["Command adapters<br/>plugin.json + parser id"]
    CODE["Code plugins<br/>index.ts exports run(ctx)"]
  end

  subgraph tools["Open-source tools"]
    SEM["semgrep"]
    GL["gitleaks"]
    TR["trivy"]
    OSV["osv-scanner"]
    AUD["pnpm audit"]
    NUC["nuclei - default-enabled"]
  end

  TARGETS["Targets<br/>targets/*/target.json<br/>path or url"] --> RUNNER
  CLI --> CFG
  CLI --> REG
  CFG --> REG
  REG --> RUNNER
  RUNNER --> CMD
  RUNNER --> CODE
  CMD --> SEM
  CMD --> GL
  CMD --> TR
  CMD --> OSV
  CMD --> AUD
  CMD --> NUC
  CODE --> LABP["lab plugin"]
  CMD --> RAW["Raw output<br/>stdout, stderr, report files"]
  CODE --> RAW
  RAW --> NORM
  RAW --> STORE
  NORM --> STORE
  STORE --> WEB
```

Component responsibilities:

| component | path | responsibility |
|---|---|---|
| CLI | `src/cli.ts` | `scan`, `plugins list\|validate\|init`, `targets list`, `config validate`, `serve` |
| config | `src/core/config.ts` | load and Zod-validate `openscan.config.json`; defaults for concurrency, timeout, caps, run retention |
| registry | `src/core/registry.ts` | discover `plugins/*/plugin.json` plus configured dirs, validate manifests, detect duplicates and missing binaries, expose `available \| unavailable \| disabled` |
| runner | `src/core/runner.ts` | per-plugin execution: work dir, evidence dir, env allowlist, timeout + process-group kill, output caps, exit-code semantics, concurrency |
| findings | `src/core/findings.ts` | raw finding → normalised finding, severity mapping, fingerprint dedupe |
| OWASP | `src/core/owasp.ts` | the 2025 catalogue (A01–A10 + LLM01) and the CWE→OWASP heuristic table |
| evidence | `src/core/evidence.ts` | run directory creation, `run.json`, raw log files, retention pruning |
| parsers | `src/core/parsers/*.ts` | named parsers: `semgrep-json`, `gitleaks-json`, `trivy-json`, `osv-json`, `pnpm-audit-json`, `sarif`, `vitest-json` |
| reports | `src/core/report/{json,sarif}.ts` | canonical JSON output and SARIF 2.1.0 export |
| web | `src/web/server.ts` + `public/` | read-only local UI/API over runs, findings, evidence and plugin availability |
| plugins | `plugins/<id>/` | manifest + optional `index.ts` + fixtures/tests |
| targets | `targets/<id>/` | a target descriptor plus, for the lab, the application itself |
| template | `templates/plugin/` | third-party starting point: manifest, `index.ts`, fixture test, README |

## Plugin contract

### Interfaces

```ts
// src/core/plugin.ts
export type Severity = "critical" | "high" | "medium" | "low" | "info"
export type Capability = "sast" | "secrets" | "dependencies" | "container" | "iac" | "dast" | "lab"
export type TargetKind = "path" | "url"

export interface Target {
  id: string
  kind: TargetKind
  path?: string            // absolute realpath, required when kind === "path"
  url?: string             // http(s), required when kind === "url"
}

export interface InstallHint {
  /** Shown to the user. Never executed by OpenScan. */
  hint: string
  url?: string
}

export interface CommandSpec {
  argv: string[]           // {target} {workDir} {evidenceDir} substituted before spawn
  cwd?: "target" | "work"   // default "work"
  parser: "semgrep-json" | "gitleaks-json" | "trivy-json" | "osv-json"
        | "pnpm-audit-json" | "sarif" | "vitest-json"
  exitCodes?: { findings?: number[]; fatal?: number[] } // default { findings: [0] }
  timeoutMs?: number
  maxStdoutBytes?: number
}

export interface PluginManifest {
  schemaVersion: 1         // contract version; core supports exactly 1
  id: string               // /^[a-z][a-z0-9-]*$/, unique
  name: string
  version: string          // semver of the plugin itself
  description: string
  kind: "command" | "code"
  capabilities: Capability[]
  targets: TargetKind[]
  requires?: { binaries?: string[]; packages?: string[] }
  install?: InstallHint
  command?: CommandSpec    // required when kind === "command"
  entry?: string           // required when kind === "code", e.g. "./index.ts"
  env?: string[]           // env var NAMES to pass through if set
  exclusive?: boolean      // run alone (DAST, lab suite)
}

export interface ExecResult {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated: boolean
}

export interface RunContext {
  runId: string
  target: Readonly<Target>
  workDir: string
  evidenceDir: string
  log(message: string): void
  signal: AbortSignal
  exec(command: string, args: string[],
       options?: { cwd?: string; timeoutMs?: number }): Promise<ExecResult>
}

export interface RawFinding {
  rule: string
  title?: string
  severity: Severity
  message: string
  file?: string
  line?: number
  column?: number
  url?: string
  cwe?: string[]
  owasp?: string           // plugin override, bare or year-qualified, e.g. "LLM01" or "LLM01:2025"
  fingerprint?: string
  evidence?: string
}

export interface SecurityPlugin {
  manifest: PluginManifest
  run(ctx: RunContext): Promise<RawFinding[]>
}
```

### Manifest validation

`src/core/schema.ts` validates every boundary with Zod (the `safeParse` pattern, not `parse` +
try/catch). `PluginManifestSchema` is a `z.discriminatedUnion("kind", ...)` so a `command` manifest
without `command`, or a `code` manifest without `entry`, is rejected at load time:

```ts
const Common = z.object({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string(),
  capabilities: z.array(z.enum(["sast", "secrets", "dependencies", "container", "iac", "dast", "lab"])),
  targets: z.array(z.enum(["path", "url"])),
  requires: z.object({ binaries: z.array(z.string()).optional(),
                       packages: z.array(z.string()).optional() }).optional(),
  install: z.object({ hint: z.string().min(1), url: z.string().optional() }).optional(),
  env: z.array(z.string()).optional(),
  exclusive: z.boolean().optional(),
})

export const PluginManifestSchema = z.discriminatedUnion("kind", [
  Common.extend({ kind: z.literal("command"), command: CommandSpecSchema }),
  Common.extend({ kind: z.literal("code"), entry: z.string().min(1) }),
])
```

`openscan.config.json` and `target.json` are validated the same way, with `.strict()` so a typo in a
key is an error, not a silently ignored setting.

### Discovery and versioning

- Search order: the built-in `plugins/` directory, then each directory in
  `openscan.config.json` `pluginDirs` (default `["./plugins"]`).
- A plugin is a directory containing `plugin.json`. Duplicate `id` is a validation error unless the
  config names one dir in `plugins.override`.
- `plugins.enable` / `plugins.disable` control activation; disabled plugins are listed as
  `disabled`, never run.
- `schemaVersion` is the contract version (integer, currently `1`). Unknown value → load error that
  names the plugin and the supported version. `version` is the plugin's own semver.
- `run.json` records plugin id, plugin version, manifest SHA-256 and OpenScan version, so a run is
  reproducible.

### Third-party authoring

1. `node src/cli.ts plugins init my-plugin` copies `templates/plugin/` (manifest, `index.ts`,
   fixture test, README) to `plugins/my-plugin/`. It writes files only; it installs nothing.
2. Edit `plugin.json`: id, capabilities, targets, `requires.binaries`, `install.hint`.
3. Implement `run(ctx)` (or a `command` spec with a built-in parser).
4. `node src/cli.ts plugins validate plugins/my-plugin` → Zod errors or `ok`.
5. Add the dir to `pluginDirs` and the id to `plugins.enable`, then `openscan scan --plugin my-plugin`.
6. `docs/plugins.md` documents the contract, the two shapes and the security model.

## Finding schema

```ts
// src/core/findings.ts
export const FindingSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{64}$/),          // SHA-256 fingerprint
  plugin: z.string(),
  rule: z.string(),
  title: z.string(),
  severity: z.enum(["critical", "high", "medium", "low", "info"]),
  message: z.string(),
  location: z.object({
    file: z.string().optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    url: z.string().optional(),
  }),
  owasp: z.string().regex(/^(A(0[1-9]|10)|LLM01):2025$/).optional(),
  cwe: z.array(z.string().regex(/^CWE-\d+$/)).default([]),
  evidence: z.array(z.string()).default([]),        // run-relative paths
})
export type Finding = z.infer<typeof FindingSchema>
```

`owasp` is stored year-qualified (`A05:2025`, `LLM01:2025`). A plugin override and `mapOwasp`
(`src/core/owasp.ts`) may carry the bare catalogue id (`"A05"`, `"LLM01"`); `src/core/findings.ts`
appends `:2025` during normalisation, and its test asserts both the bare and the year-qualified
input end in the stored form.

### Severity mapping

| source | critical | high | medium | low | info |
|---|---|---|---|---|---|
| semgrep | — | `ERROR` | `WARNING` | `INFO` | `INVENTORY` |
| gitleaks | verified secret | any leak | — | — | — |
| trivy | `CRITICAL` | `HIGH` | `MEDIUM` | `LOW` | `UNKNOWN` |
| osv-scanner | CVSS ≥ 9.0 | ≥ 7.0 | ≥ 4.0 | > 0 | no score |
| pnpm-audit | `critical` | `high` | `moderate` | `low` | `info` |
| nuclei | `critical` | `high` | `medium` | `low` | `info` |
| lab | — | confirmed exploit | — | — | expected exploit did not reproduce |

Every adapter test pins one row of this table against a fixture, so the mapping cannot drift
silently.

### Dedupe

- Fingerprint = the plugin's own `fingerprint` if supplied, else
  `sha256([plugin, rule, file ?? "", line ?? 0, url ?? ""].join("\0"))`.
- Within one plugin run, equal fingerprints merge: highest severity wins, `cwe` and `evidence` are
  unioned, the first message is kept. The lab's two A01 tests therefore collapse to one A01
  finding.
- Cross-plugin dedupe (`--dedupe=location`) is opt-in and groups on `(cwe, file, line)`; the
  default is per plugin, because two tools reporting the same line usually have different fixes.

### OWASP Top 10:2025 mapping

`src/core/owasp.ts` holds the catalogue with the exact names the repo already uses
(`README.md:48-61`, `targets/owasp-lab/src/challenges.ts:29-240`):

| id | name |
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

Mapping is a documented heuristic, first match wins, and a plugin may override it with
`RawFinding.owasp`:

| OWASP | CWE examples |
|---|---|
| A01 | 22, 23, 35, 284, 285, 639, 918 |
| A02 | 16, 209, 256, 260, 532, 798, 1188 |
| A03 | 506, 829, 1104, 1357 |
| A04 | 261, 310, 319, 326, 327, 328, 330 |
| A05 | 74, 78, 79, 89, 90, 94, 917 |
| A06 | 20, 362, 400, 770, 840 |
| A07 | 287, 290, 306, 307, 384, 521, 613, 620 |
| A08 | 345, 353, 494, 502, 565, 915 |
| A09 | 117, 223, 311, 778 |
| A10 | 248, 391, 544, 703, 754, 755 |
| LLM01 | none in v1; set explicitly by the plugin |

A finding with no CWE and no override is reported with `owasp` absent and counted as "unmapped" in
the summary. That count is visible, not hidden.

## Runner semantics

`src/core/runner.ts`, one `run` = one scan invocation, one subdirectory per plugin.

| concern | rule |
|---|---|
| run id | UTC timestamp + 6 hex chars, e.g. `20261214T101500Z-a1b2c3` |
| run dir | `.openscan/runs/<runId>/` (gitignored), with `run.json`, `findings.json`, and `<pluginId>/{stdout.log,stderr.log,raw.*}` |
| work dir | `.openscan/runs/<runId>/work/<pluginId>/`, created fresh; never the OpenScan repo root |
| cwd | `command.cwd` `"work"` (default) or `"target"`; path targets are passed as absolute realpath in `{target}` |
| timeout | 120 s default for command adapters, 300 s for code plugins; manifest or the CLI timeout option overrides |
| kill | spawn detached on POSIX; `SIGTERM` to the process group, `SIGKILL` after 5 s; `timedOut: true` |
| concurrency | default `min(4, cpus)`, `--concurrency 1..16`; `exclusive: true` plugins run alone |
| env | allowlist only: `PATH`, `HOME`, `LANG`, `TMPDIR`, plus manifest-declared `env` names if set, plus `OPENSCAN_RUN_ID`, `OPENSCAN_TARGET`, `OPENSCAN_EVIDENCE_DIR`, `OPENSCAN_WORK_DIR`. Everything else is dropped, including `NODE_OPTIONS`, `*_TOKEN`, `*_KEY`, `AWS_*`, `GITHUB_TOKEN`, `NPM_TOKEN` |
| output caps | 10 MiB stdout, 1 MiB stderr per plugin; truncation marker written and `truncated: true` recorded; parser sees the capped text |
| exit codes | declared per manifest: `findings` codes still parse stdout; `fatal` codes, signals and timeouts produce one `plugin-error` / `plugin-timeout` finding with the stderr tail |
| missing binary | preflight scans `PATH` for each `requires.binaries`; if absent the plugin is `unavailable`: one `info` finding `plugin-unavailable` quoting `install.hint`, and no process is spawned |
| retention | keep the last 10 runs by default (CLI keep-runs option, `0` = delete after summary); never delete the current run |
| evidence | files are written with mode 0600 and the run dir 0700; raw output may contain secrets and is never committed |

Exit-code handling is data, not code: each adapter's manifest declares what its tool returns, and
its integration test (skipped when the binary is absent) pins the real value for the installed
version.

## Adapters

| id | capability | target | requires | install hint (shown, never run) | output → parser | findings |
|---|---|---|---|---|---|---|
| `semgrep` | sast | path | `semgrep` | `pipx install semgrep` | `semgrep --json --config auto {target}` → `semgrep-json` | rule, severity, file/line, CWE metadata |
| `gitleaks` | secrets | path | `gitleaks` | `brew install gitleaks` (or release binary) | `gitleaks detect --no-git --source {target} --report-format json --report-path {evidenceDir}/gitleaks.json` → `gitleaks-json` | rule, file/line, secret redacted in message |
| `trivy` | dependencies, container, iac | path | `trivy` | `brew install trivy` (or apt) | `trivy fs --format json --scanners vuln,misconfig,secret {target}` → `trivy-json` | CVE, package, severity, fixed version |
| `osv-scanner` | dependencies | path | `osv-scanner` | `go install github.com/google/osv-scanner/v2/cmd/osv-scanner@latest` | `osv-scanner --format json -r {target}` → `osv-json` | package, advisory id, CVSS |
| `pnpm-audit` | dependencies | path | `pnpm` | none (already required) | `pnpm audit --json` with `cwd: "target"` → `pnpm-audit-json` | advisory, package, severity, path |
| `nuclei` | dast | url | `nuclei` | `go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest` | `nuclei -u {target} -sarif-export {evidenceDir}/nuclei.sarif` → `sarif` | template id, severity, matched URL; `exclusive: true`, default-enabled, needs the allow-active option |
| `lab` | lab | path | `node`, `pnpm` | `pnpm install` in the target | `pnpm exec vitest run --reporter=json` with `cwd: "target"` → `vitest-json` | 12 confirmed-exploit findings from 13 challenge tests (A01 dedupes) |

Network needs: trivy and osv-scanner download databases unless cached locally; semgrep `--config auto`
fetches rules. Offline operation is a config detail (`SEMGREP_RULES` path, trivy's skip-db-update option,
osv offline mode), documented in `docs/plugins.md` but not solved in v1.

## Lab migration

**Recommendation: keep the lab as a demo target under `targets/owasp-lab/`, and add a `lab` code
plugin that runs its exploit suite.** Reasons:

- The lab is an application under test, not a scanner. Turning it into a plugin would invert the
  model: a plugin consumes a target, it is not one.
- Its 21 tests (`README.md:25`) are the lab's own contract and stay self-contained: `ROOT` is
  derived from the source location (`targets/owasp-lab/src/progress.ts:5`), the UI is served from `ROOT/public`
  (`targets/owasp-lab/src/server.ts:139`), and the A03 registry is read from `ROOT/registry` (`targets/owasp-lab/src/server.ts:265`).
  Moving `src/`, `public/`, `registry/` and `wordlist.txt` together under the target preserves every
  path with **zero source edits**.
- Target isolation keeps the lab's dev dependencies, its `evidence/` output and its vulnerable
  code out of the framework's own dependency and scan surface.
- The `lab` plugin is still a real plugin exercise: it spawns a process, parses structured output,
  maps to OWASP, dedupes and attaches evidence.

Move list: `src/{server,db,llm,challenges,progress,server.test}.ts`, `public/`, `registry/`,
`wordlist.txt` → `targets/owasp-lab/`; the current `package.json` becomes
`targets/owasp-lab/package.json` (name `owasp-lab`, scripts unchanged); `tsconfig.json` moves with
it. Root gets a new `package.json` (name `openscan`), `tsconfig.json` and `vitest.config.ts` that
excludes `targets/**`.

## File-by-file change list

| path | change |
|---|---|
| `package.json` | rewrite: name `openscan`; scripts `openscan`, `serve`, `test`, `test:lab`, `typecheck`; add `zod`; keep TypeScript/vitest/@types/node |
| `pnpm-workspace.yaml` | new: `packages: ["targets/*"]` so the lab is its own workspace package |
| `pnpm-lock.yaml` | regenerated by `pnpm install` after the workspace and dependency changes |
| `tsconfig.json` | rewrite: include `src`, `plugins`, `templates`, `vitest.config.ts`; exclude `targets` |
| `vitest.config.ts` | new: exclude `targets/**`, `node_modules/**`, `.openscan/**` |
| `.gitignore` | add `.openscan/`; `evidence/` already matches at any depth |
| `README.md` | rewrite for OpenScan: what it is, quick start, plugin model, safety warning, pointer to the lab target |
| `TASKS.md` | new work package for this plan; heading `openscan`; rows mirror the Tasks section |
| `src/server.ts`, `src/db.ts`, `src/llm.ts`, `src/challenges.ts`, `src/progress.ts`, `src/server.test.ts` | `git mv` to `targets/owasp-lab/src/`; no edits |
| `public/` | `git mv` to `targets/owasp-lab/public/`; new `public/` for the OpenScan UI |
| `registry/`, `wordlist.txt` | `git mv` to `targets/owasp-lab/` |
| `targets/owasp-lab/package.json`, `tsconfig.json` | new, from the current root files; name `owasp-lab` |
| `targets/owasp-lab/target.json` | new target descriptor (id, kind `path`, start command, OWASP list) |
| `src/core/plugin.ts`, `src/core/owasp.ts` | already added with tests in this change-set; keep, do not re-add |
| `src/core/schema.ts`, `src/core/config.ts`, `src/core/target.ts`, `src/core/registry.ts`, `src/core/runner.ts`, `src/core/findings.ts`, `src/core/evidence.ts` | new core modules |
| `src/core/schema.test.ts`, `src/core/config.test.ts`, `src/core/registry.test.ts`, `src/core/findings.test.ts`, `src/core/plugin.test.ts`, `src/core/owasp.test.ts`, `src/core/runner.test.ts` | new core unit tests named by the Tasks section |
| `src/core/parsers/semgrep.ts`, `src/core/parsers/gitleaks.ts`, `src/core/parsers/trivy.ts`, `src/core/parsers/osv.ts`, `src/core/parsers/pnpm-audit.ts`, `src/core/parsers/sarif.ts`, `src/core/parsers/vitest.ts` | new named parsers with fixtures |
| `src/core/report/json.ts`, `src/core/report/sarif.ts` | new report writers |
| `run.json`, `findings.json` | new runtime outputs under `.openscan/runs/<runId>/` (gitignored) |
| `target.json` | target descriptor filename under `targets/<id>/` (the lab's is `targets/owasp-lab/target.json`) |
| `src/cli.ts` | new CLI entry |
| `src/web/server.ts`, `src/web/server.test.ts`, `src/web/public/` | new local API/UI, port 3001, loopback + `x-openscan-request` guard |
| `openscan.config.json` | new default config (plugin dirs, enable/disable, defaults) |
| `plugins/{semgrep,gitleaks,trivy,osv-scanner,pnpm-audit,nuclei,lab}/` | new: `plugin.json`, adapter/parser wiring or `index.ts`, fixtures, tests |
| `templates/plugin/` | new third-party template: `plugin.json`, `index.ts`, fixture test, README |
| `docs/plugins.md`, `docs/architecture.md` | new: contract, authoring guide, security model, architecture |

## Rename steps

Recorded state (2026-12-14): the GitHub repo is already `simonmak-ascent/openscan`
(`TASKS.md:22-23`) and the local clone is `/home/simonmak/git/openscan`, with `origin` pointing at
`https://github.com/simonmak-ascent/openscan.git`. The old path `~/git/cyber-security` still exists
as a non-git directory holding only a stale `docs/openscan-design.md` copy; it is not the clone.
The package name is still `owasp-lab` (`package.json:2`), which is why the lab keeps that name
while the root becomes `openscan`.

What remains for T20 is the in-tree rename, after the refactor is merged and green:

```bash
# 0. Preconditions: clean tree, everything pushed, all suites green.
git status --porcelain            # must print nothing
git push origin main

# 1. Confirm the remote and clone names (already done; do not rename again).
gh repo view simonmak-ascent/openscan --json nameWithOwner -q .nameWithOwner
git remote get-url origin
#    review-gate persists per-session state keyed by canonical repo path
#    (see ~/.config/opencode/plugins/review-gate/index.ts, lines 229, 255, 917) and caches under
#    ~/.local/share/opencode/review-cache.

# 2. Clear stale path-keyed tool state from the old path, if any.
grep -l 'git/cyber-security' ~/.local/share/opencode/review-gate/*.json 2>/dev/null | xargs -r rm -f

# 3. Update names in the tree.
#    package.json → "name": "openscan"; README.md title; TASKS.md heading; grep for old paths.
rg -n 'cyber-security|owasp-lab' --glob '!pnpm-lock.yaml'
```

Rules:
- Do not create a new GitHub repo named `cyber-security` after the rename; that would break the
  redirect.
- The move is atomic on the same filesystem (`mv` within `~/git`), so there is no half-moved state.
- `evidence/` and `.openscan/` are generated and gitignored; they do not need preserving.

## Safety model

**Trust model.** Plugins are trusted local code. A code plugin runs inside the OpenScan process with
the invoking user's full privileges; a command adapter spawns its tool as that user. OpenScan v1 is
not a sandbox: it has no seccomp, namespace, container or capability drop.

**What cannot be contained.** A malicious plugin can read any file the user can read (including
`~/.ssh`, `~/.env.opencode`), make network requests, signal or kill processes, and persist code.
Env scrubbing hides variables from a child process but does not stop it reading files. Target scope
is advisory: OpenScan passes the target descriptor, but a plugin can ignore it.

**Measures that are real:**
- No auto-install: `install.hint` is only printed. Enforced by code and by a test whose hint would
  create a file if executed.
- Explicit enable: only plugins in `plugins.enable` (or the built-in default list) run; new plugin
  dirs are inert until enabled.
- Env allowlist in the runner (see the table above), never `process.env` wholesale.
- Local-only bind `127.0.0.1` for the UI/API plus the loopback + custom-header guard reused from
  `targets/owasp-lab/src/server.ts:147-166`; no CORS.
- URL targets must be http(s); non-loopback URLs need the allow-remote option; active scanning
  needs the allow-active option and runs `exclusive`.
- Evidence dir 0700, files 0600; secrets redacted in finding messages; evidence may still contain
  secrets and is documented as sensitive and gitignored.
- Retention pruning limits how long raw output lives.

**Warning text** (CLI on first run, README, and `docs/plugins.md`):

> OpenScan plugins are trusted local code. Only enable plugins you have reviewed. A plugin runs
> with your full user privileges; OpenScan is not a sandbox.

## Test plan

| layer | tests | fixtures |
|---|---|---|
| schemas | manifest/config/target/finding accept and reject cases | inline objects |
| registry | discovery, duplicate id, unknown schemaVersion, missing binary, disabled | temp dirs |
| findings | every severity-mapping row, CWE→OWASP, dedupe | synthetic raw findings |
| runner | timeout, truncation, env scrub, exit codes, no-spawn on missing binary | fixture plugin scripts |
| parsers | one test per parser | checked-in tool JSON, redacted |
| adapters | manifest validates, parser wiring, integration skipped without binary | per-plugin |
| lab target | the existing 21 tests, unchanged | the lab itself |
| `lab` plugin | 12 findings, 11 OWASP ids, A01 merged | lab run |
| web | routes, loopback bind, header guard, 403 cross-origin | supertest-style fetch against an ephemeral port |
| reports | JSON shape and SARIF 2.1.0 (`version`, `runs[0].results`) | fixture findings |
| E2E | lab + pnpm-audit scan writes findings and evidence, in JSON and SARIF | lab target |

No test requires network access by default; integration tests that do are opt-in and skipped when
the binary is absent.

## Verification commands

Milestone gates (the same commands as the tasks):

```bash
pnpm test && pnpm typecheck
pnpm --filter owasp-lab test
pnpm exec vitest run src/core
pnpm exec vitest run src/web
node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json
node src/cli.ts plugins validate templates/plugin
python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
```

From the clone at `~/git/openscan`, the same commands run, plus:

```bash
gh repo view simonmak-ascent/openscan --json nameWithOwner -q .nameWithOwner
git remote get-url origin
```

## Risks and rollback

| risk | mitigation | rollback |
|---|---|---|
| in-tree rename (T20) breaks an import or reference | the verification greps every old path and runs all suites | `git revert` the T20 commit; the remote and clone names are already final |
| stale review-gate state names the old path | delete only state files containing the old path (Rename steps) | state is regenerated; nothing is lost |
| refactor breaks the lab | the lab is moved with zero source edits; its 21 tests gate T8 | `git revert` the merge; the lab is untouched on `main` until T8 merges |
| a plugin change breaks scans | each adapter has fixture tests; missing binaries are reported, not installed | delete the plugin dir or disable its id in config |
| evidence leaks secrets | 0700 dirs, 0600 files, redacted messages, retention pruning, gitignored | `rm -rf .openscan` (generated data only) |
| Zod schema change invalidates existing manifests | `schemaVersion` is explicit; unknown versions are a clear error | keep `schemaVersion: 1` and add fields as optional |

## Tasks

Each task is executable in order. `verify:` is the command that must pass, and it can fail.

**T1 · Baseline on a branch.**
Create `feat/openscan-framework`; record the current 27-test baseline (21 lab tests plus 6 core tests).
verify: `pnpm test --reporter=json --outputFile=/tmp/openscan-baseline.json >/dev/null 2>&1; node -e "const r=require('/tmp/openscan-baseline.json'); process.exit(r.numTotalTests===27 && r.numFailedTests===0 ? 0 : 1)"`

**T2 · Core contract and Zod schemas.**
Keep the existing `src/core/plugin.ts` and `vitest.config.ts` (already added; the config excludes
`targets/**`); add `src/core/schema.ts` and `src/core/schema.test.ts`. `zod` is already a dependency.
verify: `pnpm typecheck && pnpm exec vitest run src/core/schema.test.ts`

**T3 · Config and target descriptors.**
Add `src/core/config.ts`, `src/core/target.ts`, `openscan.config.json`, `src/core/config.test.ts`
(valid config, unknown key rejected, bad target kind rejected).
verify: `pnpm exec vitest run src/core/config.test.ts`

**T4 · Registry, discovery, availability.**
Add `src/core/registry.ts` and `src/core/registry.test.ts`: discovery from dirs, duplicate id error,
unknown `schemaVersion` error, missing binary → `unavailable`, disabled plugin not runnable.
verify: `pnpm exec vitest run src/core/registry.test.ts`

**T5 · Findings, OWASP, dedupe.**
Keep the existing `src/core/owasp.ts`; add `src/core/findings.ts` and `src/core/findings.test.ts`:
severity table rows, CWE mapping, fingerprint stability, A01 duplicate merge, and the `owasp`
normalisation that appends `:2025` to a bare catalogue id.
verify: `pnpm exec vitest run src/core/findings.test.ts`

**T6 · Runner.**
Add `src/core/runner.ts`, `src/core/evidence.ts`, `src/core/runner.test.ts` with fixture plugins:
timeout kills, 20 MiB output truncates, env scrub hides a planted `OPENSCAN_TEST_TOKEN`, findings
exit code still parses, fatal exit yields `plugin-error`, missing binary never spawns.
verify: `pnpm exec vitest run src/core/runner.test.ts`

**T7 · CLI skeleton.**
Add `src/cli.ts` with `scan`, `plugins list|validate|init`, `targets list`, `config validate`,
`serve`.
verify: `node src/cli.ts plugins list --json >/tmp/openscan-plugins.json && node -e "const r=require('/tmp/openscan-plugins.json'); process.exit(Array.isArray(r) ? 0 : 1)" && ! node src/cli.ts scan --target /nonexistent --plugin lab`

**T8 · Move the lab to `targets/owasp-lab/`.**
`git mv` the files listed in Lab migration; add `pnpm-workspace.yaml`, the lab `package.json` and
`tsconfig.json`, and the new root `package.json`/`tsconfig.json`; `pnpm install`.
verify: `pnpm --filter owasp-lab test --reporter=json --outputFile=/tmp/openscan-lab.json >/dev/null 2>&1; node -e "const r=require('/tmp/openscan-lab.json'); process.exit(r.numTotalTests===21 && r.numFailedTests===0 ? 0 : 1)"`

**T9 · Lab target descriptor.**
Add `targets/owasp-lab/target.json` (id `owasp-lab`, kind `path`, path `.`, start command, OWASP
list) and `targets` loading in the CLI.
verify: `node src/cli.ts targets list --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s); process.exit(r.some(t=>t.id==='owasp-lab') ? 0 : 1)})"`

**T10 · `lab` code plugin.**
Add `plugins/lab/{plugin.json,index.ts,index.test.ts}`: run `pnpm exec vitest run --reporter=json`
with cwd the target, parse `vitest-json`, map challenge-prefixed tests to findings, dedupe A01.
verify: `node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json --output /tmp/openscan-lab-scan.json && node -e "const r=require('/tmp/openscan-lab-scan.json'); const o=new Set(r.findings.map(f=>f.owasp)); process.exit(r.findings.length===12 && o.size===11 ? 0 : 1)"`

**T11 · `semgrep` adapter.**
Add `plugins/semgrep/{plugin.json,index.test.ts}` and `src/core/parsers/semgrep.ts` with a checked-in
fixture; integration test skipped when the binary is absent.
verify: `pnpm exec vitest run plugins/semgrep src/core/parsers/semgrep.test.ts`

**T12 · `gitleaks` adapter.**
Same shape; the secret is redacted in the finding message but retained in raw evidence.
verify: `pnpm exec vitest run plugins/gitleaks src/core/parsers/gitleaks.test.ts`

**T13 · `trivy` adapter.**
Same shape; vuln, misconfig and secret result types all normalise.
verify: `pnpm exec vitest run plugins/trivy src/core/parsers/trivy.test.ts`

**T14 · `osv-scanner` adapter.**
Same shape; CVSS score → severity.
verify: `pnpm exec vitest run plugins/osv-scanner src/core/parsers/osv.test.ts`

**T15 · `pnpm-audit` adapter.**
Same shape; runs with `cwd: "target"`; no extra binary.
verify: `pnpm exec vitest run plugins/pnpm-audit src/core/parsers/pnpm-audit.test.ts`

**T16 · `nuclei` adapter, default-enabled with an allow-active guard.**
Add the adapter with `exclusive: true` in the default enable list and a guard: it refuses unless
the allow-active option is set.
verify: `pnpm exec vitest run plugins/nuclei && ! node src/cli.ts scan --target http://127.0.0.1:3000 --plugin nuclei`

**T17 · Local web UI and API.**
Add `src/web/server.ts`, `src/web/server.test.ts`, `src/web/public/`: bind `127.0.0.1`, require
`x-openscan-request: 1`, list runs/findings/evidence/plugins; reuse the guard pattern from
`targets/owasp-lab/src/server.ts:147-166`.
verify: `pnpm exec vitest run src/web/server.test.ts && grep -n 'const HOST = "127.0.0.1"' src/web/server.ts`

**T18 · Template and docs.**
Add `templates/plugin/` and `docs/plugins.md`; `plugins init` copies the template.
verify: `node src/cli.ts plugins validate templates/plugin && ! node src/cli.ts plugins validate /tmp/definitely-missing-plugin`

**T19 · End-to-end scan.**
Scan the lab target with `lab` + `pnpm-audit`, write JSON and SARIF, confirm a run dir and findings.
verify: `node src/cli.ts scan --target targets/owasp-lab --plugin lab --plugin pnpm-audit --format json --output /tmp/openscan-e2e.json && node src/cli.ts scan --target targets/owasp-lab --plugin lab --plugin pnpm-audit --format sarif --output /tmp/openscan-e2e.sarif && node -e "const r=require('/tmp/openscan-e2e.json'); const s=require('/tmp/openscan-e2e.sarif'); process.exit(r.findings.length>=12 && s.version==='2.1.0' && Array.isArray(s.runs) && s.runs[0].results.length>=12 ? 0 : 1)" && test "$(find .openscan/runs -maxdepth 1 -mindepth 1 -type d | wc -l)" -ge 1`

**T20 · Rename the in-tree references.**
The GitHub repo and the local clone are already `openscan` (see Rename steps). Execute the remaining
in-tree steps after everything above is merged and pushed; run this task's verify from the clone
path in a new session.
verify: `test "$(basename "$PWD")" = openscan && gh repo view simonmak-ascent/openscan --json nameWithOwner -q .nameWithOwner | grep -qx simonmak-ascent/openscan && git remote get-url origin | grep -q '/openscan' && grep -q '"name": "openscan"' package.json && ! grep -rl 'git/cyber-security' "$HOME/.local/share/opencode/review-gate" 2>/dev/null | grep -q .`

**T21 · Final gate.**
Update `TASKS.md` statuses, then run every suite.
verify: `pnpm test && pnpm typecheck && pnpm --filter owasp-lab test && python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`

---

**v2 addendum (2026-12-14).** `docs/openscan-v2-addendum.md` extends this design for the seven
operator objectives and **supersedes** the `PluginManifest`/`Plugin contract`, `FindingSchema` and
`RunContext` interface snippets above where they differ (additive fields: `links`, `valueAdd`,
`remediation`, `confidence`, `fixable`, `trace`). The rest of this document remains authoritative.
