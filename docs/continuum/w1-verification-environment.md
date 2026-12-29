# Omp-absent verification environment — definition v2 (2026-12-29)

Continuum Harness Standalone, Wave 1. This document is the versioned
definition of the environment in which the harness must build and run with
Omp artefacts unreachable. The machine-readable half lives in
`scripts/continuum/w1/omp-absent.env`; the runner is
`scripts/continuum/w1/omp-absent-run.sh`. Bump this version whenever either
file changes. (v2: hardened after Muse Review PR #25 round 1 — watched-root
snapshots, fail-closed exits, sandbox validation, fuller env isolation, and
the claims below corrected to match the code.)

## What "Omp-absent" means here

- No `~/.omp` tree is visible: `HOME` is an empty sandbox under
  `/data/administrator/w1-omp-absent` (a `/data` path, per estate law),
  created mode 700. The runner refuses a sandbox that is not an absolute
  path, that lies inside the real home or the repository tree, or that has
  a pre-planted symlink at a state root.
- No Omp binary is on `PATH` (`/usr/local/bin:/usr/bin:/bin` only; the
  repo's own `bun` is reached from `/usr/local/bin`, and the runner fails
  loudly if `bun` is not reachable on that PATH).
- Legacy selectors and credentials are cleared: every inherited `OMP_*` /
  `PI_*` variable is unset (the two deliberate `PI_*` overrides below are
  set after the sweep), `XDG_RUNTIME_DIR` is unset, and the named
  provider/cloud/VCS credential variables are unset.
- State-path overrides (`PI_CONFIG_DIR`, `PI_CODING_AGENT_DIR`) point inside
  the sandbox.
- XDG base directories point inside the sandbox under a deliberate sandbox
  layout (`$SANDBOX/xdg/{config,data,state,cache}`). The state module in
  `packages/utils/src/dirs.ts` is XDG-aware on Linux and resolves through
  them; code that instead resolves under `HOME` lands in the sandbox home.
  Isolation rests on HOME, the XDG variables and the overrides *all*
  pointing inside the sandbox, not on any single mechanism.

## Access watching

The runner derives the real home from the passwd entry of the invoking uid
(there is no environment override for it), then:

1. **Snapshots** the watched legacy roots — the real home's `~/.omp`,
   `~/.pi`, and the XDG-shaped omp locations (`~/.config/omp`,
   `~/.local/share/omp`, `~/.local/state/omp`, `~/.cache/omp`) — recording
   path, size, mtime and atime per file, **before** the run.
2. Runs the harness start checks (`--version`, `--smoke-test`, `--help`),
   capturing each exit code.
3. **Diffs** the snapshot after the run: any created, modified or
   atime-touched file is printed in full (no truncation).
4. Lists any path with an omp name created **inside** the sandbox (the
   legacy-naming leg — register B5).

The runner **exits non-zero** if any start check fails, if the real-home
watch diff is non-empty (isolation breach), or if the sandbox naming list
is non-empty (naming findings). Exit 0 therefore means exactly: harness
started, watch empty, no legacy-named artefacts created. Both lists are
printed verbatim in the run record either way.

## Known limitations (recorded honestly)

- This is environment isolation plus before/after watching, not a syscall
  sandbox. A process that deliberately opened an absolute legacy path
  outside the watched roots would not be caught; Wave 4's lifecycle proof
  is the place to strengthen this (e.g. a mount namespace) if the register
  still shows outside readers at that point.
- Atime is mount-dependent (relatime): a read may not move atime, so the
  read leg of the watch is best-effort. A file created, read and deleted
  entirely inside the run window leaves no trace for a post-hoc watch.
- On a shared host the real-home watch cannot attribute a change to this
  run versus a concurrent session (Wave 1 hit exactly this); run in a
  quiet window when attribution matters.

## Wave 1 start outcome

Recorded in the programme's `w1/BASELINE.md` and `w1/W1-RECORD.md`
(Continuum Harness Standalone programme folder, 2026-12-29).
