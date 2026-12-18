import { describe, expect, it } from "vitest"

import { parseArgs } from "../core/args.ts"
import { aiCommand } from "./ai-command.ts"
import { scan } from "./scan-command.ts"

describe("cli command modules", () => {
  it("scan without a target is a usage error", async () => {
    expect(await scan(parseArgs([]), process.cwd())).toBe(1)
  })

  it("ai rejects an unknown subcommand", async () => {
    expect(await aiCommand(parseArgs(["ai", "nope"]), process.cwd())).toBe(1)
  })
})
