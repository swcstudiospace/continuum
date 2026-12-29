---
phase: 02-wanda-gate
status: passed
verified: 2026-12-29
---
# Phase 2 verification

The PRD acceptance list is the same three items as the ROADMAP success criteria. Paths are under `packages/coding-agent/` unless stated. Checked by reading code and tests; no suite was run here.

| # | Criterion | Result | Evidence |
|---|-----------|--------|----------|
| 1 | Given a deny rule, when the tool is called, then it is blocked with the rule named | pass | `packages/continuum/src/wanda/policy.ts` `decide` returns `the rule for "<key>" denies "<tool>"`; `src/extensibility/extensions/wrapper.ts` throws it as `blocked by Wanda` before `tool.execute`. Test: `test/continuum/tool-gate.test.ts` "blocks a denied call with a reason and holds its node" (asserts the named rule and that `execute` did not run); `packages/continuum/test/wanda.test.ts` "prefers a tool's own rule over the wildcard". |
| 2 | Given continuum.plan, when a write tool is called, then it is blocked | pass | `decide` denies every non-`read` effect under `plan`, and an `allow` rule does not override it. Tests: `tool-gate.test.ts` "blocks a write tool in plan mode and runs a read tool", "treats an MCP tool as external in plan mode unless its server declares it read-only"; `wanda.test.ts` "blocks every non-read effect in plan mode, whatever the rules allow". |
| 3 | Given default settings, then behaviour is unchanged and no session entry is added | pass | Defaults are `{}` rules, `plan` false, `tools` empty, `record` false (`src/continuum/settings.ts`). `openToolCall` (`src/continuum/tool-call.ts`) then returns `undefined` and the wrapper dispatches without judging or recording; `wandaPolicy` returns `undefined`, so the speculation host allows as far as Wanda is concerned. Test: `tool-gate.test.ts` "leaves the session untouched under default settings" (runs once, no prompt, `getEntries()` empty). |

## Notes

- **Closed after this report:** Cursor's native `delete` frame and `read_mcp_resource` with `download_path` wrote files without a registry tool, so Wanda did not judge them (integration check, `src/cursor.ts`). Both now pass the write policy and Wanda (`ask` refuses, as this channel cannot prompt) through `gateDirectMutation`, and Cosmo records them. Test: `tool-gate.test.ts` "gates and records the Cursor frames that write files without a registry tool". PR #24.
- **By design:** `eval` is judged as one `execute` call. Its `sh()`, `write()` and `agent()` helpers and the `browser`/`computer` preludes are not judged again, as with `tools.approval`: a cell can do the same with plain Python or JavaScript, so a per-tool rule could not confine it. To stop a session from executing anything, deny `eval` (and `bash`) or use `continuum.plan`. `tool.<name>()` calls made from a cell are tool calls and are judged.

## Requirements
| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| WND-01 | Every tool call (main agent, subagents, tool commands, MCP) passes Wanda once: effect classes, allow/ask/deny rules, plan mode, closed tool surface, args-bound receipts. Defaults change nothing. | passed | Coverage (code reading): the gate is in `ExtensionToolWrapper.execute`; `src/sdk.ts` always builds the runner and wraps the whole tool registry, plus later-added goal, settings-gated, advisor, side-turn and live tools; `src/session/session-tools.ts` wraps tools registered later, MCP included; `src/cursor-bridge-tools.ts` wraps its own tools. Subagents are sessions built the same way, and `createSubagentSettings` (`src/task/executor.ts`) reads other settings through to the parent. Tool commands and the eval bridge resolve from that wrapped registry (`src/tools/tool-commands.ts`, `src/eval/js/tool-bridge.ts`). Early (speculative) launches are refused unless Wanda allows (`src/speculation/host.ts`). Effects: `wanda/effects.ts` (MCP is `external` unless read-only). Ask: `tool-gate.test.ts` "asks through omp's approval prompt, even in yolo, on every call", "asks even when ACP already approved the same arguments", "asks although always-ask-cached already remembers the target", "never offers an ACP session grant for a Wanda ask". Closed surface: "denies a tool outside the closed surface"; `wanda.test.ts` "denies an unknown MCP tool on a closed surface, even with a wildcard allow". Receipts: `wanda/receipt.ts`, written to the session when `continuum.record` is on; "records an allowed call as proposed, active, landed with a receipt" checks the argument and result digests. |
