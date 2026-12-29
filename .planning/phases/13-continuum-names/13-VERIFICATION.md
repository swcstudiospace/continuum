# Phase 13 verification (2026-12-29): Continuum-only names

Codemod `scripts/rename/rename.ts` renames any committed tree without touching the checkout; rules in `rules.ts`,
exceptions and legacy support in `compat/*.ts`. Landed by PR #22, regenerated from `main` after #14 and the
loop-removal stack (#1–#21, #23, #24).

| # | Criterion | Result |
| - | --------- | ------ |
| 1 | Packages, crates, env, config dir, URLs, docs and site use Continuum names | pass: remaining old names are the kept identifiers |
| 2 | Existing `~/.omp` data, `OMP_*`/`PI_*`, `@oh-my-pi/*` extensions, older peers keep working | pass: compat tests in CI; six adversarial reviews, findings fixed |
| 3 | Lint, type check, web build, native addon, Rust fmt/clippy/tests, TS test buckets on the renamed tree | pass: Continuum CI green on `085f2c8e2d`; the regenerated tree is gated by PR #22's own run |
| 4 | Loop gate | pass: 0 over baseline |
| 5 | Codemod engine tests, type check, lint, format | pass |

Kept old names on purpose: hosted `*.omp.sh`; Stencil/Google/Codex identifiers and release asset names; OpenMP
`OMP_*`; TSP wire names and Tern's session variable; wire headers, relay, daemon and lock names older peers speak;
stored-data identifiers (credential key derivation, storage tables, markers, browser storage keys); robomp; upstream
credit. Child processes also still receive `PI_SESSION_*`, `PI_TOOL_CALL_ID`, `PI_CODING_AGENT_DIR` and `OMPCODE`.

Flaky in CI, unrelated to the rename: `shell-process-worker` interrupt, `workspace` directory-rule mtime,
`interactive-mode-composer-ask` first-Esc, `ssh/file-transfer-directory` cancel (30 s timeout).

The Omp-absent verification doc (`docs/continuum/w1-verification-environment.md`) is excluded from the rename:
it names the legacy paths that environment checks.

## Open

- After #22 merges: `bun run site:deploy`; reconcile local `main` with the squash merges together with the
  loop-removal session.
