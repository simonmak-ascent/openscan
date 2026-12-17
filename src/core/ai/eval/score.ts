/**
 * Pure scoring of triage verdicts against human labels.
 *
 * A gold finding with no prediction is incorrect for accuracy and excluded from kappa (which
 * needs both labels). Zero denominators are 0, never NaN.
 */
import type { Triage } from "../schema.ts"

export const TRIAGE_CLASSES: Triage[] = [
  "likely-true-positive",
  "likely-false-positive",
  "needs-review",
]

export interface ClassMetrics {
  support: number
  predicted: number
  truePositives: number
  precision: number
  recall: number
}

export interface EvalMetrics {
  total: number
  correct: number
  missing: number
  accuracy: number
  kappa: number
  perClass: Record<Triage, ClassMetrics>
  /** expected label → predicted label, over complete pairs only. */
  confusion: Record<Triage, Record<Triage, number>>
}

export function scoreVerdicts(
  expected: Map<string, Triage>,
  predicted: Map<string, Triage>,
): EvalMetrics {
  const total = expected.size
  const confusion = Object.fromEntries(
    TRIAGE_CLASSES.map((e) => [e, Object.fromEntries(TRIAGE_CLASSES.map((p) => [p, 0]))]),
  ) as Record<Triage, Record<Triage, number>>

  let correct = 0
  let missing = 0
  for (const [id, want] of expected) {
    const got = predicted.get(id)
    if (got === undefined) {
      missing += 1
      continue
    }
    confusion[want][got] += 1
    if (got === want) correct += 1
  }

  const accuracy = total === 0 ? 0 : correct / total
  const perClass = Object.fromEntries(
    TRIAGE_CLASSES.map((label) => {
      const support = [...expected.values()].filter((value) => value === label).length
      const predictedCount = [...expected.keys()].filter(
        (id) => predicted.get(id) === label,
      ).length
      const truePositives = confusion[label][label]
      return [
        label,
        {
          support,
          predicted: predictedCount,
          truePositives,
          precision: predictedCount === 0 ? 0 : truePositives / predictedCount,
          recall: support === 0 ? 0 : truePositives / support,
        },
      ]
    }),
  ) as Record<Triage, ClassMetrics>

  const pairs = total - missing
  let kappa = 0
  if (pairs > 0) {
    const po = correct / pairs
    let pe = 0
    for (const label of TRIAGE_CLASSES) {
      const want = [...expected.entries()].filter(([id]) => predicted.has(id))
        .filter(([, value]) => value === label).length / pairs
      const got = [...expected.keys()].filter((id) => predicted.get(id) === label).length / pairs
      pe += want * got
    }
    kappa = pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe)
  }

  return { total, correct, missing, accuracy, kappa, perClass, confusion }
}
