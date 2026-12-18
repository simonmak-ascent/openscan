/** One abort signal per run: forwards the caller's and arms the wall-clock budget. */

export interface RunDeadline {
  signal: AbortSignal
  /** Absolute epoch ms, only when a budget is set. */
  deadlineAt?: number
  dispose(): void
}

/**
 * With a budget of 0 the caller's signal is returned unchanged (byte-identical behaviour);
 * otherwise a child controller aborts on the caller's abort or when the budget expires.
 */
export function armDeadline(
  parent: AbortSignal | undefined,
  budgetMs: number,
  now: number = Date.now(),
): RunDeadline {
  if (budgetMs <= 0) return { signal: parent ?? new AbortController().signal, dispose: () => {} }
  const controller = new AbortController()
  const deadlineAt = now + budgetMs
  const forward = (): void => controller.abort(parent?.reason)
  if (parent?.aborted === true) controller.abort(parent.reason)
  else parent?.addEventListener("abort", forward, { once: true })
  const timer = setTimeout(() => controller.abort(new Error("run deadline")), budgetMs)
  return {
    signal: controller.signal,
    deadlineAt,
    dispose: () => {
      clearTimeout(timer)
      parent?.removeEventListener("abort", forward)
    },
  }
}

/** True once the wall deadline has passed: a plugin that has not started must not spawn. */
export function deadlineExceeded(deadlineAt: number | undefined, now: number = Date.now()): boolean {
  return deadlineAt !== undefined && now >= deadlineAt
}
