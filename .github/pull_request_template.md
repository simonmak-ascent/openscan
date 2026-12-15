## Summary

<!-- What changed and why. Link the issue or Discussion if one exists. -->

## Checklist

- [ ] `pnpm test` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm --filter owasp-lab test` passes (if `targets/` or core contracts changed)
- [ ] Behaviour changes came with a test that fails before the change
- [ ] New tool support is a plugin under `plugins/<id>/`, not new core code
- [ ] No secrets, `.env*`, `.openscan/` or `evidence/` output committed
- [ ] Commits carry a DCO `Signed-off-by:` line (`git commit -s`)
- [ ] Docs updated (`README.md`, `docs/tools.md`, `CHANGELOG.md` as relevant)
