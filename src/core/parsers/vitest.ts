/**
 * Vitest's `--reporter=json` output → one flat row per assertion.
 *
 * The lab plugin turns passed challenge tests into findings; a generic parser keeps that
 * mapping out of the test-framework details.
 */

export interface VitestAssertion {
  /** The test's own title, e.g. `A01: alice reads bob's account`. */
  title: string
  status: string
  /** The test file the assertion belongs to. */
  file?: string
  failureMessages: string[]
}

interface VitestJson {
  testResults?: {
    name?: string
    assertionResults?: {
      title?: string
      status?: string
      failureMessages?: string[]
    }[]
  }[]
}

export function parseVitestJson(text: string): VitestAssertion[] {
  let parsed: VitestJson
  try {
    parsed = JSON.parse(text) as VitestJson
  } catch (error) {
    throw new Error(`vitest-json: output is not JSON`)
  }
  if (!Array.isArray(parsed.testResults)) throw new Error("vitest-json: no testResults[]")
  const rows: VitestAssertion[] = []
  for (const file of parsed.testResults) {
    for (const assertion of file.assertionResults ?? []) {
      rows.push({
        title: assertion.title ?? "",
        status: assertion.status ?? "unknown",
        ...(file.name !== undefined ? { file: file.name } : {}),
        failureMessages: assertion.failureMessages ?? [],
      })
    }
  }
  return rows
}
