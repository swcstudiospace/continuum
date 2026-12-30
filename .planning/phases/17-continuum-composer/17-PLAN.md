# Phase 17: Continuum input box and status line (Plane CONTINUUM-53, wave 3)

## Goal

With `continuum.interface` on, the input box and the status line are
Continuum's own and follow the session's phase. Off by default, with the rest
of the interface.

## Waves

| Wave | Plane | Work |
|---|---|---|
| 3 | CONTINUUM-74 | Composer shape `continuum`: a rail in the phase color under one rule |
| 3 | CONTINUUM-75 | Status segment `phase` and preset `continuum` |

## Decisions

- Precedence: a shape or preset the user configured wins, even when it equals
  the default. The interface only replaces the defaults.
- The session's phase: an open prompt or gated call, then running, then
  proposed, then held when the call that finished last was held; otherwise
  ready.
- The rule does not name the phase. The phase panel counts it just above and
  the status line names it just below; a third copy would be noise.
- Terminal only. Tern's native composer is unchanged.

## Verification

- `packages/coding-agent/test/continuum/appearance.test.ts`
- `packages/coding-agent/test/continuum/phase-board.test.ts`
- `packages/coding-agent/test/continuum/interface-screen.test.ts`
- `packages/coding-agent/test/ui/composer/composer.test.ts`
- `packages/coding-agent/test/ui/status/status-line.test.ts`
- `bun run check:types`, oxlint, oxfmt, the loop gate
