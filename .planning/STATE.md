---
gsd_state_version: '1.0'
milestone: v1.0
milestone_name: Continuum
status: executing
---

# Project State

See: .planning/PROJECT.md

## Current Position

Phase: 1 of 11
Status: waves 1-4 implemented in the working tree, being verified and shipped as PRs

## Forensic baseline (upstream e9a492a637)

- TypeScript/JavaScript: ~17,000 loop statements in first-party source
- Rust: ~9,300 in first-party crates; Python: ~400
- Agent turn loop: packages/agent/src/agent-loop.ts (outer follow-up loop around the tool loop)
- Tool dispatch chokepoint: ExtensionToolWrapper (extensibility/extensions/wrapper.ts)

## Accumulated Context

- Phase 12 (identity, AGPL-3.0) is implemented and verified in the working tree, not committed: see `phases/12-continuum-identity/12-VERIFICATION.md`.
- Iterator helpers in Bun 1.5.0 are ~40x slower than for-of; the kernel uses native array methods and site-local recursion.
- JavaScriptCore runs proper tail calls; V8 does not, so walks cap recursion depth.
- oxlint/oxfmt need AVX2; on hosts without it run them under `qemu-x86_64 -cpu max`.
