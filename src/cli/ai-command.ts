/** The `ai` command group: endpoint resolution, `ai eval` and `ai explain`. */
import fs from "node:fs"

import { has, last, type ParsedArgs } from "../core/args.ts"
import { runAiExplain } from "../core/ai/annotate.ts"
import {
  formatMetrics,
  meetsThresholds,
  runEval,
  runSelfTest,
} from "../core/ai/eval/harness.ts"
import { loadConfig, type LoadedConfig } from "../core/config.ts"
import { AiBaseUrlSchema } from "../core/schema.ts"

interface ResolvedAiEndpoint {
  baseUrl: string
  model: string
  apiKey?: string
  allowEgress: boolean
}

/** Shared by `ai explain` and `ai eval`: one parser, one set of messages per command name. */
export function resolveAiEndpoint(
  args: ParsedArgs,
  loaded: LoadedConfig,
  command: string,
): ResolvedAiEndpoint | null {
  const ai = loaded.config.ai
  const rawBaseUrl = last(args, "base-url") ?? ai?.baseUrl
  const model = (last(args, "model") ?? ai?.model)?.trim()
  if (rawBaseUrl === undefined) {
    console.error(`${command}: no endpoint configured (--base-url or ai.baseUrl)`)
    return null
  }
  const checkedUrl = AiBaseUrlSchema.safeParse(rawBaseUrl)
  if (!checkedUrl.success) {
    console.error(
      `${command}: invalid --base-url (${checkedUrl.error.issues.map((issue) => issue.message).join("; ")})`,
    )
    return null
  }
  if (model === undefined || model === "") {
    console.error(`${command}: no model configured (--model or ai.model)`)
    return null
  }
  const apiKeyEnv = last(args, "api-key-env") ?? ai?.apiKeyEnv
  const apiKey = apiKeyEnv === undefined ? undefined : process.env[apiKeyEnv]
  if (apiKeyEnv !== undefined && (apiKey === undefined || apiKey === "")) {
    console.error(`${command}: ${apiKeyEnv} is not set`)
    return null
  }
  return {
    baseUrl: checkedUrl.data,
    model,
    ...(apiKey === undefined ? {} : { apiKey }),
    allowEgress: has(args, "allow-egress") || loaded.config.safety.allowEgress,
  }
}

export async function aiEvalCommand(
  args: ParsedArgs,
  root: string,
  deps: { runSelfTest: typeof runSelfTest; runEval: typeof runEval } = { runSelfTest, runEval },
): Promise<number> {
  if (has(args, "self-test")) {
    if (has(args, "base-url") || has(args, "model") || has(args, "api-key-env") || has(args, "allow-egress")) {
      console.error("ai eval: --self-test takes no endpoint flags")
      return 1
    }
    const result = await deps.runSelfTest()
    process.stdout.write(`${formatMetrics(result.metrics)}\nself-test: ${result.passed ? "PASS" : "FAIL"}\n`)
    return result.passed ? 0 : 1
  }
  const loaded = loadConfig(root)
  const endpoint = resolveAiEndpoint(args, loaded, "ai eval")
  if (endpoint === null) return 1
  const metrics = await deps.runEval(endpoint)
  process.stdout.write(`${formatMetrics(metrics)}\n`)
  return meetsThresholds(metrics) ? 0 : 1
}

export async function aiCommand(args: ParsedArgs, root: string): Promise<number> {
  const sub = args.command[1]
  if (sub === "eval") return await aiEvalCommand(args, root)
  if (sub !== "explain") {
    console.error("ai: expected `ai explain <runId>` or `ai eval`")
    return 1
  }
  const runId = args.command[2]
  if (runId === undefined) {
    console.error("ai explain: a run id is required (see .openscan/runs/)")
    return 1
  }
  const loaded = loadConfig(root)
  const endpoint = resolveAiEndpoint(args, loaded, "ai explain")
  if (endpoint === null) return 1
  const maxRaw = last(args, "max-findings") ?? loaded.config.ai?.maxFindings?.toString()
  let maxFindings: number | undefined
  if (maxRaw !== undefined) {
    const parsed = Number(maxRaw)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      console.error("ai explain: --max-findings needs an integer 1..200")
      return 1
    }
    maxFindings = parsed
  }
  const result = await runAiExplain({
    root,
    runId,
    ...endpoint,
    ...(maxFindings === undefined ? {} : { maxFindings }),
  })
  if (has(args, "json")) {
    process.stdout.write(fs.readFileSync(result.annotationsPath, "utf8"))
  } else {
    process.stdout.write(fs.readFileSync(result.summaryPath, "utf8"))
  }
  return 0
}
