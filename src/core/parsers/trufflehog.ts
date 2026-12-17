/**
 * TruffleHog `--json` (JSON Lines) → raw findings.
 *
 * `Raw`, `RawV2` and `Redacted` are never copied: a finding states what rule fired and where,
 * and the value stays in the raw evidence output.
 */
import type { RawFinding } from "../plugin.ts"

interface TrufflehogLine {
  DetectorName?: string
  Verified?: boolean
  SourceMetadata?: {
    Data?: {
      Filesystem?: { file?: string; line?: number }
    }
  }
}

export function parseTrufflehog(text: string): RawFinding[] {
  const findings: RawFinding[] = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    let entry: TrufflehogLine
    try {
      entry = JSON.parse(line) as TrufflehogLine
      if (entry === null || typeof entry !== "object") continue
    } catch {
      throw new Error("trufflehog-jsonl: a line is not JSON")
    }
    const detector = entry.DetectorName ?? "trufflehog"
    const filesystem = entry.SourceMetadata?.Data?.Filesystem
    findings.push({
      rule: detector,
      title: detector,
      severity: entry.Verified === true ? "critical" : "high",
      message: `potential secret detected by ${detector} (${entry.Verified === true ? "verified" : "unverified"}); the value is redacted here and kept only in raw evidence`,
      ...(filesystem?.file !== undefined ? { file: filesystem.file } : {}),
      ...(filesystem?.line !== undefined ? { line: filesystem.line } : {}),
    })
  }
  return findings
}
