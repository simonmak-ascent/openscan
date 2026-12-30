import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  MAX_REFS_PER_ARG,
  SecretRefError,
  collectSecretRefs,
  resolveSecretRefs,
  secretRefProblem,
  secretRefSyntaxProblem,
} from "./secret-ref.ts"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-secret-ref-"))
  scratch.push(root)
  return root
}

const env = { TOKEN: "s3cr3t", EMPTY: "", LOOKS_LIKE: "{env:TOKEN}" }

describe("secret reference grammar", () => {
  it("collects every well-formed reference in order", () => {
    expect(collectSecretRefs("a={env:TOKEN} b={file:a/b.txt}")).toEqual([
      { kind: "env", name: "TOKEN", raw: "{env:TOKEN}" },
      { kind: "file", name: "a/b.txt", raw: "{file:a/b.txt}" },
    ])
    expect(collectSecretRefs("plain")).toEqual([])
  })

  it("accepts a complete token, an embedded one and exactly four", () => {
    for (const value of [
      "{env:TOKEN}",
      "Cookie: session={env:TOKEN}",
      "{file:auth/session.txt}",
      "{env:A}{env:B}{file:c}{file:d}",
    ]) {
      expect(secretRefSyntaxProblem(value)).toBeUndefined()
    }
    expect(collectSecretRefs("{env:A}{env:B}{file:c}{file:d}")).toHaveLength(MAX_REFS_PER_ARG)
  })

  it("rejects a malformed token, a bad env name, an empty path and five references", () => {
    expect(secretRefSyntaxProblem("{env:}")).toContain("uppercase")
    expect(secretRefSyntaxProblem("{env:lowercase}")).toContain("uppercase")
    expect(secretRefSyntaxProblem("{file:}")).toContain("path")
    expect(secretRefSyntaxProblem("{env:TOKEN")).toContain("malformed")
    expect(secretRefSyntaxProblem("{file:a}{file:b}{file:c}{file:d}{file:e}")).toContain("at most")
  })
})

describe("secret reference resolution", () => {
  it("resolves env references and fails on a missing or empty one", () => {
    expect(resolveSecretRefs("Bearer {env:TOKEN}", { env, root: "/" })).toBe("Bearer s3cr3t")
    expect(() => resolveSecretRefs("{env:MISSING}", { env, root: "/" })).toThrow(SecretRefError)
    expect(() => resolveSecretRefs("{env:MISSING}", { env, root: "/" })).toThrow(/\{env:MISSING\}/)
    expect(() => resolveSecretRefs("{env:EMPTY}", { env, root: "/" })).toThrow(/\{env:EMPTY\}/)
  })

  it("resolves file references against the root, trims one line ending and rejects the rest", () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "session.txt"), "abc\n")
    expect(resolveSecretRefs("{file:session.txt}", { env, root })).toBe("abc")
    fs.writeFileSync(path.join(root, "two.txt"), "abc\n\n")
    expect(resolveSecretRefs("{file:two.txt}", { env, root })).toBe("abc\n")
    expect(resolveSecretRefs(`{file:${path.join(root, "session.txt")}}`, { env, root })).toBe("abc")
    expect(() => resolveSecretRefs("{file:missing.txt}", { env, root })).toThrow(/missing\.txt/)
    expect(() => resolveSecretRefs("{file:.}", { env, root })).toThrow(/not a regular file/)
    fs.writeFileSync(path.join(root, "nul.txt"), "a\0b")
    expect(() => resolveSecretRefs("{file:nul.txt}", { env, root })).toThrow(/NUL/)
    fs.writeFileSync(path.join(root, "empty.txt"), "\n")
    expect(() => resolveSecretRefs("{file:empty.txt}", { env, root })).toThrow(/empty/)
    fs.writeFileSync(path.join(root, "locked.txt"), "locked")
    fs.chmodSync(path.join(root, "locked.txt"), 0o000)
    expect(() => resolveSecretRefs("{file:locked.txt}", { env, root })).toThrow(/\{file:locked\.txt\} is unreadable/)
    fs.writeFileSync(path.join(root, "big.txt"), "x".repeat(17))
    expect(() => resolveSecretRefs("{file:big.txt}", { env, root, maxFileBytes: 16 })).toThrow(/larger/)
  })

  it("resolves in a single pass and never re-expands a value that looks like a token", () => {
    expect(resolveSecretRefs("{env:TOKEN}", { env: { TOKEN: "{env:OTHER}" }, root: "/" })).toBe(
      "{env:OTHER}",
    )
    expect(resolveSecretRefs("{env:TOKEN}-{env:TOKEN}", { env, root: "/" })).toBe("s3cr3t-s3cr3t")
  })

  it("caps the resolved length", () => {
    expect(() =>
      resolveSecretRefs("{env:TOKEN}", { env, root: "/", maxResolvedLength: 5 }),
    ).toThrow(/\{env:TOKEN\} resolves to more than 5/)
  })

  it("never puts the value in an error message", () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "big.txt"), "TOPSECRET-".repeat(4))
    for (const run of [
      () => resolveSecretRefs("{file:big.txt}", { env, root, maxFileBytes: 8 }),
      () => resolveSecretRefs("{env:TOKEN}", { env, root, maxResolvedLength: 2 }),
      () => resolveSecretRefs("{file:missing.txt}", { env, root }),
    ]) {
      try {
        run()
        expect.unreachable("expected a SecretRefError")
      } catch (error) {
        expect(error).toBeInstanceOf(SecretRefError)
        expect((error as Error).message).not.toContain("TOPSECRET")
        expect((error as Error).message).not.toContain("s3cr3t")
      }
    }
  })
})

