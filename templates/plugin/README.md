# My plugin

A starting point for an OpenScan plugin. `node src/cli.ts plugins init <id>` copies this directory
to `plugins/<id>/`; nothing is installed.

## Authoring checklist

1. Edit `plugin.json`: a unique `id` (`/^[a-z][a-z0-9-]*$/`), `name`, `version`, `description`,
   `capabilities`, `targets`, `install.hint` for any binary wrapped, `links` (homepage, repository,
   license) and `valueAdd`.
2. Implement `run(ctx)` in `index.ts` (or replace it with a `command` manifest + a built-in parser).
   Call `ctx.trace("checkpoint", { ... })` at meaningful points and set `remediation` on findings.
3. Keep `index.test.ts` and run `pnpm exec vitest run plugins/<id>`.
4. Validate the manifest: `node src/cli.ts plugins validate plugins/<id>`.
5. Add the id to `plugins.enable` in `openscan.config.json`, then
   `node src/cli.ts scan --target <target dir> --plugin <id>`.

`ctx.trace` writes a `plugin-checkpoint` event to `trace.jsonl`, shown in `openscan trace <runId>`
and the UI timeline. Read `docs/plugins.md` for the contract, both plugin shapes and the security
model (code plugins are trusted code, not a sandbox).
