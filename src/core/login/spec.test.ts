import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  LoginSpecError,
  MAX_LOGIN_FILE_BYTES,
  collectLoginRefs,
  declaredVariableNames,
  firstMalformedPlaceholder,
  loadLoginSpec,
  loginRefProblem,
  parseLoginSpec,
  placeholderInAuthority,
  placeholderNames,
  renderLoginTemplate,
  validateRenderedRequest,
  type LoginRenderOptions,
  type LoginSpec,
} from "./spec.ts"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-login-"))
  dirs.push(dir)
  return dir
}

function step(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    request: { method: "GET", url: "http://127.0.0.1:3000/login" },
    expect: { status: [200] },
    ...over,
  }
}

function spec(steps: Record<string, unknown>[] = [step()], extra = {}): Record<string, unknown> {
  return { schemaVersion: 1, steps, ...extra }
}

function renderOptions(over: Partial<LoginRenderOptions> = {}): LoginRenderOptions {
  return {
    env: { PASSWORD: "s3cret-value", PASTE: "a-{{other}}-b", TOKEN: "{env:SENTINEL}" },
    root: "/tmp",
    variables: new Map([["csrf", "tok-1"]]),
    label: "login",
    ...over,
  }
}

describe("LoginSpecSchema", () => {
  it("accepts a CSRF login sequence and lists its variables and references", () => {
    const parsed = parseLoginSpec(
      spec([
        step({
          extract: [{ name: "csrf", from: "body", regex: 'name="csrf" value="([^"]+)"' }],
        }),
        step({
          request: {
            method: "POST",
            url: "http://127.0.0.1:3000/login?k={env:QUERY}",
            headers: { Authorization: "Bearer {file:tok}" },
            body: "csrf={{csrf}}&password={env:PASSWORD}",
          },
          expect: { status: [200, 302], bodyIncludes: "welcome", bodyRegex: "sess[0-9]+" },
          extract: [{ name: "sess", from: "header", header: "X-Session", regex: "(\\w+)" }],
        }),
      ]),
    )
    expect(declaredVariableNames(parsed)).toEqual(["csrf", "sess"])
    expect(collectLoginRefs(parsed).map((ref) => ref.raw)).toEqual([
      "{env:QUERY}",
      "{file:tok}",
      "{env:PASSWORD}",
    ])
  })

  it("rejects malformed shapes and unknown keys", () => {
    expect(() => parseLoginSpec({ steps: [step()] })).toThrow(/schemaVersion/)
    expect(() => parseLoginSpec({ schemaVersion: 1, steps: [] })).toThrow(LoginSpecError)
    expect(() => parseLoginSpec({ ...spec(), extra: true })).toThrow(LoginSpecError)
    expect(() => parseLoginSpec(spec([step({ expect: {} })]))).toThrow(/at least one/)
    expect(() => parseLoginSpec(spec([step({ expect: { status: [99] } })]))).toThrow(LoginSpecError)
    expect(() => parseLoginSpec(spec([step({ expect: { bodyRegex: "([" } })]))).toThrow(/compile/)
    expect(() => parseLoginSpec(spec([step({ revalidateOn: [] })]))).toThrow(LoginSpecError)
    expect(() => parseLoginSpec(spec([step({ extract: [{ name: "a", from: "body", regex: "x" }] })]))).toThrow(
      /capture group/,
    )
    expect(() =>
      parseLoginSpec(
        spec([step({ extract: [{ name: "a", from: "body", regex: "(x)", group: 2 }] })]),
      ),
    ).toThrow(/capture group/)
    expect(() =>
      parseLoginSpec(spec([step({ extract: [{ name: "a", from: "header", regex: "(x)" }] })])),
    ).toThrow(/required when from is header/)
    expect(() =>
      parseLoginSpec(
        spec([step({ extract: [{ name: "a", from: "body", header: "X", regex: "(x)" }] })]),
      ),
    ).toThrow(/only allowed/)
  })

  it("rejects duplicate variable names and placeholders outside earlier steps or in an authority", () => {
    const extract = (name: string): Record<string, unknown>[] => [
      { name, from: "body", regex: "(x)" },
    ]
    expect(() =>
      parseLoginSpec(spec([step({ extract: extract("a") }), step({ extract: extract("a") })])),
    ).toThrow(/declared twice/)
    expect(() =>
      parseLoginSpec(
        spec([
          step({
            request: { method: "GET", url: "http://127.0.0.1:3000/login?c={{csrf}}" },
            extract: extract("csrf"),
          }),
        ]),
      ),
    ).toThrow(/no earlier-step variable/)
    expect(() =>
      parseLoginSpec(
        spec([
          step({ request: { method: "GET", url: "http://{{csrf}}/login" }, extract: extract("csrf") }),
        ]),
      ),
    ).toThrow(/authority/)
    expect(() =>
      parseLoginSpec(spec([step({ request: { method: "GET", url: "http://h.test/{{bad-name}}" } })])),
    ).toThrow(/malformed placeholder/)
    expect(() =>
      parseLoginSpec(
        spec([
          step({ extract: extract("a") }),
          step({ request: { method: "GET", url: "http://h.test/{{a}}{{b}}" } }),
        ]),
      ),
    ).toThrow(/no earlier-step variable/)
  })
})

