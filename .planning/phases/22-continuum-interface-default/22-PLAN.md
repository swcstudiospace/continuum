# Phase 22: Continuum interface on by default

## Goal

Fresh installs open Continuum's own terminal interface by default — the phase panel, phase-tagged tool cards, phase-colored input rail and phase-led status line — while streaming output stays identical to the inherited renderer.

## Waves

| Wave | Work | Plane |
| --- | --- | --- |
| 4 | Flip `continuum.interface` default to `true` and add the `DEFAULT_CHANGES` prompt copy | CONTINUUM-80 |
| 4 | Startup prepaint and setup wizard follow the effective default shape | CONTINUUM-81 |
| 4 | Changelog, README, welcome tips and site docs state the new default | CONTINUUM-82 |

## Decisions

- **HITL decision, default applied:** the owner's phase-21 acceptance finishes the interface; the default answer is *on*. Users who explicitly set `continuum.interface: false` keep the inherited box and bar, and are asked once about the new default.
- An explicit `composer.shape` or `statusLine.preset` always wins, even when equal to the old default.
- Startup prepaint defaults to the `continuum` shape (`STARTUP_DEFAULTS`), eliminating the one-time band flash; the setup wizard lists `continuum` first and reads the effective shape so confirming the wizard cannot silently pin `band`.
- Recording remains coupled to the interface: an interface that is on records transitions for the phase graph; `continuum.record` still records on its own. The copy says so.
- The inherited streaming renderer (assistant text, thinking blocks, working row) is unchanged.

## Verification

- `bun test packages/coding-agent/test/continuum/appearance.test.ts packages/coding-agent/test/continuum/tool-gate.test.ts`
- `bun test --timeout 60000 packages/coding-agent/test/startup-composer.test.ts`
- `bun test packages/coding-agent/test/setup-wizard.test.ts`
- `bun test packages/coding-agent/test/extensions-runner.test.ts`
- `bun run --cwd=packages/coding-agent check:types`, `check:defaults`
- `bun scripts/continuum/check-no-loops.ts`
