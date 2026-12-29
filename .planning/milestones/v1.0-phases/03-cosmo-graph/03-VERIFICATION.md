---
phase: 03-cosmo-graph
status: passed
verified: 2026-12-29
---
# Phase 3 verification

Method: read the code and tests on local main; no test suite or type check was run here.

| # | Criterion | Result | Evidence |
|---|-----------|--------|----------|
| 1 | An allowed call records proposed→active→landed with its receipt | pass | `openToolCall` (`packages/coding-agent/src/continuum/tool-call.ts`) opens node `call:<toolCallId>` and records `ACTIVATE`; `settle` records `LAND` with a receipt (decision, effect, argument and result SHA-256, approval). `ExtensionToolWrapper.execute` calls it around the gated call, and `sdk.ts` wraps the tool registry in that class. Test: `packages/coding-agent/test/continuum/tool-gate.test.ts`, "records an allowed call as proposed, active, landed with a receipt". An approved gate (`GATE`, `GATE_APPROVE`, `LAND`) is covered by "asks through omp's approval prompt, even in yolo, on every call". |
| 2 | A denied call ends held with the reason | pass | A rule or policy denial throws in `#execute`; `fail` records `BLOCK` with the sanitized error message. A refused approval records `GATE_REJECT` with `denied by <who>` (`answer`). Both lead to `held` in `packages/continuum/src/machine.ts`. Tests in `tool-gate.test.ts`: "blocks a denied call with a reason and holds its node", "keeps a rejected call from running", "holds a call the ACP client rejects"; "masks secrets in the recorded reason of a failed call" asserts the reason stored on a `BLOCK` record. |
| 3 | Projection is pure: same records, same graph | pass | `projectGraph` (`packages/continuum/src/cosmo/projection.ts`) reads only its argument, builds local maps, applies records in order and each record id once; it uses no clock, randomness or I/O. Test: `packages/continuum/test/cosmo.test.ts`, "projects the latest phase and merged data per node, applying each record once" (exact expected graph, with a repeated record). |

Design items in the PRD:

- Record ids `${graph}/${node}/${event}/${ordinal}`: `CosmoNode.advance` in `cosmo.ts`; test "records deterministic ids that survive serialization". Ids stay unique across a resume: "never reuses a node id, also across a resume".
- `LAND` needs a receipt or other evidence: `step` in `machine.ts`; test "refuses to land without evidence and records nothing for it".
- Plan 03-02, session journal and `/continuum`: `continuum/journal.ts` stores records as `continuum.transition` custom entries; `continuum/command.ts` prints the projected graph and is registered in `slash-commands/builtin-registry.ts`. The command's output is exercised by "keeps terminal control sequences out of recorded and printed reasons".

Limits (integration check): `/continuum` shows the current session's graph only, so a subagent's calls are in its own session and not under the parent's `task` node. A call an extension blocks while its arguments are prepared (`packages/agent/src/agent-loop.ts`) never reaches the gate and gets no node.

## Requirements
| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| CSM-01 | Each tool call is a continuum node whose transitions are recorded with deterministic ids and projected to a graph on top of Wanda; `/continuum` shows it. | passed | Criteria 1-3 and the design items above. Wanda's verdict is taken in `ContinuumToolCall.judge` and recorded on the node. Recording is controlled by the `continuum.record` setting (default off); `/continuum` says to enable it when nothing is recorded. |
