import { describe, expect, it } from "vitest"

import type { PluginManifest } from "./plugin.ts"
import {
  MAX_PLUGIN_ARGS,
  MAX_PLUGIN_ARG_LENGTH,
  OpenscanConfigSchema,
  PluginManifestSchema,
  TargetDescriptorSchema,
} from "./schema.ts"

const commandManifest = {
  schemaVersion: 1,
  id: "demo-tool",
  name: "Demo tool",
  version: "1.2.3",
  description: "A command adapter fixture.",
  kind: "command",
  capabilities: ["sast"],
  targets: ["path"],
  command: { argv: ["demo-tool", "--json", "{target}"], parser: "sarif" },
}

const codeManifest = {
  ...commandManifest,
  id: "demo-code",
  kind: "code",
  entry: "./index.ts",
  command: undefined,
}

describe("PluginManifestSchema", () => {
  it("accepts the documented command and code shapes", () => {
    const command = PluginManifestSchema.safeParse(commandManifest)
    expect(command.success).toBe(true)
    const code = PluginManifestSchema.safeParse({
      schemaVersion: 1,
      id: "demo-code",
      name: "Demo code",
      version: "0.0.1",
      description: "A code plugin fixture.",
      kind: "code",
      capabilities: ["lab"],
      targets: ["path"],
      entry: "./index.ts",
    })
    expect(code.success).toBe(true)
    if (code.success) {
      // The schema's output is the hand-written contract type, not a parallel shape.
      const manifest: PluginManifest = code.data
      expect(manifest.kind).toBe("code")
    }
  })

  it("accepts the binary and mobile capability values and rejects an unknown one", () => {
    for (const capability of ["binary", "mobile"]) {
      expect(
        PluginManifestSchema.safeParse({ ...commandManifest, capabilities: [capability] }).success,
        capability,
      ).toBe(true)
    }
    expect(
      PluginManifestSchema.safeParse({ ...commandManifest, capabilities: ["malware"] }).success,
    ).toBe(false)
  })

  it("rejects a command manifest without command and a code manifest without entry", () => {
    const { command: _command, ...noCommand } = commandManifest
    void _command
    expect(PluginManifestSchema.safeParse(noCommand).success).toBe(false)
    const { entry: _entry, ...noEntry } = codeManifest
    void _entry
    const withoutEntry = PluginManifestSchema.safeParse(noEntry)
    expect(withoutEntry.success).toBe(false)
  })

  it("rejects a bad id, a reserved id, an unknown schemaVersion and an unknown key", () => {
    expect(PluginManifestSchema.safeParse({ ...commandManifest, id: "Bad_Id" }).success).toBe(false)
    expect(PluginManifestSchema.safeParse({ ...commandManifest, id: "ai" }).success).toBe(false)
    expect(
      PluginManifestSchema.safeParse({ ...commandManifest, schemaVersion: 2 }).success,
    ).toBe(false)
    expect(
      PluginManifestSchema.safeParse({ ...commandManifest, surprise: true }).success,
    ).toBe(false)
  })

  it("accepts optional links/valueAdd and rejects a non-https homepage", () => {
    const withLinks = PluginManifestSchema.safeParse({
      ...commandManifest,
      links: { homepage: "https://example.test", repository: "https://example.test/repo", license: "MIT" },
      valueAdd: "normalises output",
    })
    expect(withLinks.success).toBe(true)
    expect(
      PluginManifestSchema.safeParse({ ...commandManifest, links: { homepage: "http://insecure.test" } })
        .success,
    ).toBe(false)
    expect(PluginManifestSchema.safeParse({ ...commandManifest, valueAdd: "" }).success).toBe(false)
  })

  it("accepts every documented parser id and rejects an unknown one", () => {
    for (const parser of [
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
      "tlsx-jsonl",
      "ssh-audit-json",
      "kubescape-json",
      "nikto-json",
      "nikto-xml",
      "wapiti-json",
      "kics-json",
      "dockle-json",
      "dalfox-json",
      "wafw00f-json",
      "httpx-jsonl",
      "pip-audit-json",
      "grant-json",
      "secretlint-json",
      "titus-json",
      "kingfisher-json",
    ]) {
      const result = PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: ["tool", "{target}"], parser },
      })
      expect(result.success, parser).toBe(true)
    }
    expect(
      PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: ["tool"], parser: "definitely-not-a-parser" },
      }).success,
    ).toBe(false)
  })

  it("accepts a zero command timeout (no cap) and rejects a negative one", () => {
    expect(
      PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: ["tool", "{target}"], parser: "sarif", timeoutMs: 0 },
      }).success,
    ).toBe(true)
    expect(
      PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: ["tool", "{target}"], parser: "sarif", timeoutMs: -1 },
      }).success,
    ).toBe(false)
  })

  it("rejects bad command fields", () => {
    expect(
      PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: [], parser: "sarif" },
      }).success,
    ).toBe(false)
    expect(
      PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { argv: ["x"], parser: "not-a-parser" },
      }).success,
    ).toBe(false)
  })
})

