/** The plugin contract: what a plugin declares, and what core hands it in return. */

export type Severity = "critical" | "high" | "medium" | "low" | "info"
export type Capability =
  | "sast"
  | "secrets"
  | "dependencies"
  | "container"
  | "iac"
  | "dast"
  | "binary"
  | "mobile"
  | "lab"
export type TargetKind = "path" | "url" | "host"

export interface Target {
  id: string
  kind: TargetKind
  /** Absolute realpath; required when kind is "path". */
  path?: string
  /** http(s) URL; required when kind is "url". */
  url?: string
  /** Hostname or IP; required when kind is "host". */
  host?: string
}

export interface InstallHint {
  /** Shown to the user. Never executed by OpenScan. */
  hint: string
  url?: string
}

/** Where a plugin's upstream tool lives, so every report can link back to it. */
export interface PluginLinks {
  /** Absolute https URL of the tool. */
  homepage: string
  /** Absolute https URL of its source repository. */
  repository?: string
  /** SPDX identifier, e.g. `MIT` or `Apache-2.0`. */
  license?: string
}

export type ParserId =
  | "semgrep-json"
  | "gitleaks-json"
  | "trivy-json"
  | "osv-json"
  | "pnpm-audit-json"
  | "nuclei-jsonl"
  | "sarif"
  | "vitest-json"
  | "bandit-json"
  | "njsscan-json"
  | "trufflehog-jsonl"
  | "grype-json"
  | "checkov-json"
  | "hadolint-json"
  | "zap-json"
  | "httpx-jsonl"
  | "wafw00f-json"
  | "dalfox-json"
  | "dockle-json"
  | "kics-json"
  | "wapiti-json"
  | "nikto-json"
  | "nikto-xml"
  | "kubescape-json"
  | "ssh-audit-json"
  | "tlsx-jsonl"
  | "kingfisher-json"
  | "titus-json"
  | "secretlint-json"
  | "grant-json"
  | "pip-audit-json"
  | "betterleaks-json"
  | "patty-json"
  | "cargo-audit-json"
  | "katana-jsonl"
  | "ffuf-jsonl"
  | "naabu-jsonl"
  | "checkdmarc-json"
  | "gobuster-text"
  | "floss-json"
  | "kubeconform-json"
  | "conftest-json"
  | "yara-json"
  | "guarddog-json"
  | "capa-json"

export interface CommandSpec {
  /** `{target}`, `{host}`, `{workDir}`, `{evidenceDir}` and `{pluginDir}` are substituted before spawn. */
  argv: string[]
  /** Default "work". */
  cwd?: "target" | "work"
  /** Copy only these plain target-root files into an isolated cwd (no target workspace config). */
  isolatedFiles?: string[]
  /** Environment values merged into the child env. */
  envValues?: Record<string, string>
  parser: ParserId
  /** Default { findings: [0] }. */
  exitCodes?: { findings?: number[]; fatal?: number[] }
  /** 0 means no time cap (the process is still killed on abort). */
  timeoutMs?: number
  maxStdoutBytes?: number
}

export interface PluginManifest {
  /** Contract version; core supports exactly 1. */
  schemaVersion: 1
  /** /^[a-z][a-z0-9-]*$/, unique across the registry. */
  id: string
  name: string
  /** The plugin's own semver. */
  version: string
  description: string
  kind: "command" | "code"
  capabilities: Capability[]
  targets: TargetKind[]
  requires?: { binaries?: string[]; packages?: string[] }
  install?: InstallHint
  /** Required when kind is "command". */
  command?: CommandSpec
  /** Required when kind is "code", e.g. "./index.ts". */
  entry?: string
  /** Environment variable NAMES passed through to the child, if set. */
  env?: string[]
  /** Run alone (DAST, lab suite). */
  exclusive?: boolean
  /** Never read or write the scan cache for this adapter's raw stdout. */
  cacheExcluded?: boolean
  /** Back-links to the upstream tool (objective 5). */
  links?: PluginLinks
  /** One sentence on what OpenScan adds on top of the tool itself (objective 6). */
  valueAdd?: string
}

export interface ExecResult {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated: boolean
  /** True when the caller signal (a run deadline) stopped the child. */
  aborted?: boolean
}

export interface RunContext {
  runId: string
  target: Readonly<Target>
  workDir: string
  evidenceDir: string
  log(message: string): void
  /** Append a checkpoint to the run's trace; `event` is namespaced as `plugin:<event>`. */
  trace(event: string, data?: Record<string, unknown>): void
  /** Validated extra argv from `plugins.args` (command adapters) or extra plugin args (code). */
  args: readonly string[]
  /**
   * `args` with its `{env:NAME}` / `{file:path}` references resolved (the same entries when none
   * is a reference). Opt in by spreading it into `exec`; never log it.
   */
  resolvedArgs: readonly string[]
  /** The config root a `{file:path}` payload reference resolves against (optional, additive). */
  root?: string
  /** Whether credentialed consent was granted for this run (`--allow-credentialed`). */
  allowCredentialed?: boolean
  signal: AbortSignal
  exec(
    command: string,
    args: string[],
    options?: {
      cwd?: string
      timeoutMs?: number
      signal?: AbortSignal
      /** Extra child environment entries merged over the runner's allowlisted environment. */
      env?: Record<string, string>
    },
  ): Promise<ExecResult>
}

/** What an adapter reports. Core normalises it into a Finding. */
/** One step in a code flow: where it happened and what the tool said about it. */
export interface CodeFlowLocation {
  file?: string
  line?: number
  message?: string
}

/** A tool's trace of how data reached a finding (e.g. a SARIF thread flow). */
export interface CodeFlow {
  message?: string
  locations: CodeFlowLocation[]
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
  /** Plugin override, bare or year-qualified, e.g. "LLM01" or "LLM01:2025"; normalised to the year-qualified form. */
  owasp?: string
  fingerprint?: string
  evidence?: string
  /** How to fix it, in the tool's or the plugin's words. */
  remediation?: string
  /** The tool's trace of how the finding was reached, when it reports one. */
  codeFlows?: CodeFlow[]
  /** 0..1, when the tool reports one. Absent means the tool said nothing. */
  confidence?: number
  /** Whether advisory data names a fixed version. Absent means unknown. */
  fixable?: boolean
  /** Optional explicit OWASP ASVS 5.0.0 requirement ids (e.g. `v5.0.0-1.2.4`). */
  asvs?: string[]
}

/** What a code plugin's entry module must export as its default: the manifest lives in plugin.json. */
export interface PluginModule {
  run(ctx: RunContext): Promise<RawFinding[]>
}

export interface SecurityPlugin extends PluginModule {
  manifest: PluginManifest
}
