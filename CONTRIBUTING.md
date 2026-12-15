# Contributing to OpenScan

Thanks for helping. OpenScan is a local, plugin-driven security scanner; the smallest useful
contribution is often a new plugin or a fixture for an existing parser.

## Ground rules

- **DCO sign-off.** Every commit needs a `Signed-off-by: Name <email>` line (`git commit -s`). There
  is no CLA.
- **plugin-over-core.** Prefer a plugin in `plugins/<id>/` over adding code to `src/core/`. Core
  holds the contract, the runner, the schemas and the reports; a new tool is a plugin.
- **Strict boundaries.** Validate every input with Zod (`safeParse`), never `any`, never a shell.
- **Test first.** Behaviour changes come with a test that fails before the change. Run
  `pnpm test && pnpm typecheck` and `pnpm --filter owasp-lab test`.
- **No new npm dependency** without discussing it first; the PDF writer is deliberately
  dependency-free.
- **Never commit generated output.** `.openscan/`, `evidence/` and `node_modules/` are gitignored.

## Adding a plugin

```bash
node src/cli.ts plugins init my-plugin
# edit plugins/my-plugin/plugin.json and index.ts
node src/cli.ts plugins validate plugins/my-plugin
pnpm exec vitest run plugins/my-plugin
```

See `docs/plugins.md` for the contract and `templates/plugin/` for the starting point.

## Commit messages

`feat(scope):`, `fix(scope):`, `docs:`, `chore(ops):`, `test:` — imperative mood.

## Reporting vulnerabilities

See `SECURITY.md`; do not open a public issue.
