# Retrospective

## Milestone: v1.0 — Continuum

**Shipped:** 2026-12-29 | **Phases:** 12

### What Was Built
- Continuum kernel (TypeScript and Rust), loop gate, codemods and upstream merge tooling.
- Wanda tool gate and Cosmo graph; Continuum identity and AGPL-3.0.
- Every first-party loop converted, including code carried in strings and script assets.

### What Worked
- Adversarial old-versus-new review of every converted site found real regressions (lost atomicity, extra async turns, page-library hazards) that tests did not.
- Merging on green CI per PR, with each PR rebuilt on `main` from git objects.

### What Was Inefficient
- The gate's first scope missed embedded code, `build.rs` and Python; the phase audit found it late.
- Shared folder and scratch directory: one `rm -rf` of shared scratch, another session switching branches mid-run.

### Patterns Established
- `unfold`/`drive` over one explicit state instead of loops; page-world scripts avoid globals that page libraries replace.

### Key Lessons
- Define the gate's scope from where code can live, not from file extensions.
- Give every agent its own scratch directory.
