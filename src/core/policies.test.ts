import { describe, expect, it } from "vitest"

import { applyPolicy } from "./policies.ts"
import { OpenscanConfigSchema } from "./schema.ts"

function base() {
  const parsed = OpenscanConfigSchema.safeParse({
    plugins: { enable: ["a"], args: { a: ["x"] } },
    safety: { allowActive: true },
  })
  if (!parsed.success) throw parsed.error
  return parsed.data
}

describe("scan policies", () => {
  it("replaces enable, appends args and merges safety without mutating the input", () => {
    const config = base()
    const out = applyPolicy(config, {
      enable: ["b"],
      args: { a: ["y"], b: ["z"] },
      safety: { allowActive: false, allowCredentialed: true },
    })
    expect(out.plugins.enable).toEqual(["b"])
    expect(out.plugins.args).toEqual({ a: ["x", "y"], b: ["z"] })
    expect(out.safety.allowActive).toBe(false)
    expect(out.safety.allowCredentialed).toBe(true)
    expect(out.safety.allowRemote).toBe(false)
    expect(config.plugins.args).toEqual({ a: ["x"] })
    expect(config.safety.allowActive).toBe(true)
  })

  it("leaves the config alone when the policy sets nothing", () => {
    const config = base()
    expect(applyPolicy(config, {})).toEqual(config)
  })

  it("refuses args over the per-plugin cap", () => {
    expect(() =>
      applyPolicy(base(), { args: { a: Array.from({ length: 32 }, () => "y") } }),
    ).toThrow(/exceed 32/)
  })
})
