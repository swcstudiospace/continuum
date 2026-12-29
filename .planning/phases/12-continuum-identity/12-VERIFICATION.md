# Phase 12 verification (2026-12-28)

| # | Criterion | Result |
| - | --------- | ------ |
| 1 | CLI help, welcome, splash, wizard and tips say Continuum | pass: `--help`/`--version`, PTY screenshots of welcome, setup splash and wizard |
| 2 | No omp π mark or pink→violet→cyan in first-party surfaces | pass: grep for the old marks and hexes |
| 3 | `--license` prints AGPL-3.0, upstream MIT and third-party notices | pass |
| 4 | `cargo deny check licenses sources` | pass (cargo-deny 0.20.2) |
| 5 | `omp://` docs carry no banner markup | pass: 138 embedded docs, none |
| 6 | Loop gate, type check, lint, format, setting defaults | pass |

Also: brand generator is idempotent; site builds and prerenders; docs links and anchors resolve.

## Tests

Full local TypeScript run (`bun run test:ts` equivalent): stale assertions from the rebrand were updated and their files pass.
Still failing, outside this phase's changes (only strings differ in those paths): mcp-session-tool-views, sdk-postmortem-process,
eval/file-changes, commit-selective-shell, executable-fallback, restart-supervisor, thread/executor-routing, copy-selector (slow),
snapcompact renderability (and the handoff/inline/reader tests that use it), ai google-interactions throttle, rpc-wire/generated
(hand loop-free `wire.rs`; the loop-removal session is fixing the emitter). Browser tests cannot launch Chrome on this host.
