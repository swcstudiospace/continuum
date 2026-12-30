# Phase 23: Code quality and graph engineering hardening

## Goal

Make the Continuum kernel and TUI helpers production-grade: fix the ledger/engine concurrency race, sanitize raw renderer text, guard late tool failures, and remove repository-rule violations.

## Waves

| Wave | Work | Plane |
| --- | --- | --- |
| 4 | Engine per-node serialization, ledger/flow hardening, Cosmo constants and timeout guard, concurrency test | CONTINUUM-83 |
| 4 | Tool-call late-fail guard, `styledLines` sanitization, `ReturnType<>` removal, comment fixes | CONTINUUM-84 |
| 4 | Loop-free gate and graph machine verification | CONTINUUM-85 |

## Decisions

- **Concurrency:** `ContinuumEngine` serializes `propose` and `dispatch` per `nodeId` with a promise chain, so concurrent calls observe one another's commits while reads stay lock-free. `Ledger.appendTransition` keeps its idempotent `(node_id, seq)` semantics. New deterministic gate-based test proves no duplicate rows and no replay mismatch.
- **Flow:** consumer creation ignores only duplicate-consumer errors (auth/config/stream errors propagate); `consume` checks `maxMessages` before pulling another message.
- **Sanitization:** `styledLines` routes text through `displayLines` from `@swcstudio/continuum-tui/text/sanitize`; tabs and control sequences can no longer punch holes in tool cards.
- **Late failure:** `ContinuumToolCall.fail()` no-ops after `held` and `landed`, so a late throw cannot mask the original error with an invalid machine transition.
- **Rules:** no `ReturnType<>`, no `private` members in the touched Continuum classes, no inline imports added, no loops. XState machine/engine replay semantics unchanged.

## Verification

- `bun --cwd=packages/continuum run test`
- `bun --cwd=packages/continuum run check:types`
- `bun --cwd=packages/coding-agent run check:types`, `bun --cwd=packages/tui run check:types`
- `bun test packages/coding-agent/test/ui/tools/yield.test.ts`
- `bun scripts/continuum/check-no-loops.ts`
