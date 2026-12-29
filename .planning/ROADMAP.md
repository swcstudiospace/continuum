# Roadmap: Continuum

## Overview

Continuum is omp with loop-driven control flow replaced by continuum transitions, Wanda wired in as the base AI, Cosmo's Graph Phase Continuum on top, and its own CLI mark. Upstream: can1357/oh-my-pi.

## Milestones

- 🚧 **v1.0 Continuum** - Phases 1-11

## Waves

Phases in one wave run in parallel; a wave starts when the waves before it are merged.

| Wave | Phases |
| ---- | ------ |
| W1 | 01-continuum-kernel |
| W2 | 02-wanda-gate, 03-cosmo-graph, 04-continuum-mark |
| W3 | 05-agent-loop |
| W4 | 06-libraries, 07-coding-agent, 08-ui-tooling |
| W5 | 09-rust, 10-python |
| W6 | 11-hardening |
| Identity | 12-continuum-identity (independent of the loop waves) |

## Phases

- [ ] **Phase 1: Continuum kernel, loop gate and codemod** - A shared, loop-free control-flow kernel every package can use, a codemod that rewrites upstream loops after each merge, and a gate so no loop comes back.
- [ ] **Phase 2: Wanda: the base-AI tool gate in omp** - Every tool call (main agent, subagents, tool commands, MCP) passes Wanda once: effect classes, allow/ask/deny rules, plan mode, closed tool surface, args-bound receipts. Defaults change nothing.
- [ ] **Phase 3: Cosmo: Graph Phase Continuum over tool calls** - Each tool call is a continuum node whose transitions are recorded with deterministic ids and projected to a graph on top of Wanda; `/continuum` shows it.
- [ ] **Phase 4: Continuum CLI mark and animation** - A Continuum lemniscate mark that moves (a pulse travels the path), a continuum wordmark, brand glyph ∞ and a `continuum` bin beside `omp`.
- [ ] **Phase 5: Agent turn loop as a continuum** - `packages/agent` has no loop statement: the turn loop is a `drive` phase machine over one explicit state; event order, abort, pause, steering and follow-up semantics are unchanged.
- [ ] **Phase 6: Libraries loop-free** - utils, ai, catalog, omptype, mnemopi, snapcompact, wire have no loop statement; streaming readers are state machines with constant memory.
- [ ] **Phase 7: Coding agent loop-free** - packages/coding-agent/src has no loop statement, including in-page browser scripts and eval preludes.
- [ ] **Phase 8: TUI, web and tooling loop-free** - tui, stats, collab-web, browser-relay, metaharness, natives loader and scripts have no loop statement; rendering stays allocation-light.
- [ ] **Phase 9: Rust crates loop-free** - First-party crates have no `for`/`while`/`loop`; vendored crates keep upstream code.
- [ ] **Phase 10: Python preludes and workers loop-free** - Eval preludes and worker scripts have no loop statement; behaviour unchanged.
- [ ] **Phase 11: Hardening: performance, depth and upstream merge** - Performance on hot paths is measured against the pre-Continuum base, deep-recursion limits are tested, and the upstream merge procedure is documented and exercised.
- [x] **Phase 12: Continuum identity and AGPL-3.0** - Own brand and TUI visuals, Continuum documentation, AGPL-3.0-only with upstream notices kept.

## Phase Details

### Phase 1: Continuum kernel, loop gate and codemod

**Goal**: A shared, loop-free control-flow kernel every package can use, a codemod that rewrites upstream loops after each merge, and a gate so no loop comes back.
**Depends on**: Nothing
**Requirements**: CNT-01, CNT-02
**Wave**: W1
**Success Criteria** (what must be TRUE):

1. Kernel stacks stay bounded on JSC and V8 (3M sync steps, 100k async steps)
2. `bun scripts/continuum/codemod.ts` rewrites every supported loop shape without changing behaviour
3. `bun scripts/continuum/check-no-loops.ts` fails a change that adds a loop and names file:line
**PRD**: `.planning/phases/01-continuum-kernel/01-PRD.md`

### Phase 2: Wanda: the base-AI tool gate in omp

**Goal**: Every tool call (main agent, subagents, tool commands, MCP) passes Wanda once: effect classes, allow/ask/deny rules, plan mode, closed tool surface, args-bound receipts. Defaults change nothing.
**Depends on**: Wave 1
**Requirements**: WND-01
**Wave**: W2
**Success Criteria** (what must be TRUE):

1. Given a deny rule, when the tool is called, then it is blocked with the rule named
2. Given continuum.plan, when a write tool is called, then it is blocked
3. Given default settings, then behaviour is unchanged and no session entry is added
**PRD**: `.planning/phases/02-wanda-gate/02-PRD.md`

### Phase 3: Cosmo: Graph Phase Continuum over tool calls

