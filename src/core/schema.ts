/**
 * Zod schemas for every boundary: plugin manifests, OpenScan config and target descriptors.
 *
 * `safeParse` is the only way in (a `parse` + try/catch loses the issue list). Objects are
 * `.strict()` so a typo in a key is an error, not a silently ignored setting.
 */
import { z } from "zod"

import type { PluginManifest } from "./plugin.ts"
import { secretRefSyntaxProblem } from "./secret-ref.ts"

export const SeveritySchema = z.enum(["critical", "high", "medium", "low", "info"])
export const CapabilitySchema = z.enum([
  "sast",
  "secrets",
  "dependencies",
  "container",
  "iac",
  "dast",
  "binary",
  "mobile",
  "lab",
])
export const TargetKindSchema = z.enum(["path", "url", "host"])

/**
 * Hostname, IP (v4 or v6, optionally bracketed) with an optional port, or a CIDR block;
 * never option-like.
 */
export const HostSchema = z
  .string()
  .min(1)
  .max(263)
  .regex(/^(?![\s-])[A-Za-z0-9._:\[\]/-]+$/, "must be a hostname, IP, host:port or CIDR")
  .refine((value) => {
    if (!value.includes("/")) return true
    const [address, prefix, ...rest] = value.split("/")
    if (rest.length > 0 || prefix === undefined || !/^\d{1,3}$/.test(prefix)) return false
    const length = Number(prefix)
    const isV6 = address?.includes(":") === true
    const addressOk = isV6
      ? /^[0-9A-Fa-f:]+$/.test(address ?? "")
      : /^\d{1,3}(\.\d{1,3}){3}$/.test(address ?? "")
    return addressOk && (isV6 ? length <= 128 : length <= 32)
  }, "must be a CIDR block with a valid prefix")
export const ParserIdSchema = z.enum([
  "semgrep-json",
  "gitleaks-json",
  "trivy-json",
  "osv-json",
  "pnpm-audit-json",
  "nuclei-jsonl",
  "sarif",
  "vitest-json",
  "bandit-json",
  "njsscan-json",
  "trufflehog-jsonl",
  "grype-json",
  "checkov-json",
  "hadolint-json",
  "zap-json",
  "httpx-jsonl",
  "wafw00f-json",
  "dalfox-json",
  "dockle-json",
  "kics-json",
  "wapiti-json",
  "nikto-json",
  "nikto-xml",
  "kubescape-json",
  "ssh-audit-json",
  "tlsx-jsonl",
  "kingfisher-json",
  "titus-json",
  "secretlint-json",
  "grant-json",
  "pip-audit-json",
  "betterleaks-json",
  "patty-json",
  "cargo-audit-json",
  "katana-jsonl",
  "ffuf-jsonl",
  "naabu-jsonl",
  "checkdmarc-json",
  "gobuster-text",
  "floss-json",
  "kubeconform-json",
  "conftest-json",
  "yara-json",
  "guarddog-json",
  "capa-json",
])

const IdentifierSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, "must match /^[a-z][a-z0-9-]*$/")

const PluginIdSchema = IdentifierSchema
  // The run store keeps AI review sidecars in <runDir>/ai/, so a plugin may not claim that name.
  .refine((id) => id !== "ai", "`ai` is reserved for the AI review sidecars")

export const MAX_PLUGIN_ARGS = 32
export const MAX_PLUGIN_ARG_LENGTH = 500

/**
 * One extra argv entry for a plugin: bounded, non-empty, never a line break, and any
 * `{env:NAME}` / `{file:path}` reference it carries is well formed (the runner resolves it).
 */
export const PluginArgSchema = z
  .string()
  .min(1)
  .max(MAX_PLUGIN_ARG_LENGTH)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")
  .refine(
    (value) => secretRefSyntaxProblem(value) === undefined,
    "must carry well-formed secret references",
  )

/** A plain target-root file name an isolated command adapter copies into its work directory. */
const IsolatedFileNameSchema = z
  .string()
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "must be a plain relative file name")

/** An env var name for manifest-supplied values (npm config keys are lowercase). */
const EnvValueNameSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name")

const EnvValueSchema = z
  .string()
  .max(512)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")

