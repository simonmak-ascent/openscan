/**
 * Zod schemas for every boundary: plugin manifests, OpenScan config and target descriptors.
 *
 * `safeParse` is the only way in (a `parse` + try/catch loses the issue list). Objects are
 * `.strict()` so a typo in a key is an error, not a silently ignored setting.
 */
import { z } from "zod"

import type { PluginManifest } from "./plugin.ts"

export const SeveritySchema = z.enum(["critical", "high", "medium", "low", "info"])
export const CapabilitySchema = z.enum([
  "sast",
  "secrets",
  "dependencies",
  "container",
  "iac",
  "dast",
  "lab",
])
export const TargetKindSchema = z.enum(["path", "url"])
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
])

const PluginIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, "must match /^[a-z][a-z0-9-]*$/")

export const MAX_PLUGIN_ARGS = 32
export const MAX_PLUGIN_ARG_LENGTH = 500

/** One extra argv entry for a plugin: bounded, non-empty, and never a line break. */
export const PluginArgSchema = z
  .string()
  .min(1)
  .max(MAX_PLUGIN_ARG_LENGTH)
  .refine((value) => !/[\0\r\n]/.test(value), "must not contain NUL, CR or LF")

export const CommandSpecSchema = z
  .object({
    argv: z.array(z.string().min(1)).min(1),
    cwd: z.enum(["target", "work"]).optional(),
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

export const OpenscanConfigSchema = z
  .object({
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
      })
      .strict()
      .default({}),
    safety: z
      .object({
        allowActive: z.boolean().default(false),
        allowRemote: z.boolean().default(false),
      })
      .strict()
      .default({ allowActive: false, allowRemote: false }),
  })
  .strict()

export const TargetDescriptorSchema = z
  .object({
    id: PluginIdSchema,
    kind: TargetKindSchema,
    path: z.string().min(1).optional(),
    url: z.string().url().optional(),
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
