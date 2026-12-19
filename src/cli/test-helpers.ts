/** Shared CLI test fixtures (no `.test.ts` suffix, so vitest does not run it as a suite). */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"


/** One high-severity SARIF result from a tool called `demo`. */
export const SARIF_ONE_HIGH = JSON.stringify({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "demo", rules: [{ id: "r1", shortDescription: { text: "R1" } }] } },
      results: [
        {
          ruleId: "r1",
          level: "error",
          message: { text: "demo finding" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "a.ts" }, region: { startLine: 1 } } }],
        },
      ],
    },
  ],
})

const scratch: string[] = []

/** Remove every directory `workspace()` created; each test file registers this with afterEach. */
export function cleanupWorkspaces(): void {
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
}

/** A path target with one command plugin that emits one high SARIF finding and echoes its argv. */
export function workspace(): { root: string; targetDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-commands-"))
  scratch.push(root)
  const targetDir = path.join(root, "target")
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, "target.json"), JSON.stringify({ id: "demo", kind: "path", path: "." }))
  const pluginDir = path.join(root, "plugins", "demo")
  fs.mkdirSync(pluginDir, { recursive: true })
  fs.writeFileSync(
    path.join(pluginDir, "plugin.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "demo",
      name: "Demo",
      version: "0.1.0",
      description: "fixture",
      kind: "command",
      capabilities: ["sast"],
      targets: ["path"],
      command: {
        argv: [
          "node",
          "-e",
          `const fs=require('node:fs');fs.writeFileSync(process.argv[1]+'/received.txt',process.argv.slice(2).join('|'));process.stdout.write(${JSON.stringify(SARIF_ONE_HIGH)})`,
          "{target}",
        ],
        parser: "sarif",
      },
    }),
  )
  return { root, targetDir }
}