export const CommandSpecSchema = z
  .object({
    argv: z.array(z.string().min(1)).min(1),
    cwd: z.enum(["target", "work"]).optional(),
    /** Copy only these plain target-root files into an isolated cwd (see src/core/run/isolated.ts). */
    isolatedFiles: z.array(IsolatedFileNameSchema).max(10).optional(),
    /** Environment values merged into the child env (bounded; no NUL, CR or LF). */
    envValues: z.record(EnvValueNameSchema, EnvValueSchema).optional(),
    parser: ParserIdSchema,
    exitCodes: z
      .object({
        findings: z.array(z.number().int()).optional(),
        fatal: z.array(z.number().int()).optional(),
      })
      .strict()
      .optional(),
    /** 0 means no time cap (the process still stops on abort or when it exits). */
    timeoutMs: z.number().int().nonnegative().optional(),
    maxStdoutBytes: z.number().int().positive().optional(),
  })
  .strict()

const ManifestCommon = z.object({
  schemaVersion: z.literal(1),
  id: PluginIdSchema,
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string(),
  capabilities: z.array(CapabilitySchema).min(1),
  targets: z.array(TargetKindSchema).min(1),
  requires: z
    .object({
      binaries: z.array(z.string().min(1)).optional(),
      packages: z.array(z.string().min(1)).optional(),
    })
    .strict()
    .optional(),
  install: z.object({ hint: z.string().min(1), url: z.string().optional() }).strict().optional(),
  env: z.array(z.string().regex(/^[A-Z_][A-Z0-9_]*$/)).optional(),
  exclusive: z.boolean().optional(),
  /** Never read a cached result for this adapter (raw stdout can carry source or secrets). */
  cacheExcluded: z.boolean().optional(),
  links: z
    .object({
      homepage: z.string().regex(/^https:\/\//, "homepage must be an https URL"),
      repository: z.string().regex(/^https:\/\//, "repository must be an https URL").optional(),
      license: z.string().min(1).optional(),
    })
    .strict()
    .optional(),
  valueAdd: z.string().min(1).optional(),
})

/** `command` needs `command`, `code` needs `entry`: a discriminated union, not a refinement. */
export const PluginManifestSchema = z.discriminatedUnion("kind", [
  ManifestCommon.extend({ kind: z.literal("command"), command: CommandSpecSchema }).strict(),
  ManifestCommon.extend({ kind: z.literal("code"), entry: z.string().min(1) }).strict(),
])

/** An endpoint root: http(s), and never a place to smuggle a credential or query token. */
export const AiBaseUrlSchema = z
  .string()
  .regex(/^https?:\/\//, "must be an http(s) URL")
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.username === "" && url.password === "" && url.search === "" && url.hash === ""
    } catch {
      return false
    }
  }, "must not carry credentials, query parameters or a fragment")

