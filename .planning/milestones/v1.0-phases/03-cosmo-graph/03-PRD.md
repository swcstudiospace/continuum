# Phase 03 PRD: Cosmo: Graph Phase Continuum over tool calls

**Wave:** W2 · **Requirements:** CSM-01

## Goal

Each tool call is a continuum node whose transitions are recorded with deterministic ids and projected to a graph on top of Wanda; `/continuum` shows it.

## Design

```ts
// record id: `${graph}/${node}/${event}/${ordinal}`; node `call:<toolCallId>`
proposed -ACTIVATE-> active -GATE-> gated -GATE_APPROVE-> active -LAND(receipt)-> landed
                                      \-GATE_REJECT-> held
```

## Acceptance

- [ ] An allowed call records proposed→active→landed with its receipt
- [ ] A denied call ends held with the reason
- [ ] Projection is pure: same records, same graph

## Verification

```sh
(cd packages/continuum && bun test test/cosmo.test.ts)
(cd packages/coding-agent && bun test test/continuum/)
```

## Plans

- 03-01: Transition records and projection
- 03-02: Session journal and /continuum command
