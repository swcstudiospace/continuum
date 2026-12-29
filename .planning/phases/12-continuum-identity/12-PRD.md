# Phase 12: Continuum identity and AGPL-3.0

## Requirements

- IDN-01: Continuum brand assets (banner, doc header, mark, lockup, icons, social preview, brand guide) generated from one source.
- IDN-02: TUI visuals are Continuum's own: palette, splash, spinners, shimmer, default themes, UI copy and CLI help.
- IDN-03: Every user-facing doc carries Continuum branding and naming; install instructions install Continuum.
- LIC-01: AGPL-3.0-only for first-party code with upstream MIT notices preserved in every distributed artifact.

## Acceptance criteria

1. `continuum --help`, the welcome card, splash, wizard and tips name Continuum and suggest `continuum` commands.
2. No first-party mark, favicon or banner shows omp's π or pink→violet→cyan gradient.
3. `omp --license` prints AGPL-3.0, the upstream MIT notices and third-party notices.
4. `cargo deny check licenses` passes.
5. `omp://` docs reads contain no banner markup.
6. Loop gate, type check, lint, format and the touched test files pass.