**Goal**: Each tool call is a continuum node whose transitions are recorded with deterministic ids and projected to a graph on top of Wanda; `/continuum` shows it.
**Depends on**: Wave 1
**Requirements**: CSM-01
**Wave**: W2
**Success Criteria** (what must be TRUE):

1. An allowed call records proposed→active→landed with its receipt
2. A denied call ends held with the reason
3. Projection is pure: same records, same graph
**PRD**: `.planning/phases/03-cosmo-graph/03-PRD.md`

### Phase 4: Continuum CLI mark and animation

**Goal**: A Continuum lemniscate mark that moves (a pulse travels the path), a continuum wordmark, brand glyph ∞ and a `continuum` bin beside `omp`.
**Depends on**: Wave 1
**Requirements**: UI-01
**Wave**: W2
**Success Criteria** (what must be TRUE):

1. Welcome, splash, setup wizard, status line and title show the Continuum brand
2. Intro animates and settles; reduce-motion shows the resting frame
3. Native terminals receive the mark as an image blob
**PRD**: `.planning/phases/04-continuum-mark/04-PRD.md`

### Phase 5: Agent turn loop as a continuum

**Goal**: `packages/agent` has no loop statement: the turn loop is a `drive` phase machine over one explicit state; event order, abort, pause, steering and follow-up semantics are unchanged.
**Depends on**: Wave 2
**Requirements**: CNT-03
**Wave**: W3
**Success Criteria** (what must be TRUE):

1. AST loop count in packages/agent/src is 0
2. All agent tests pass unchanged
**PRD**: `.planning/phases/05-agent-loop/05-PRD.md`

### Phase 6: Libraries loop-free

**Goal**: utils, ai, catalog, omptype, mnemopi, snapcompact, wire have no loop statement; streaming readers are state machines with constant memory.
**Depends on**: Wave 3
**Requirements**: CNT-04
**Wave**: W4
**Success Criteria** (what must be TRUE):

1. No loop statement in the listed packages (gate)
2. Package tests pass; lexer linear-time tests pass
**PRD**: `.planning/phases/06-libraries/06-PRD.md`

### Phase 7: Coding agent loop-free

**Goal**: packages/coding-agent/src has no loop statement, including in-page browser scripts and eval preludes.
**Depends on**: Wave 3
**Requirements**: CNT-05
**Wave**: W4
**Success Criteria** (what must be TRUE):

1. No loop statement in packages/coding-agent (gate)
2. coding-agent test buckets pass in CI
**PRD**: `.planning/phases/07-coding-agent/07-PRD.md`

### Phase 8: TUI, web and tooling loop-free

**Goal**: tui, stats, collab-web, browser-relay, metaharness, natives loader and scripts have no loop statement; rendering stays allocation-light.
**Depends on**: Wave 3
**Requirements**: CNT-06
**Wave**: W4
**Success Criteria** (what must be TRUE):

1. No loop statement (gate)
2. tui tests pass
**PRD**: `.planning/phases/08-ui-tooling/08-PRD.md`

### Phase 9: Rust crates loop-free

**Goal**: First-party crates have no `for`/`while`/`loop`; vendored crates keep upstream code.
**Depends on**: Wave 4
**Requirements**: CNT-07
**Wave**: W5
**Success Criteria** (what must be TRUE):

1. Gate reports 0 Rust loops for converted crates
2. bun run test:rs passes; native addon smoke passes
**PRD**: `.planning/phases/09-rust/09-PRD.md`

### Phase 10: Python preludes and workers loop-free

**Goal**: Eval preludes and worker scripts have no loop statement; behaviour unchanged.
**Depends on**: Wave 4
**Requirements**: CNT-08
**Wave**: W5
**Success Criteria** (what must be TRUE):

1. Gate reports 0 Python loops
2. eval/prelude tests pass
**PRD**: `.planning/phases/10-python/10-PRD.md`

### Phase 11: Hardening: performance, depth and upstream merge

**Goal**: Performance on hot paths is measured against the pre-Continuum base, deep-recursion limits are tested, and the upstream merge procedure is documented and exercised.
**Depends on**: Wave 5
**Requirements**: QA-01
**Wave**: W6
**Success Criteria** (what must be TRUE):

1. tui bench and utils benches within 20% of base, or the regression is recorded
2. Nested walks reach at least 5,000 levels
3. Upstream merge procedure documented
**PRD**: `.planning/phases/11-hardening/11-PRD.md`

### Phase 12: Continuum identity and AGPL-3.0

**Goal**: Continuum looks, reads and is licensed as its own harness: own brand assets and TUI visuals, Continuum docs, AGPL-3.0-only with upstream notices kept.
**Depends on**: Phase 4
**Requirements**: IDN-01, IDN-02, IDN-03, LIC-01
**Success Criteria** (what must be TRUE):

1. See the PRD acceptance criteria
**PRD**: `.planning/phases/12-continuum-identity/12-PRD.md`

