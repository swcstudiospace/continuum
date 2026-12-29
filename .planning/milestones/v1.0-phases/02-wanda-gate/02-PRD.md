# Phase 02 PRD: Wanda: the base-AI tool gate in omp

**Wave:** W2 · **Requirements:** WND-01

## Goal

Every tool call (main agent, subagents, tool commands, MCP) passes Wanda once: effect classes, allow/ask/deny rules, plan mode, closed tool surface, args-bound receipts. Defaults change nothing.

## Design

```ts
type Effect = "read" | "write" | "execute" | "external";
type Decision = "allow" | "ask" | "deny";
// settings: continuum.rules (tool | "*" -> Decision), continuum.plan, continuum.tools (closed surface), continuum.record
// "ask" reuses omp's approval broker / ACP; "deny" blocks with a reason
```

## Acceptance

- [ ] Given a deny rule, when the tool is called, then it is blocked with the rule named
- [ ] Given continuum.plan, when a write tool is called, then it is blocked
- [ ] Given default settings, then behaviour is unchanged and no session entry is added

## Verification

```sh
bun --cwd=packages/continuum run test
(cd packages/coding-agent && bun test test/continuum/)
```

## Plans

- 02-01: Effect classes and policy rules
- 02-02: Gate at ExtensionToolWrapper and speculation host
- 02-03: Settings and receipts
