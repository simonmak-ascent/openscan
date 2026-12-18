/** Order-preserving plugin scheduling: an exclusive plugin runs alone, others fill a batch. */
import type { RegisteredPlugin } from "../registry.ts"

/** Run every plugin once; results are in input order. */
export async function schedulePlugins<T>(
  plugins: RegisteredPlugin[],
  concurrency: number,
  run: (plugin: RegisteredPlugin) => Promise<T>,
): Promise<T[]> {
  const results: T[] = []
  const queue = [...plugins]
  while (queue.length > 0) {
    const next = queue.shift()!
    if (next.manifest.exclusive === true) {
      results.push(await run(next))
      continue
    }
    const batch: RegisteredPlugin[] = [next]
    while (batch.length < concurrency && queue.length > 0 && queue[0]!.manifest.exclusive !== true) {
      batch.push(queue.shift()!)
    }
    // Promise.all keeps the batch's input order whatever order the runs finish in.
    results.push(...(await Promise.all(batch.map(run))))
  }
  return results
}