describe("secret reference containment", () => {
  it("keeps file references inside the config root and refuses absolute and symlink escapes", () => {
    const root = tempRoot()
    const outside = tempRoot()
    fs.writeFileSync(path.join(root, "inside.txt"), "inside-value\n")
    fs.writeFileSync(path.join(outside, "secret.txt"), "OUTSIDE-SENTINEL\n")
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "escape.txt"))
    fs.symlinkSync(path.join(root, "inside.txt"), path.join(root, "inside-link.txt"))

    expect(resolveSecretRefs("{file:inside.txt}", { env, root })).toBe("inside-value")
    expect(resolveSecretRefs("{file:inside-link.txt}", { env, root })).toBe("inside-value")
    for (const ref of [
      `{file:../${path.basename(outside)}/secret.txt}`,
      `{file:${path.join(outside, "secret.txt")}}`,
      "{file:escape.txt}",
    ]) {
      let caught: Error | undefined
      try {
        resolveSecretRefs(ref, { env, root })
      } catch (error) {
        caught = error as Error
      }
      expect(caught, ref).toBeInstanceOf(SecretRefError)
      expect(caught?.message, ref).toMatch(/outside the config root/)
      expect(caught?.message, ref).not.toContain("OUTSIDE-SENTINEL")
    }
  })
})

describe("secret reference availability", () => {
  it("reports the same failures resolution would raise", () => {
    const root = tempRoot()
    fs.writeFileSync(path.join(root, "ok.txt"), "value")
    fs.writeFileSync(path.join(root, "empty.txt"), "\n")
    expect(secretRefProblem("{env:TOKEN}", { env, root })).toBeUndefined()
    expect(secretRefProblem("{file:ok.txt}", { env, root })).toBeUndefined()
    expect(secretRefProblem("{env:MISSING}", { env, root })).toContain("{env:MISSING}")
    expect(secretRefProblem("{file:empty.txt}", { env, root })).toContain("empty")
    expect(secretRefProblem("{env:TOKEN}", { env, root, maxResolvedLength: 2 })).toContain(
      "more than 2",
    )
  })
})
