# Phase 16: The Continuum interface (Plane CONTINUUM-53)

## Goal

The terminal shows each tool call's continuum phase (proposed, active, gated,
held, landed), and a gated call is answered where its phase is shown. Behind
`continuum.interface`, off by default, until the owner accepts it.

## Waves

| Wave | Plane | Work |
|---|---|---|
| 1 | CONTINUUM-70 | Live phase board over the session's Cosmo graph (`src/continuum/board.ts`) |
| 1 | CONTINUUM-71 | Phase panel docked against the composer (`src/ui/dock/phases.tsx`) |
| 2 | CONTINUUM-72 | The panel marks the call the open approval prompt answers |
| 2 | CONTINUUM-73 | Phase badge (native) and tag (terminal) on tool cards |

## Decisions

- The approval prompt itself is unchanged: its arming delay, keys, timeout and
  strict mode stay as they are. The panel sits directly above it and points at
  the call, so no second approval path exists.
- The default `continuum` and `continuum-light` themes already are
  Continuum's own palette. Phases use their accent, warning, error, success and
  dim colors; no second theme is added.
- The composer shape and status line are unchanged in this phase. The panel
  header carries the phase counts.

## Verification

- `packages/coding-agent/test/continuum/phase-board.test.ts`
- `packages/coding-agent/test/ui/dock/phases.test.tsx` (snapshots)
- `bun run check:types`, oxlint, oxfmt, the loop gate
