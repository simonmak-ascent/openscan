# Performance increment results

Measured on the implementation tree (OpenScan 1.1.0, Node 24). Numbers are from the bench gates;
re-run with `pnpm run bench --gate <name>`.

| gate | numbers | keep/drop |
|---|---|---|
| variant `sleep-40` | wall min 41 ms / median 42 ms over 4 kept runs | harness baseline |
| `--self-test` | equal variant PASS, doubled-sleep variant FAIL (ratio 2.00 vs the 1.5x threshold) | keep: the harness can fail |
| `inventory` | misses 1 (distinct binaries 1), hits 0 -> 3 across one scan and a three-target report | keep: the CLI probes once per process |
| `rss` | 256 MiB flood, lean worker: buffered 866664/866552/872544 kB, streamed 672128/672852/669380 kB; min 866552 vs 669380 kB | keep: streamed peak is ~195 MB lower (a 64 MiB flood hid in the CLI's own baseline) |
| `deadline` | wall 707 ms against a 700 ms budget; 6/6 plugins started; the 1500 ms code sleeper cut as `plugin-aborted`/error; the partial command result kept | keep |
| `batch` | 4 loopback targets at width 4: marker overlap 4; wall 318 ms vs 908 ms summed, ratio 0.35 | keep |
| `cache` | second identical run: hit rate 1.00; wall 659 ms -> 77 ms | keep |

Dropped or not applied:

- The per-target `JSON.parse` pass-through refactor (T20): not applied. The batch gate's wall is
  dominated by the scans themselves, and no isolated measurement showed the re-parse at or above
  2 % of per-target wall, so the idea is dropped rather than kept speculatively.

Honest limits: the RSS gate needs the flood to dominate the worker's baseline (the first version
imported the whole CLI and measured nothing); timings depend on the machine, which is why the
thresholds are relative (1.5x) and the self-test proves both directions.

Final state: merged as PR #67 (`b1a4a45`). Post-merge gate on main: 174 test files, 819 passed / 43 skipped, e2e ok, bench sweep all gates OK with `BENCH_SELFTEST_OK`.
