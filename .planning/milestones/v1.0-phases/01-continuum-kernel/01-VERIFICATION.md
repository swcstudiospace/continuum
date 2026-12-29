---
phase: 01-continuum-kernel
status: passed
verified: 2026-12-29
---
# Phase 1 verification
| # | Criterion | Result | Evidence |
|---|-----------|--------|----------|
| 1 | Kernel stacks stay bounded on JSC and V8 (3M sync steps, 100k async steps) | pass | Orchestrator measurement: `unfold` 3,000,000 sync steps and `unfoldAsync` 100,000 steps complete on JSC (Bun 1.5.0) and V8 (Node 22.22.1, default stack). Regression cover in `packages/continuum/test/unfold.test.ts`: "runs a million steps without growing the stack" (1M sync), "rejects when a step rejects, after running a hundred thousand steps" (100k async), and the 5,000-level nested walk tests. The test file covers 1M, not 3M, and `Continuum CI` runs it on Bun only. |
| 2 | `bun scripts/continuum/codemod.ts` rewrites every supported loop shape without changing behaviour | pass | `scripts/continuum/codemod.test.ts`: "leaves no loop behind except the ones it reports" and "preserves behaviour for every loop shape" (runs original and rewritten programs and compares what they observe), plus cases for jump-only bodies, loops inside `try`, delegating yields, drain loops and kept import aliases. Shapes it cannot rewrite are returned in `manual` and printed by `main()` in `codemod.ts`. `Continuum CI` job `gate` runs the file. |
| 3 | `bun scripts/continuum/check-no-loops.ts` fails a change that adds a loop and names file:line | pass | The script exits 1 and prints `file:line: kind` when a file's count exceeds its `loop-baseline.json` allowance (`main()`). On `origin/main` `0ff884ec9d` the baseline is `{}` (ratcheted in #20), so no file may gain a loop. The extended gate (literals, `.txt` script assets, `build.rs`, Python) finds 0 loops in 5450 files of that tree. Scanners are covered by `check-no-loops.test.ts`; `Continuum CI` job `gate` runs the gate. The exit and baseline logic in `main()` was checked by reading it. |

## Requirements
| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| CNT-01, CNT-02 | A shared, loop-free control-flow kernel every package can use, a codemod that rewrites upstream loops after each merge, and a gate so no loop comes back. | passed | Kernel (`packages/continuum/src/{unfold,drive,machine,generate}.ts`, exported as `@oh-my-pi/pi-continuum`), codemod and gate with an empty baseline (criteria 1-3). |

## Notes
- The push run on final `main` `0ff884ec9d` (52467478811) was still pending when checked, so CI on that exact tree has not been observed.
