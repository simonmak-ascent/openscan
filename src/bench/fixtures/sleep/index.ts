/** Deterministic sleeper for the bench: no findings, just a timed span and marker lines. */
import fs from "node:fs"

interface SleepContext {
  runId: string
  args: readonly string[]
  signal: AbortSignal
}

export default {
  async run(ctx: SleepContext): Promise<never[]> {
    const ms = Number(ctx.args[0] ?? 20)
    const marker = process.env.OPENSCAN_BENCH_MARKER
    const write = (line: string): void => {
      if (marker !== undefined) fs.appendFileSync(marker, `${line}\n`)
    }
    write(`start ${ctx.runId} ${Date.now()}`)
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      ctx.signal.addEventListener("abort", () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    })
    write(`end ${ctx.runId} ${Date.now()}`)
    return []
  },
}
