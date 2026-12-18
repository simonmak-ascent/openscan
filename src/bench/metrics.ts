/** Bench metrics over per-plugin spans derived from the trace. Pure, clock-free. */
import type { TraceEvent } from "../core/trace.ts"

export interface PluginSpan {
  plugin: string
  startMs: number
  endMs: number
}

/** One span per plugin: first to last trace event it owns. */
export function spansFromTrace(events: TraceEvent[]): PluginSpan[] {
  const byPlugin = new Map<string, { startMs: number; endMs: number }>()
  for (const event of events) {
    if (event.plugin === null) continue
    const at = Date.parse(event.at)
    const span = byPlugin.get(event.plugin)
    if (span === undefined) byPlugin.set(event.plugin, { startMs: at, endMs: at })
    else byPlugin.set(event.plugin, { startMs: Math.min(span.startMs, at), endMs: Math.max(span.endMs, at) })
  }
  return [...byPlugin].map(([plugin, span]) => ({ plugin, ...span }))
}

const earliest = (spans: PluginSpan[]): number => Math.min(...spans.map((span) => span.startMs))

/** Wall clock of the observed work: the span from the first start to the last end. */
export function wallMs(spans: PluginSpan[]): number {
  if (spans.length === 0) return 0
  return Math.max(...spans.map((span) => span.endMs)) - earliest(spans)
}

export function sumPluginMs(spans: PluginSpan[]): number {
  return spans.reduce((sum, span) => sum + (span.endMs - span.startMs), 0)
}

/** The longest single plugin: the makespan lower bound for a dependency-free scheduler. */
export function longestPluginMs(spans: PluginSpan[]): number {
  return spans.reduce((longest, span) => Math.max(longest, span.endMs - span.startMs), 0)
}

/** How long each plugin waited behind the run start, summed. */
export function queueDelayMs(spans: PluginSpan[]): number {
  if (spans.length === 0) return 0
  const start = earliest(spans)
  return spans.reduce((sum, span) => sum + (span.startMs - start), 0)
}

/** Peak number of overlapping spans (sweep over sorted edges). */
export function maxConcurrent(spans: PluginSpan[]): number {
  const edges = spans.flatMap((span) => [
    { at: span.startMs, delta: 1 },
    { at: span.endMs, delta: -1 },
  ])
  edges.sort((a, b) => a.at - b.at || a.delta - b.delta)
  let current = 0
  let peak = 0
  for (const edge of edges) {
    current += edge.delta
    peak = Math.max(peak, current)
  }
  return peak
}

/** Streamed peak RSS as a fraction of the buffered one (lower is better). */
export function peakRssRatio(bufferedKb: number, streamedKb: number): number {
  if (bufferedKb <= 0) return streamedKb <= 0 ? 1 : Number.POSITIVE_INFINITY
  return streamedKb / bufferedKb
}

export function cacheHitRate(hits: number, misses: number): number {
  const total = hits + misses
  return total === 0 ? 0 : hits / total
}
