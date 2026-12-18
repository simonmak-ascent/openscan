/**
 * The stable runner entry: re-exports the run modules so every existing importer keeps working.
 *
 * The implementation lives in `src/core/run/`: `exec.ts` is the only spawner, `run-plugin.ts`
 * owns one plugin's lifecycle, `scheduler.ts` the batch/exclusive loop, `run-scan.ts` the scan.
 */
export type {
  PluginOutcome,
  PluginRunResult,
  RunResult,
  RunnerOptions,
} from "./run/types.ts"
export { OPENSCAN_VERSION } from "./version.ts"
export { previousFingerprints, runScan } from "./run/run-scan.ts"
export { withTargetSeparator } from "./run/argv.ts"
export { preflightPathTarget } from "./run/preflight.ts"
export {
  ANON_ENV,
  ENV_ALLOWLIST,
  PROXY_ENV,
  childEnv,
  execCaptured,
  type ExecOptions,
} from "./run/exec.ts"