const PolicySchema = z
  .object({
    /** Replaces `plugins.enable` for this run. */
    enable: z.array(PluginIdSchema).optional(),
    /** Appended to `plugins.args` per plugin (the 32-entry cap still applies). */
    args: z.record(PluginIdSchema, z.array(PluginArgSchema).max(MAX_PLUGIN_ARGS)).optional(),
    safety: z
      .object({
        allowActive: z.boolean().optional(),
        allowCredentialed: z.boolean().optional(),
        allowRemote: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

const AiConfigSchema = z
  .object({
    /** OpenAI-compatible endpoint root, e.g. `http://127.0.0.1:11434/v1`. No implicit default. */
    baseUrl: AiBaseUrlSchema.optional(),
    model: z.string().min(1).optional(),
    /** The NAME of the environment variable holding the key, never the key itself. */
    apiKeyEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/, "must be an environment variable NAME").optional(),
    maxFindings: z.number().int().min(1).max(200).optional(),
  })
  .strict()

export type AiConfig = z.infer<typeof AiConfigSchema>

const SuppressionSchema = z
  .object({
    /** Exact finding fingerprint (the `id` in the report). */
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    /** Rule id as the tool or plugin reports it, e.g. `A01`. */
    rule: z.string().min(1).max(200).optional(),
    /** Optional file-path glob (`*` within a segment, `**` across segments) narrowing a rule. */
    path: z.string().min(1).max(500).optional(),
    /** Optional target id this entry is scoped to; absent means every target. */
    target: z.string().min(1).max(100).optional(),
    /** Why it is accepted; kept in the config, not copied into the report. */
    reason: z.string().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.fingerprint === undefined && entry.rule === undefined) {
      ctx.addIssue({ code: "custom", message: "a suppression needs a fingerprint or a rule" })
    }
    if (entry.rule === undefined && entry.path !== undefined) {
      ctx.addIssue({ code: "custom", message: "path narrows a rule; give a rule too" })
    }
  })

const TriageConfigSchema = z
  .object({ suppress: z.array(SuppressionSchema).max(500).default([]) })
  .strict()
  .default({ suppress: [] })

export const OpenscanConfigSchema = z
  .object({
    /** Optional AI review settings; absent means the `ai` command has nothing configured. */
    ai: AiConfigSchema.optional(),
    pluginDirs: z.array(z.string().min(1)).default(["./plugins"]),
    plugins: z
      .object({
        enable: z.array(PluginIdSchema).default([]),
        disable: z.array(PluginIdSchema).default([]),
        override: z.record(PluginIdSchema, z.string()).default({}),
        args: z
          .record(PluginIdSchema, z.array(PluginArgSchema).max(MAX_PLUGIN_ARGS))
          .default({}),
      })
      .strict()
      .default({ enable: [], disable: [], override: {}, args: {} }),
    scan: z
      .object({
        concurrency: z.number().int().min(1).max(16).optional(),
        timeoutMs: z.number().int().positive().optional(),
        codeTimeoutMs: z.number().int().min(1000).max(3_600_000).optional(),
        maxStdoutBytes: z.number().int().positive().optional(),
        maxStderrBytes: z.number().int().positive().optional(),
        keepRuns: z.number().int().min(0).optional(),
        budgetMs: z.number().int().min(0).optional(),
        cache: z.boolean().optional(),
      })
      .strict()
      .default({}),
    safety: z
      .object({
        allowActive: z.boolean().default(false),
        /** Resolving `{env:NAME}` / `{file:path}` credentials needs its own consent. */
        allowCredentialed: z.boolean().default(false),
        allowRemote: z.boolean().default(false),
        /** Sending target-derived data to a non-loopback AI endpoint needs this. */
        allowEgress: z.boolean().default(false),
      })
      .strict()
      .default({ allowActive: false, allowCredentialed: false, allowRemote: false, allowEgress: false }),
    policies: z.record(PluginIdSchema, PolicySchema).default({}),
    dast: z
      .object({
        zap: z
          .object({
            /** ZAP context file (holds the session/auth), resolved against the config root. */
            contextFile: z.string().min(1),
            /** ZAP user the context defines; defaults to `openscan`. */
            user: z.string().min(1).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    triage: TriageConfigSchema,
  })
  .strict()

export const TargetDescriptorSchema = z
  .object({
    id: IdentifierSchema,
    kind: TargetKindSchema,
    path: z.string().min(1).optional(),
    url: z.string().url().optional(),
    host: HostSchema.optional(),
    start: z.string().optional(),
    description: z.string().optional(),
    owasp: z.array(z.string()).optional(),
  })
  .strict()
  .superRefine((target, ctx) => {
    if (target.kind === "path" && target.path === undefined) {
      ctx.addIssue({ code: "custom", path: ["path"], message: "a path target requires `path`" })
    }
    if (target.kind === "url" && target.url === undefined) {
      ctx.addIssue({ code: "custom", path: ["url"], message: "a url target requires `url`" })
    }
    if (target.kind === "host" && target.host === undefined) {
      ctx.addIssue({ code: "custom", path: ["host"], message: "a host target requires `host`" })
    }
  })

export type OpenscanConfig = z.infer<typeof OpenscanConfigSchema>
export type TargetDescriptor = z.infer<typeof TargetDescriptorSchema>

/** Compile-time tie: the schema must produce exactly the hand-written contract type. */
export type ManifestFromSchema = z.infer<typeof PluginManifestSchema>
const _manifestTypesAgree: [ManifestFromSchema, PluginManifest] = [
  null as unknown as ManifestFromSchema,
  null as unknown as PluginManifest,
]
void _manifestTypesAgree
