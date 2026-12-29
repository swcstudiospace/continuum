# Omp-absent verification environment — definition v1 (2026-12-29)

Continuum Harness Standalone, Wave 1. This document is the versioned
definition of the environment in which the harness must build and run with
Omp artefacts unreachable. The machine-readable half lives in
`scripts/continuum/w1/omp-absent.env`; the runner is
`scripts/continuum/w1/omp-absent-run.sh`. Bump this version whenever either
file changes.

## What "Omp-absent" means here

- No `~/.omp` tree is visible: `HOME` is an empty sandbox under
  `/data/administrator/w1-omp-absent` (a `/data` path, per estate law).
- No Omp binary is on `PATH` (`/usr/local/bin:/usr/bin:/bin` only; the repo's
  own `bun` is reached from `/usr/local/bin`).
- Legacy selectors are cleared: `OMP_PROFILE` and `PI_PROFILE` are unset.
- State-path overrides (`PI_CONFIG_DIR`, `PI_CODING_AGENT_DIR`) point inside
  the sandbox, so a run cannot silently fall back to a legacy location.
- XDG base directories point inside the sandbox (the state module in
  `packages/utils/src/dirs.ts` is XDG-aware on Linux).
- Provider API keys are unset: the smoke surface (`--version`, `--help`,
  `--smoke-test`) needs no provider.

## Access watching

The runner stamps a marker file at start, then reports:

1. any file under the real home's `~/.omp` newer than the marker, and
2. any path containing `omp` created inside the sandbox.

Both lists are printed verbatim in the run record. A non-empty list is a
finding for the coupling register, not a silent pass.

## Known limitation (recorded honestly)

This is environment isolation plus after-the-fact watching, not a syscall
sandbox: a process that deliberately opened an absolute legacy path outside
the listed watch roots would not be caught. Wave 4's lifecycle proof is the
place to strengthen this (e.g. a mount namespace) if the register still
shows outside readers at that point.

## Wave 1 start outcome

Recorded in the programme's `w1/BASELINE.md` and `w1/W1-RECORD.md`
(Continuum Harness Standalone programme folder, 2026-12-29).