describe("OpenscanConfigSchema", () => {
  it("fills every default", () => {
    const parsed = OpenscanConfigSchema.safeParse({})
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.pluginDirs).toEqual(["./plugins"])
    expect(parsed.data.plugins).toEqual({ enable: [], disable: [], override: {}, args: {} })
    expect(parsed.data.scan).toEqual({})
    expect(parsed.data.safety).toEqual({ allowActive: false, allowCredentialed: false, allowRemote: false, allowEgress: false })
    expect(parsed.data.ai).toBeUndefined()
  })

  it("accepts a full ai block", () => {
    const parsed = OpenscanConfigSchema.safeParse({
      ai: {
        baseUrl: "http://127.0.0.1:11434/v1",
        model: "llama3.1",
        apiKeyEnv: "OPENSCAN_AI_KEY",
        maxFindings: 40,
      },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.ai?.model).toBe("llama3.1")
  })

  it("rejects credentials or a query in the ai base URL", () => {
    expect(
      OpenscanConfigSchema.safeParse({ ai: { baseUrl: "https://user:token@example.com/v1" } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ ai: { baseUrl: "https://example.com/v1?api-key=x" } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ ai: { baseUrl: "https://example.com/v1#chat" } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ ai: { baseUrl: "http://127.0.0.1:11434/v1" } }).success,
    ).toBe(true)
  })

  it("rejects an unknown key inside ai", () => {
    expect(OpenscanConfigSchema.safeParse({ ai: { model: "m", surprise: true } }).success).toBe(false)
  })

  it("bounds maxFindings to integers 1..200", () => {
    for (const maxFindings of [0, 201, 1.5]) {
      expect(OpenscanConfigSchema.safeParse({ ai: { maxFindings } }).success).toBe(false)
    }
    expect(OpenscanConfigSchema.safeParse({ ai: { maxFindings: 200 } }).success).toBe(true)
  })

  it("rejects an unknown key", () => {
    expect(OpenscanConfigSchema.safeParse({ scans: {} }).success).toBe(false)
  })

  it("validates plugins.args: bounded, non-empty, no NUL/CR/LF, plugin-id keys", () => {
    const base = { plugins: { args: { nuclei: ["-tags", "cve"] } } }
    expect(OpenscanConfigSchema.safeParse(base).success).toBe(true)
    expect(OpenscanConfigSchema.safeParse({}).data?.plugins.args).toEqual({})
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: [""] } } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: ["x".repeat(501)] } } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: Array.from({ length: 33 }, () => "a") } } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: ["a\u0000b"] } } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: ["a\nb"] } } }).success,
    ).toBe(false)
    expect(
      OpenscanConfigSchema.safeParse({ plugins: { args: { "Not An Id": ["a"] } } }).success,
    ).toBe(false)
    expect(MAX_PLUGIN_ARGS).toBe(32)
    expect(MAX_PLUGIN_ARG_LENGTH).toBe(500)
  })

  it("validates secret-reference tokens inside plugins.args", () => {
    const accepts = (args: string[]): boolean =>
      OpenscanConfigSchema.safeParse({ plugins: { args: { nuclei: args } } }).success
    expect(accepts(["{env:LAB_SESSION}"])).toBe(true)
    expect(accepts(["Cookie: session={env:LAB_SESSION}"])).toBe(true)
    expect(accepts(["{file:auth/session.txt}"])).toBe(true)
    expect(accepts(["{env:A}{env:B}{file:c}{file:d}"])).toBe(true)
    expect(accepts(["{env:}"])).toBe(false)
    expect(accepts(["{env:lowercase}"])).toBe(false)
    expect(accepts(["{file:}"])).toBe(false)
    expect(accepts(["{env:A"])).toBe(false)
    expect(accepts(["{env:A}{env:B}{file:c}{file:d}{file:e}"])).toBe(false)
  })

  it("validates scan.codeTimeoutMs bounds", () => {
    expect(OpenscanConfigSchema.safeParse({ scan: { codeTimeoutMs: 960_000 } }).success).toBe(true)
    expect(OpenscanConfigSchema.safeParse({ scan: { codeTimeoutMs: 999 } }).success).toBe(false)
    expect(OpenscanConfigSchema.safeParse({ scan: { codeTimeoutMs: 3_600_001 } }).success).toBe(false)
    expect(OpenscanConfigSchema.safeParse({ scan: { codeTimeoutMs: "slow" } }).success).toBe(false)
  })

  it("rejects an out-of-range concurrency", () => {
    expect(OpenscanConfigSchema.safeParse({ scan: { concurrency: 17 } }).success).toBe(false)
  })
})

