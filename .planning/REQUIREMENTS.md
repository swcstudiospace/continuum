# Requirements

- [ ] **CNT-01, CNT-02**: A shared, loop-free control-flow kernel every package can use, a codemod that rewrites upstream loops after each merge, and a gate so no loop comes back. (Phase 1)
- [ ] **WND-01**: Every tool call (main agent, subagents, tool commands, MCP) passes Wanda once: effect classes, allow/ask/deny rules, plan mode, closed tool surface, args-bound receipts. Defaults change nothing. (Phase 2)
- [ ] **CSM-01**: Each tool call is a continuum node whose transitions are recorded with deterministic ids and projected to a graph on top of Wanda; `/continuum` shows it. (Phase 3)
- [ ] **UI-01**: A Continuum lemniscate mark that moves (a pulse travels the path), a continuum wordmark, brand glyph ∞ and a `continuum` bin beside `omp`. (Phase 4)
- [ ] **CNT-03**: `packages/agent` has no loop statement: the turn loop is a `drive` phase machine over one explicit state; event order, abort, pause, steering and follow-up semantics are unchanged. (Phase 5)
- [ ] **CNT-04**: utils, ai, catalog, omptype, mnemopi, snapcompact, wire have no loop statement; streaming readers are state machines with constant memory. (Phase 6)
- [ ] **CNT-05**: packages/coding-agent/src has no loop statement, including in-page browser scripts and eval preludes. (Phase 7)
- [ ] **CNT-06**: tui, stats, collab-web, browser-relay, metaharness, natives loader and scripts have no loop statement; rendering stays allocation-light. (Phase 8)
- [ ] **CNT-07**: First-party crates have no `for`/`while`/`loop`; vendored crates keep upstream code. (Phase 9)
- [ ] **CNT-08**: Eval preludes and worker scripts have no loop statement; behaviour unchanged. (Phase 10)
- [ ] **QA-01**: Performance on hot paths is measured against the pre-Continuum base, deep-recursion limits are tested, and the upstream merge procedure is documented and exercised. (Phase 11)