describe("loadLoginSpec", () => {
  it("loads a valid file and refuses missing, non-file, invalid and oversized ones", () => {
    const dir = tmpDir()
    const good = path.join(dir, "login.json")
    fs.writeFileSync(good, JSON.stringify(spec()))
    expect(loadLoginSpec(good).steps).toHaveLength(1)

    expect(() => loadLoginSpec(path.join(dir, "absent.json"))).toThrow(/not found/)
    expect(() => loadLoginSpec(dir)).toThrow(/not a regular file/)
    const bad = path.join(dir, "bad.json")
    fs.writeFileSync(bad, "{ not json")
    expect(() => loadLoginSpec(bad)).toThrow(/not valid JSON/)
    const big = path.join(dir, "big.json")
    fs.writeFileSync(big, " ".repeat(MAX_LOGIN_FILE_BYTES + 1))
    expect(() => loadLoginSpec(big)).toThrow(/larger than/)
  })
})

describe("loginRefProblem", () => {
  it("names the step field and reference of the first unresolvable reference", () => {
    const parsed = parseLoginSpec(
      spec([step({ request: { method: "GET", url: "http://h.test/?k={env:MISSING_KEY}" } })]),
    )
    const problem = loginRefProblem(parsed, { env: {}, root: "/tmp" })
    expect(problem).toBe("step 1 URL: secret reference {env:MISSING_KEY} is not set")
    expect(loginRefProblem(parsed, { env: { MISSING_KEY: "v" }, root: "/tmp" })).toBeUndefined()
  })
})

describe("renderLoginTemplate", () => {
  it("inserts a variable verbatim and never rescans the output", () => {
    const vars = new Map([
      ["csrf", "{env:SENTINEL}"],
      ["inner", "{{other}}"],
    ])
    const options = renderOptions({ variables: vars })
    expect(renderLoginTemplate("t={{csrf}}", options)).toBe("t={env:SENTINEL}")
    expect(renderLoginTemplate("t={{inner}}", options)).toBe("t={{other}}")
    expect(renderLoginTemplate("p={env:PASTE}", options)).toBe("p=a-{{other}}-b")
    expect(renderLoginTemplate("s={{csrf}}&p={env:PASSWORD}", options)).toBe(
      "s={env:SENTINEL}&p=s3cret-value",
    )
  })

  it("refuses an unknown or malformed placeholder and never quotes a secret value", () => {
    const options = renderOptions()
    expect(() => renderLoginTemplate("{{nope}}", options)).toThrow(/unknown placeholder \{\{nope\}\}/)
    expect(() => renderLoginTemplate("{{bad-name}}", options)).toThrow(/malformed placeholder/)
    let caught: Error | undefined
    try {
      renderLoginTemplate("x={env:PASSWORD}&y={env:MISSING_ENV}", options)
    } catch (error) {
      caught = error as Error
    }
    expect(caught?.message).toContain("{env:MISSING_ENV}")
    expect(caught?.message).not.toContain("s3cret-value")
  })

  it("recognises placeholders and their malformed forms", () => {
    expect(placeholderNames("a {{x}} b {{y}} c {{x}}")).toEqual(["x", "y", "x"])
    expect(firstMalformedPlaceholder("{{7*7}}")).toBe("{{7*7}}")
    expect(firstMalformedPlaceholder("{{ok}} and {{b@d}}")).toBe("{{b@d}}")
    expect(firstMalformedPlaceholder("plain {brace}")).toBeUndefined()
  })
})

