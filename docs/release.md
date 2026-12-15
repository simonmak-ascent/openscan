---
layout: default
title: Releasing OpenScan
---
# Releasing OpenScan

Publishing credentials are **operator-owned**: no credential is stored in this repository, and the
commands below assume the operator is already authenticated for the target registry (npm) and for
GitHub (`gh`).

## Checklist

1. **Clean tree on an up-to-date `main`.**
   ```bash
   git status --short        # must print nothing
   git pull --ff-only
   ```
2. **Run every local gate.**
   ```bash
   pnpm install
   pnpm test
   pnpm typecheck
   pnpm --filter owasp-lab test
   pnpm run check:pack
   pnpm test:e2e
   node src/cli.ts doctor
   python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete
   ```
3. **Inspect the tarball.** `pnpm run check:pack` runs `pnpm pack` into a temp directory (which
   runs `pnpm run build` via `prepack` and compiles the runtime to `dist/`) and asserts the archive
   contains `LICENSE`, `README.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`,
   `THIRD-PARTY-NOTICES.md`, `openscan.config.json`, `dist/src/cli.js`,
   `dist/src/web/server.js`, `dist/src/web/public/{index.html,app.js,style.css}`,
   `dist/plugins/*/plugin.json`, `dist/plugins/lab/index.js`, `dist/templates/plugin/plugin.json`,
   `templates/plugin/` (including its fixture test) and every file under `docs/`; that it excludes
   `node_modules`, `.openscan`, `evidence/`, `targets/`, compiled/root test files, uncompiled
   `src/`/`plugins/`; and it extracts the tarball, creates a `bin/openscan` symlink (as a package
   manager does) and runs `--help` (asserting the OpenScan help is printed), `doctor --json` and
   `plugins init` through that symlink from a directory outside the repository. Node refuses to
   type-strip `.ts` inside `node_modules`, which is why the published `bin` is the compiled
   `dist/src/cli.js`.
4. **Version and changelog.** `package.json` `version` is `1.0.0`,
   `src/core/runner.ts` `OPENSCAN_VERSION` matches it and `CHANGELOG.md` has the `## [1.0.0]` entry.
5. **Tag.** `git tag -a v1.0.0 -m "OpenScan 1.0.0" && git push origin v1.0.0`.
6. **Publish.** Use `pnpm publish --access public` (pnpm only; never npm) or create a GitHub
   release with `gh` attached to the tag. Not part of CI; the operator runs it. The package is
   scoped `@simonmak-ascent/openscan` because the unscoped name `openscan` belongs to another
   publisher; the installed binary is still `openscan`.
7. **Post-release check.** In a fresh directory:
   ```bash
   pnpm add -g @simonmak-ascent/openscan
   openscan --help
   openscan doctor --json
   ```

## What is not shipped

- `targets/` (the intentionally vulnerable OWASP lab and its evidence) is excluded from the npm
  package on purpose; it stays in the git repository for tests.
- Tests and `src/e2e` are excluded from the tarball.
- No tool binaries are bundled: OpenScan never installs or redistributes third-party tools.

## Rollback

- Unpublish is not generally allowed on npm; publish a patch release instead.
- A bad tag: `git tag -d v1.0.0 && git push origin :refs/tags/v1.0.0`.
- A bad code change: `git revert` the commit on `main` and open a normal PR.
