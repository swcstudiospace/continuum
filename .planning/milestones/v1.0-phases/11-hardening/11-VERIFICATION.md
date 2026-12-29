---
phase: 11-hardening
status: passed
verified: 2026-12-29
---
# Phase 11 verification
| # | Criterion | Result | Evidence |
|---|-----------|--------|----------|
| 1 | tui bench and utils benches within 20% of base, or the regression is recorded | pass | Phase 11 run compared the tree with published `@oh-my-pi/pi-tui` / `pi-utils` 19.8.15 on the same host (`packages/tui` `bench:scenarios`, median of 9; utils `logger-sink`, `sse-raw`, `regex.bench`). Not re-run here. Rows still more than 20% over base are recorded as regressions under Notes, which the criterion allows. |
| 2 | Nested walks reach at least 5,000 levels | pass | `packages/continuum/test/unfold.test.ts`: "walks trees 5,000 levels deep through nested each, first and iterate" and "walks async trees 5,000 levels deep" (`eachAsync`) assert completion at depth 5,000. Kernel walk length: unfold 3,000,000 sync and unfoldAsync 100,000 steps complete on JSC (Bun 1.5.0) and V8 (Node 22.22.1, default stack). `.github/workflows/continuum.yml` runs the package tests. |
| 3 | Upstream merge procedure documented | pass | `docs/continuum.md` "Merging upstream": command, three-way merge of codemodded sources, conflict and `MANUAL` handling, post-merge checks, and an exercised dry run (`e9a492a637` to `upstream/farm/aae7a457/compaction-rebuild-freeze`: 7 files clean, 10 conflicting hunks in `transcript-document.ts`, 0 `MANUAL`). Implemented by `scripts/continuum/upstream-merge.ts`; `upstream-merge.test.ts` covers loop conversion on merge, mode-only changes, executable bit on rename, and conflict / `--dry-run` behaviour, and is run by `continuum.yml`. |

## Requirements
| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| QA-01 | Performance on hot paths is measured against the pre-Continuum base, deep-recursion limits are tested, and the upstream merge procedure is documented and exercised. | passed | Criteria 1-3. |

## Notes
Recorded performance regressions (ratio to base; host load average 18-66, so sub-10 ms rows are noisy):

| Benchmark row | Base | Current | Ratio |
|---------------|------|---------|-------|
| tui scenario `inlineSync` wall | 176 ms | 240 ms | 1.37x |
| tui scenario `inlineNosync` wall | 117 ms | 149 ms | 1.28x |
| tui scenario `fullscreen stream` | 143 ms | 174 ms | 1.22x (1.11x in another run) |
| tui scenario `cold20k` | 29.5 ms | 36.2 ms | 1.23x (1.04-1.29x across runs) |
| tui scenario `spec50k100Steps` | 0.69 ms | 0.87 ms | 1.26x (about 0.2 ms absolute) |
| tui scenario `transcriptDoc appends50` | 10.3 ms | 15.4 ms | 1.50x in the final run; 0.5-1.0x in the three before (noise) |
| utils `regex.bench` email, 20,000 matches | 7.5-10 ms | 11-16 ms | about 1.5x (was 5x before fixes) |
| utils `regex.bench` large counted run, no match | about 58 ns | 145-190 ns | 2.5-3.3x (sub-microsecond) |
| utils `regex.bench` large block count, no match | about 68 ns | 80-360 ns | 1.2-5.3x (sub-microsecond) |

- `logger-sink` measured 3.8-4.4 us/op on base and 4.4-4.9 (one 7.8 outlier) on the tree with the logger source untouched; `sse-raw` minimum is at parity.
- The Markdown lexer, measured in isolation with an ad-hoc micro-benchmark, is slower than base on paragraphs with inline markup (about 1.4-1.5x), lists (1.3-1.6x), quotes (1.4x) and plain text (1.1-1.4x). End-to-end markdown scenarios are within about 1.25x.
- `packages/tui` `bun run bench` (`bench/engine.tsx`) was not compared against base. The PRD's verification command is `bench:scenarios`.
- The stale loop baseline found while checking the post-merge procedure is fixed: `loop-baseline.json` is `{}` on `origin/main` `0ff884ec9d` (PR #20).
- The benchmarks above were not re-run on `0ff884ec9d`.