describe("validateRenderedRequest", () => {
  it("accepts a normal rendered request and refuses control characters, bad URLs and oversize fields", () => {
    const label = "login step 1"
    validateRenderedRequest(
      { method: "GET", url: "http://h.test/app?a=1", headers: { "X-A": "b" } },
      label,
    )
    const base = { method: "GET", url: "http://h.test/", headers: {} }
    expect(() => validateRenderedRequest({ ...base, url: "http://h.test/a\r\nb" }, label)).toThrow(
      /control character/,
    )
    expect(() => validateRenderedRequest({ ...base, url: "ftp://h.test/" }, label)).toThrow(/http\(s\)/)
    expect(() => validateRenderedRequest({ ...base, url: "http://u:p@h.test/" }, label)).toThrow(
      /credentials/,
    )
    expect(() => validateRenderedRequest({ ...base, url: "http://h.test/#frag" }, label)).toThrow(
      /fragment/,
    )
    expect(() => validateRenderedRequest({ ...base, url: `http://h.test/${"a".repeat(4100)}` }, label)).toThrow(
      /longer than/,
    )
    expect(() =>
      validateRenderedRequest({ ...base, headers: { "X-Big": "x".repeat(8193) } }, label),
    ).toThrow(/exceeds/)
    expect(() =>
      validateRenderedRequest({ method: "POST", url: "http://h.test/", headers: {}, body: "a\0b" }, label),
    ).toThrow(/NUL/)
    expect(() =>
      validateRenderedRequest({ ...base, headers: { Host: "other.test" } }, label),
    ).toThrow(/reserved/)
  })

  it("leaves a non-placeholder brace token literal and flags a placeholder in the authority", () => {
    const options = renderOptions({ variables: new Map([["csrf", "tok-1"]]) })
    expect(renderLoginTemplate("http://h.test/?q={{csrf}}&x={left}", options)).toBe(
      "http://h.test/?q=tok-1&x={left}",
    )
    expect(() => renderLoginTemplate("http://h.test/?q={{unknown}}", options)).toThrow(
      /unknown placeholder/,
    )
    expect(placeholderInAuthority("http://{{csrf}}/login")).toBe(true)
    expect(placeholderInAuthority("http:/{{csrf}}/login")).toBe(true)
    expect(placeholderInAuthority("http:{{csrf}}")).toBe(true)
    expect(placeholderInAuthority(" http://{{csrf}}/login")).toBe(true)
    expect(placeholderInAuthority("ht\ttp://{{csrf}}/login")).toBe(true)
    expect(placeholderInAuthority("http:\\\\{{csrf}}\\x")).toBe(true)
    expect(placeholderInAuthority("http://h.test/{{csrf}}/login")).toBe(false)
    expect(() =>
      parseLoginSpec(
        spec([
          step({ extract: [{ name: "csrf", from: "body", regex: "(x)" }] }),
          step({ request: { method: "GET", url: " http://{{csrf}}/login" } }),
        ]),
      ),
    ).toThrow(/authority/)
    expect(() =>
      parseLoginSpec(
        spec([
          step({ extract: [{ name: "csrf", from: "body", regex: "(x)" }] }),
          step({ request: { method: "GET", url: "ht\ttp://{{csrf}}/login" } }),
        ]),
      ),
    ).toThrow(/authority/)
    expect(placeholderInAuthority(" http://{env:HOST}/login")).toBe(true)
    expect(() =>
      parseLoginSpec(spec([step({ request: { method: "GET", url: " http://{env:HOST}/login" } })])),
    ).toThrow(LoginSpecError)
    expect(() =>
      parseLoginSpec(
        spec([
          step({ extract: [{ name: "csrf", from: "body", regex: "(x)" }] }),
          step({ request: { method: "GET", url: "http:/{{csrf}}/login" } }),
        ]),
      ),
    ).toThrow(/authority/)
  })
})

describe("typed spec helper", () => {
  it("keeps LoginSpec assignable from parseLoginSpec", () => {
    const parsed: LoginSpec = parseLoginSpec(spec())
    expect(parsed.schemaVersion).toBe(1)
  })
})

describe("TOTP step block", () => {
  it("accepts a reference secret and lets the code be used in the same step, later steps and the target", () => {
    const parsed = parseLoginSpec(
      spec([
        step({
          request: { method: "POST", url: "http://h.test/login", body: "otp={{otp}}" },
          totp: { name: "otp", secret: "{env:TOTP_SECRET}", digits: 8, algorithm: "sha256" },
        }),
        step({ request: { method: "GET", url: "http://h.test/app?o={{otp}}" } }),
      ]),
    )
    expect(declaredVariableNames(parsed)).toEqual(["otp"])
    expect(collectLoginRefs(parsed).map((ref) => ref.raw)).toEqual(["{env:TOTP_SECRET}"])
  })

  it("rejects a literal, placeholder or multi-reference secret and a duplicate name", () => {
    for (const totp of [
      { name: "otp", secret: "JBSWY3DPEHPK3PXP" },
      { name: "otp", secret: "{env:A}{env:B}" },
      { name: "otp", secret: "{{otp}}" },
      { name: "otp", secret: "{env:T}", digits: 5 },
      { name: "otp", secret: "{env:T}", algorithm: "md5" },
    ]) {
      expect(() => parseLoginSpec(spec([step({ totp })])), JSON.stringify(totp)).toThrow(LoginSpecError)
    }
    expect(() =>
      parseLoginSpec(
        spec([
          step({
            totp: { name: "a", secret: "{env:T}" },
            extract: [{ name: "a", from: "body", regex: "(x)" }],
          }),
        ]),
      ),
    ).toThrow(/declared twice/)
  })
})