describe("TargetDescriptorSchema", () => {
  it("keeps the base identifier rule for target ids (only plugin ids reserve `ai`)", () => {
    expect(TargetDescriptorSchema.safeParse({ id: "ai", kind: "path", path: "." }).success).toBe(true)
  })

  it("accepts a path target and a url target", () => {
    expect(TargetDescriptorSchema.safeParse({ id: "lab", kind: "path", path: "." }).success).toBe(
      true,
    )
    expect(
      TargetDescriptorSchema.safeParse({ id: "site", kind: "url", url: "http://127.0.0.1:3000" })
        .success,
    ).toBe(true)
  })

  it("accepts a host target and rejects an option-like or malformed host", () => {
    expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host: "example.test" }).success).toBe(true)
    expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host: "10.0.0.5:22" }).success).toBe(true)
    expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host: "-x" }).success).toBe(false)
    expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host: "a b" }).success).toBe(false)
    expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host" }).success).toBe(false)
  })

  it("accepts a CIDR host block and rejects a malformed prefix", () => {
    for (const host of ["10.0.0.0/24", "192.168.1.0/16", "2001:db8::/32", "127.0.0.0/8"]) {
      expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host }).success, host).toBe(true)
    }
    for (const host of ["10.0.0.0/33", "10.0.0.0/abc", "10.0.0.0/", "example.test/24", "2001:db8::/129"]) {
      expect(TargetDescriptorSchema.safeParse({ id: "h", kind: "host", host }).success, host).toBe(false)
    }
  })

  it("rejects a kind without its locator and a malformed url", () => {
    expect(TargetDescriptorSchema.safeParse({ id: "lab", kind: "path" }).success).toBe(false)
    expect(TargetDescriptorSchema.safeParse({ id: "lab", kind: "url" }).success).toBe(false)
    expect(
      TargetDescriptorSchema.safeParse({ id: "site", kind: "url", url: "not a url" }).success,
    ).toBe(false)
  })
})

describe("CommandSpec isolation fields", () => {
  it("accepts plain isolatedFiles and lowercase envValues and rejects escapes or oversized sets", () => {
    const base = commandManifest.command
    const ok = PluginManifestSchema.safeParse({
      ...commandManifest,
      command: {
        ...base,
        isolatedFiles: ["package.json", "pnpm-lock.yaml"],
        envValues: { npm_config_registry: "https://registry.npmjs.org/" },
      },
    })
    expect(ok.success).toBe(true)
    for (const bad of [
      { isolatedFiles: ["../x"] },
      { isolatedFiles: ["/etc/passwd"] },
      { isolatedFiles: [".npmrc"] },
      { isolatedFiles: Array.from({ length: 11 }, (_, index) => `f${index}.json`) },
      { envValues: { "bad-name": "x" } },
      { envValues: { OK: "a\nb" } },
    ]) {
      const parsed = PluginManifestSchema.safeParse({
        ...commandManifest,
        command: { ...base, ...bad },
      })
      expect(parsed.success, JSON.stringify(bad).slice(0, 60)).toBe(false)
    }
  })
})
