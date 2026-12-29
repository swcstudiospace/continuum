# W3 — Boot Connections (phase 15, Cosmo Core Integration)

Resumed lane record, 2026-12-30. The first W3 executor stopped at the
runtime execution-risk check on its fresh clone (see the scaffold
record's W3 stop section); the owner stamped the resumption on the
Decision card (widget-90c38476b869, 2026-12-30 08:52 AEDT) with the
sentence recorded verbatim in the scaffold record. This lane is that
resumption: same clone, same branch.

## Gates

- **Realm: PASS (this lane's own probe).** A designated session was
  already live at seat start (pgrep matched the
  `ssh-session --workspace /home/administrator/src/repos/superintelligence`
  hold pattern; another actor's hold — used, not released). Own probe
  verdict **pass**: labelled_mcp_probe host='muse-ssh'
  outcome='done' state='active', all 8 checks ok, probe-attributed
  tool calls 251→253, muse-ssh attached=131. Receipt:
  `superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w3-resumption.json`.
  (The stopped lane's PASS at 245→247 did not carry forward.)
- **Governor:** advisory PASS at phase start, lane
  `continuum-cosmo-core-integration-20261230-w3` (load1 213.32,
  build procs 83, window CLOSED, advisory mode passes); released at
  phase end.
- **Clone:** `/data/administrator/scratch/continuum-cosmo-core-w3`,
  branch `w3/boot-connections`, verified at the stopped lane's base:
  HEAD == origin/main == `a9e55c3e` (canonical re-verified unchanged
  at seat start). Built in this clone under the owner's stamp.

## Build (packages/continuum, TypeScript, zero loop statements)

`src/boot-connections.ts`, exported from `src/index.ts`. Adapted from
Cosmo's frozen-baseline `CosmoHost.Connections` pattern
(`connections.ex` + the four transports at Cosmo `14fe4039`):

- A fixed connection set in Cosmo's ADR order — **core, ultrathink,
  substrate, swarm** — resolved by name only from the set (no name is
  minted from input).
- `BootConnections.boot()` probes all four in parallel and records a
  per-connection entry `{name, at, result}`; `probe(name)` re-runs
  one connection's live read; `status()` / `last(name)` read the
  recorded entries. Each connection reaches the system's existing
  surface at its current admitted scope, exactly as the estate's
  connector for that system reaches it:
  - **Core** — exec `python3 omp-plugin/scripts/tool_registry.py
    --validate` in the gsd-pstack repo; the live read is
    `core_validate`.
  - **Ultrathink** — POST `tools/call ultrathink_sessions` to
    `https://127.0.0.1:8795/mcp` over mTLS (the `edge` identity),
    through a shell pipeline ported from Cosmo's
    `Connections.Ultrathink`: the connector key is read from
    `/etc/ultrathink/ultrathink.env` **inside the pipeline** (via
    `sudo -n`), validated as a single token of visible ASCII, and
    piped into curl's stdin as the `x-connector-key` header. The key
    never enters this process and is never an argument of any
    process.
  - **Substrate** — POST `tools/call planning_status` to
    `http://127.0.0.1:7410/mcp`, through the pipeline ported from
    Cosmo's `Connections.Substrate`: the `SUBSTRATE_TOKEN_MUSE`
    surface token is read from `/etc/substrate/substrate.env`
    in-pipeline, cut to the first element of its rotation pair, and
    piped into curl's stdin as the `Authorization: Bearer` header.
    **Recorded adaptation:** Cosmo's reference read predates the
    estate's anonymous-off flip (FR-21) and presented no token;
    production now refuses anonymous `tools/call`, so this
    connection presents the token for its read too — same surface,
    same scope, current auth.
  - **Swarm** — exec `python3 scripts/swarm_live.py --json` in the
    agent-swarm repo; the live read is `swarm_live`.
- Parsers are pure and fixture-tested (Cosmo's parse shapes):
  registry count from the validate line; session counts (structured
  content, with the SSE text form as fallback); planning checkout
  counts by view state; the swarm live view including its `source`
  and `stale_reason`.
- **Degradation leg:** a failed, refused or undecodable connection
  lands as `{ok: false, error}` in its own entry — boot never
  rejects on a connection's failure and no read is ever rerouted to
  another surface. The Harness starts with an honest map of what it
  can reach.
- Config (`bootConnectionsConfig`) follows Cosmo's shape: endpoints
  and credential file *paths* from `HARNESS_*` env, defaults the
  estate's Texas loopback surfaces; values are never logged,
  returned or recorded.
- Tests: `test/boot-connections.test.ts` (13 unit tests: parsers,
  config, fixed-set resolution, boot + both degradation shapes
  against fake transports) and
  `test/boot-connections.live.test.ts` (live proof, env-gated
  `HARNESS_BOOT_CONNECTIONS_LIVE=1` so CI skips).

**Scope note (coordination law):** the boot surface lands in
`packages/continuum`, the Cosmo-core package, as W2's data plane
did. Invoking it from the coding-agent's startup path touches the
sibling Session Provider programme's tree area (phase 14), which is
read-only to this programme and never worked concurrently — that
invocation is sequenced with W5/W7, not improvised here. The proof
below runs the boot routine as the first act of a fresh process,
which is the behaviour the startup path will call.

## Workflow proof (real Texas estate services, cold boot)

Live run 2026-12-29T22:01Z (2026-12-30 09:01 AEDT), from the built
code in this clone — `HARNESS_BOOT_CONNECTIONS_LIVE=1 bun test
test/boot-connections.live.test.ts`: **2 pass / 0 fail** (boot +
degradation leg), plus a receipt run of `boot()` printing the
recorded entries:

- **core — ok.** `core_validate`: registry valid, **79 tools**
  (`omp-plugin/registry/tools.json`).
- **ultrathink — ok.** `ultrathink_sessions`: **5** recent sessions,
  by status {invalid: 2, running: 1, planned: 2}; newest ids include
  `54fb6564-c036-4b94-aaf2-d8b5e2300b38` (this morning's EF2 live
  proof session) — the mTLS + connector-key pipeline answered from
  the real server (release `d20aee24e373-20261229T194616Z`).
- **substrate — ok.** `planning_status` answered over the
  authenticated MCP path: state `unavailable`, code
  `planning-dir-unavailable`, **68 checkouts (18 ok / 50
  unavailable)** — the server's own per-checkout planning view from
  its seat, carried as answered.
- **swarm — ok.** `swarm_live`: source **`stale`**, swarm state
  `idle`, all counts 0, `staleReason` = "FileNotFoundError: task
  store not found: /home/administrator/src/repos/agent-swarm/.swarm/tasks.db".
  The connection answers; the Task Store's absence is estate state
  under Swarm's owner-accepted on-demand model (no service runs;
  the store is created by the first recorded dispatch) — named in
  the summary, not hidden.
- **Degradation leg (live):** a second boot with `coreRepo` pointed
  at a nonexistent path completed with core's entry
  `{ok: false}` and the other three connections ok — boot resolves
  with an honest map.

Package suite after the build: **141 pass / 3 skip / 0 fail**
(baseline 128 pass / 1 skip at W2; +13 unit tests, +2 env-gated live
tests). Typecheck clean (30 files). Loop gate: **0** loops
repo-wide. oxlint/oxfmt SIGILL on the Texas host CPU (Xeon E5 v2,
no AVX2 — the standing W2 condition); formatting follows the repo
style and is verified by CI's Lint leg.

## Outcome

W3 complete on merge of this PR; W4 not started by this seat.
