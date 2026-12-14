# TASKS — `cyber-security`

Checker: `python3 ~/.config/opencode/bin/plan-state.py --path ./TASKS.md --require-complete`.

Legend — **done** · **applied** · **ready** · **blocked by** `<row>` · **awaiting you** · **yours**

## Work package 2026-12-14 · repository initialisation

| # | task | gate that was run | status |
|---|---|---|---|
| 1.1 | Operator asked on 2026-12-14 to create the GitHub repo `cyber-security` with `~/git/cyber-security` as its local clone | operator instruction recorded in the session transcript | **done** |

## Pipeline — the initialisation this list authorises

Not rows, deliberately: the plan gate refuses shipping while a `ready` row exists, and the steps
below *are* shipping.

1. Stage `.gitignore` and this list; commit on `main`.
2. Create the private GitHub repo `simonmak-ascent/cyber-security` (`gh repo create --private`).
3. Push `main` and set upstream; verify with `gh repo view` → private, default branch `main`.
