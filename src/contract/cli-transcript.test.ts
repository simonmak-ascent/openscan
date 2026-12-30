import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"

import { main } from "../cli.ts"

/** Exact stdout, stderr and exit code for fixed invocations; regenerate deliberately, never blindly. */
const GOLDEN = [
  {
    "argv": [],
    "code": 0,
    "stdout": "OpenScan — a local, plugin-driven security scanner\n\nStart here:\n  1. scan    node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json\n  2. report  node src/cli.ts trace <runId>     (or read .openscan/runs/<runId>/findings.json)\n  3. UI      node src/cli.ts serve             → http://127.0.0.1:3001\n\nAll commands:\n  scan --target <dir|url|host:name> [--plugin <id>]... [--preset owasp-l1|owasp-l2]\n       [--format json|sarif|pdf] [--output <file>]\n       [--sort relevance|severity] [--explain] [--fail-on <severity>] [--fail-on-new <severity>]\n       [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>]\n       [--policy <name>] [--api-spec <path|url>] [--attack-spec <file>]\n       [--scope-note <text>] [--scope-owner <who>] [--authorization <file>] [--changed-only <git-range>]\n  plugins list [--json] | plugins validate <dir> | plugins init <id>\n  targets list [--json]\n  report --targets <file> [--format json|sarif|pdf] [--output-dir <dir>] [--keep-going]\n         [--plugin <id>]... [--preset <p>] [--policy <name>] [--sort <m>] [--fail-on <severity>] [--fail-on-new <severity>]\n         [--concurrency <n>] [--api-spec <path|url>] [--attack-spec <file>]\n         [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>] [--target-concurrency <n>]\n         [--scope-note <text>] [--scope-owner <who>] [--authorization <file>]\n  trace <runId> [--json]    the checkpoints a run recorded\n  compare <runA> <runB> [--json]  new, fixed and unchanged findings between two runs\n  retest <runId> [scan flags]   re-run a finished run's plugins against the same target\n  replay send <request-file> [--edit <file>] [--login <file>] [--timeout <ms>] [--allow-remote] [--allow-credentialed] [--authorization <file>] [--json]\n  replay diff <replayA> <replayB> [--json]   compare two recorded responses\n  ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]\n       [--allow-egress] [--max-findings <n>]   advisory AI triage of a finished run (opt-in)\n  ai eval --self-test | ai eval [--base-url <url>] [--model <name>] [--api-key-env <NAME>]\n       [--allow-egress]                       score the triage harness (offline or against a model)\n  doctor [--json]           every tool's availability and version (installs nothing)\n  config validate\n  serve [--port 3001]\n  --version, -V            print the version and exit\n\nOpenScan plugins are trusted local code. Only enable plugins you have reviewed.\nA plugin runs with your full user privileges; OpenScan is not a sandbox.\n\nExit codes: 0 ok, 1 usage or run error (2 with --fail-on when the threshold is hit).\n",
    "stderr": ""
  },
  {
    "argv": [
      "frobnicate"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "unknown command: frobnicate\n\nOpenScan — a local, plugin-driven security scanner\n\nStart here:\n  1. scan    node src/cli.ts scan --target targets/owasp-lab --plugin lab --format json\n  2. report  node src/cli.ts trace <runId>     (or read .openscan/runs/<runId>/findings.json)\n  3. UI      node src/cli.ts serve             → http://127.0.0.1:3001\n\nAll commands:\n  scan --target <dir|url|host:name> [--plugin <id>]... [--preset owasp-l1|owasp-l2]\n       [--format json|sarif|pdf] [--output <file>]\n       [--sort relevance|severity] [--explain] [--fail-on <severity>] [--fail-on-new <severity>]\n       [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>]\n       [--policy <name>] [--api-spec <path|url>] [--attack-spec <file>]\n       [--scope-note <text>] [--scope-owner <who>] [--authorization <file>] [--changed-only <git-range>]\n  plugins list [--json] | plugins validate <dir> | plugins init <id>\n  targets list [--json]\n  report --targets <file> [--format json|sarif|pdf] [--output-dir <dir>] [--keep-going]\n         [--plugin <id>]... [--preset <p>] [--policy <name>] [--sort <m>] [--fail-on <severity>] [--fail-on-new <severity>]\n         [--concurrency <n>] [--api-spec <path|url>] [--attack-spec <file>]\n         [--allow-active] [--allow-credentialed] [--allow-remote] [--max-duration <ms>] [--target-concurrency <n>]\n         [--scope-note <text>] [--scope-owner <who>] [--authorization <file>]\n  trace <runId> [--json]    the checkpoints a run recorded\n  compare <runA> <runB> [--json]  new, fixed and unchanged findings between two runs\n  retest <runId> [scan flags]   re-run a finished run's plugins against the same target\n  replay send <request-file> [--edit <file>] [--login <file>] [--timeout <ms>] [--allow-remote] [--allow-credentialed] [--authorization <file>] [--json]\n  replay diff <replayA> <replayB> [--json]   compare two recorded responses\n  ai explain <runId> [--json] [--base-url <url>] [--model <name>] [--api-key-env <NAME>]\n       [--allow-egress] [--max-findings <n>]   advisory AI triage of a finished run (opt-in)\n  ai eval --self-test | ai eval [--base-url <url>] [--model <name>] [--api-key-env <NAME>]\n       [--allow-egress]                       score the triage harness (offline or against a model)\n  doctor [--json]           every tool's availability and version (installs nothing)\n  config validate\n  serve [--port 3001]\n  --version, -V            print the version and exit\n\nOpenScan plugins are trusted local code. Only enable plugins you have reviewed.\nA plugin runs with your full user privileges; OpenScan is not a sandbox.\n\nExit codes: 0 ok, 1 usage or run error (2 with --fail-on when the threshold is hit)."
  },
  {
    "argv": [
      "scan"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "scan: --target is required (a target directory or an http(s) URL)"
  },
  {
    "argv": [
      "scan",
      "--target",
      "<ROOT>/targets/demo",
      "--preset",
      "nope"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "scan: unknown preset nope (owasp-l1 or owasp-l2)"
  },
  {
    "argv": [
      "scan",
      "--target",
      "<ROOT>/targets/demo",
      "--preset",
      "owasp-l1",
      "--plugin",
      "lab"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "scan: --preset cannot be combined with --plugin"
  },
  {
    "argv": [
      "scan",
      "--target",
      "<ROOT>/targets/demo",
      "--plugin",
      "nope"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "scan: unknown plugin nope (see `plugins list`)"
  },
  {
    "argv": [
      "scan",
      "--target",
      "<ROOT>/targets/demo",
      "--plugin",
      "lab",
      "--format",
      "xml"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "scan: unknown format xml (json, sarif or pdf)"
  },
  {
    "argv": [
      "plugins",
      "validate"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "plugins validate: a plugin directory is required"
  },
  {
    "argv": [
      "trace"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "trace: a run id is required (see .openscan/runs/)"
  },
  {
    "argv": [
      "compare",
      "one"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "compare: two run ids are required (see .openscan/runs/)"
  },
  {
    "argv": [
      "ai"
    ],
    "code": 1,
    "stdout": "",
    "stderr": "ai: expected `ai explain <runId>` or `ai eval`"
  }
] as { argv: string[]; code: number; stdout: string; stderr: string }[]

const root = fs.mkdtempSync(path.join(os.tmpdir(), "openscan-transcript-"))
fs.mkdirSync(path.join(root, "targets", "demo"), { recursive: true })
fs.writeFileSync(
  path.join(root, "targets", "demo", "target.json"),
  JSON.stringify({ id: "demo", kind: "path", path: "." }),
)
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

function scrub(text: string): string {
  return text.split(root).join("<ROOT>").split(process.cwd()).join("<REPO>")
}

describe("CLI transcripts", () => {
  for (const entry of GOLDEN) {
    it(`matches: ${entry.argv.join(" ") || "(bare)"}`, async () => {
      const argv = entry.argv.map((arg) => arg.split("<ROOT>").join(root))
      const out: string[] = []
      const err: string[] = []
      const write = process.stdout.write
      const error = console.error
      const log = console.log
      process.stdout.write = ((chunk: unknown) => {
        out.push(String(chunk))
        return true
      }) as typeof process.stdout.write
      console.error = (...args: unknown[]) => {
        err.push(args.map(String).join(" "))
      }
      console.log = (...args: unknown[]) => {
        out.push(`${args.map(String).join(" ")}\n`)
      }
      let code: number
      try {
        code = await main([...argv], root)
      } finally {
        process.stdout.write = write
        console.error = error
        console.log = log
      }
      expect({
        code,
        stdout: scrub(out.join("")),
        stderr: scrub(err.join("\n")),
      }).toEqual({ code: entry.code, stdout: entry.stdout, stderr: entry.stderr })
    })
  }
})
