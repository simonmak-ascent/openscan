/** `retest <runId>`: re-run exactly the plugins of a finished run against the same target. */
import fs from "node:fs"
import path from "node:path"

import { has, parseArgs, type ParsedArgs } from "../core/args.ts"
import { runDirectory, type RunMeta } from "../core/evidence.ts"
import type { Target } from "../core/plugin.ts"
import { scan } from "./scan-command.ts"

/**
 * Flags that would change the plugin set or target, which a retest must keep fixed. `--policy` is
 * not structural: the run's `--plugin` ids already fix the plugin set (a policy's `enable` is
 * overridden by them), while its `args` and `safety` consent would otherwise be lost.
 */
const STRUCTURAL = new Set(["plugin", "preset", "target"])

/** The flags of the retest invocation, re-spelled for `scan` (a boolean flag carries no value). */
function forwarded(args: ParsedArgs): string[] {
  const out: string[] = []
  for (const [name, values] of args.flags) {
    if (STRUCTURAL.has(name)) continue
    for (const value of values) {
      out.push(`--${name}`)
      if (value !== "true") out.push(value)
    }
  }
  return out
}

export async function retest(args: ParsedArgs, root: string): Promise<number> {
  const structural = [...STRUCTURAL].filter((name) => has(args, name))
  if (structural.length > 0) {
    console.error(
      `retest: --${structural[0]} is fixed by the recorded run; retest keeps the run's plugins and target`,
    )
    return 1
  }
  const runId = args.command[1]
  if (runId === undefined) {
    console.error("retest: a run id is required (see the run store under .openscan/runs)")
    return 1
  }
  let dir: string
  try {
    dir = runDirectory(root, runId)
  } catch (error) {
    console.error(`retest: ${String(error)}`)
    return 1
  }
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "run.json"), "utf8")) as RunMeta
  // The recorded locator is used as-is: re-reading <target>/target.json would let the scanned
  // tree choose what a retest scans, and re-parsing it as a flag would let it smuggle options.
  const { id, kind, path: targetPath, url, host } = meta.target
  const shaped =
    (kind === "path" && targetPath !== undefined) ||
    (kind === "url" && url !== undefined) ||
    (kind === "host" && host !== undefined)
  if (!shaped) {
    console.error(`retest: run ${runId} records no usable target to re-run`)
    return 1
  }
  const target: Target = {
    id,
    kind: kind as Target["kind"],
    ...(targetPath === undefined ? {} : { path: targetPath }),
    ...(url === undefined ? {} : { url }),
    ...(host === undefined ? {} : { host }),
  }
  const ids = meta.plugins.map((plugin) => plugin.id)
  if (ids.length === 0) {
    console.error(`retest: run ${runId} ran no plugin`)
    return 1
  }
  // The same plugin set and target; the operator supplies the consent flags (active, credentialed,
  // remote) and any threshold, exactly as for `scan`.
  const argv = ["scan", ...ids.flatMap((id) => ["--plugin", id]), ...forwarded(args)]
  return scan(parseArgs(argv), root, { target })
}
