# Phase 14 — Probes + Baseline (PR-1 Discovery)

Run 2026-12-30 (AEDT) by the W1 discovery seat. Gates: Realm fresh PASS for
`/home/administrator/src/repos/superintelligence` — receipt
`~/workspace/programmes/sota-realm-bound/evidence/superintelligence-binding-receipt-2026-12-30-w1-discovery.json`
(verdict `pass`; probe-attributed muse-ssh tool calls 203 → 205;
muse-ssh attached=104). Texas governor: advisory mode, acquire PASS logged
for lane `continuum-harness-claude-session-provider-w1` (load1 176.0,
build_procs 71 at acquire — window closed, advisory pass only). Repo state:
canonical and scratch clone both at `origin/main` `cfb955dd52`.

## Probe (a) — Space reachability from the Harness host context

**Question:** how could Harness code running on Texas call the agent-tasks
Space's `createtask` action, and does the action list return including it?

**Outcome: NO concrete call path exists from the Texas host context. This is
a programme-level finding (14-PLAN: reachability failure stops at an owner
Decision — no workaround transport is invented here).**

Evidence:

1. The Space's actions are defined in the Space's server code —
   `~/workspace/ts-spaces/agent-tasks/server/src/actions.ts`, symbol
   `Actions`: `createTask: defineAction({...})` exists, alongside
   `listTasks`, `getTask`, `logUpdate`, `addWave`, `setTaskStatus`, etc.
   (the agent-facing lowercase spellings `createtask` / `logupdate` are the
   platform's invocation names for these). So the action **exists**; the
   question is purely transport.
2. Those actions are invocable only through the Muse platform's artifact
   runtime (the agent seat's artifact tools). There is **no HTTP listener,
   CLI, socket, or file protocol** for them: the VM's listening sockets at
   probe time were the bridge (`127.0.0.1:18743`) and the Tailscale socat
   tunnels (18222/14222/18000) only; the Space worker process
   (`/opt/hatch/skills/spaces/ts-runtime/dist/worker.js`) exposes no
   documented or discoverable endpoint. The estate's own sync tooling
   confirms the shape: `~/workspace/agent-tasks-sync/` scripts work on
   files, outbox intents and a board export — the commissioning **agent**
   makes the `createtask` call, scripts never do
   (REALTIME-CONTRACT.md: "The §5 fast path depends on the commissioning
   agent's `createtask` call").
3. From Texas specifically: the repo contains no Space client (grep for
   `agent-tasks` / `createtask` over `packages/coding-agent/src` finds only
   unrelated `createTaskWidget*` symbols), and Texas has no route to the
   VM's Space runtime. Even the VM-local bridge is loopback-only from
   Texas's point of view — 5 timed attempts from Texas to the Muse VM's
   tailnet address, port 18743, path /health all returned HTTP `000`
   (connection failure) in 155.2–233.5 ms (samples §3). A fortiori there is
   no Texas → Space path, since the Space has no network surface at all.
4. From this seat: the artifact action-invocation surface is not available
   to this subagent seat (the loaded artifact namespace exposes no invoke
   action), so even the agent-side read (`listTasks`) could not be
   exercised from here; Space task 161 / task 65 state was read from the
   sync record (`board-export.json`) instead. The coordinator's main seat
   retains the agent-side surface.

**Design consequence (for the coordinator / owner Decision):** PR-2's
CREATE_SPACE_TASK stage cannot call the Space from Harness code on Texas
as the estate stands. The branches are: (i) an owner-approved transport
between Texas and the Muse platform's Space surface, (ii) the Harness
emitting a durable creation intent that a Muse-side agent/bridge drains
(the estate's existing outbox pattern — cf. `agent-tasks-sync` outbox
intents and the kanbanos-bridge store-and-forward design), or (iii) moving
the creation call to a component that runs where the Space surface is
reachable. This record takes no branch; per the commission, no transport
was invented.

## Probe (b) — Second-frontend isolation

**Outcome: live probe DEFERRED (by design of this PR); evidence recorded.**

Evidence:

- The apparatus's frontend identity is the token principal, and the set is
  closed: `kanbanos`, `operator`, `claude-seat`
  (`provider.py` `_scopes()`; `auth.py` `principal_for`). A second frontend
  cannot be added by configuration — it requires a code change to the
  bridge (new token/principal + scope + dispatch permission), after which
  `caller` separates its dispatches cleanly (see 14-APPARATUS.md §4–5).
- Under the existing `kanbanos` principal, a throwaway Continuum dispatch
  would enter the **same live QUEUED pool** that production seats claim
  from (link state UP at probe time; health READY; seat contract ok).
  Creating one is not a harmless read: a live seat could claim and execute
  it, consuming app-pool session capacity and producing real work product.
  That is precisely the production disturbance this probe was told not to
  risk, so no dispatch was created.
- Headroom evidence (harmless reads): `GET /provider` bounds —
  `max_in_flight: 2147483647`, `max_per_hour: 2147483647`, kill switch
  `run/DISPATCH.PAUSED` not engaged; `GET /health` — `health: "READY"`,
  plane jetstream+databend true, link `UP`. Nothing in the apparatus's
  state prevents a second frontend once the principal exists; the blocker
  is identity provisioning, not capacity.
- Cosmo's own live session surface is separate from this bridge: the Cosmo
  host runs on Texas (`cosmo-host.service`), and no evidence was found of
  Cosmo sessions being claimed through this VM bridge's queue. The
  isolation question that matters for W4 is therefore bridge-internal
  (principal separation), not Cosmo-host interference.

**Deferred live probe, for W2/W4:** after a `continuum` principal exists
(or with the owner's explicit go to use `kanbanos` + a distinguishing
`board_ref`), provision one throwaway dispatch and verify: it claims and
completes (or is refused, recorded), and pre-existing QUEUED/claimed
dispatches are untouched.

## Probe (c) — Baseline

### Existing provider tests (green baseline)

Repo provider test command (package script, `packages/ai/package.json`):
`bun test --parallel` (whole ai package). The provider-focused subset run
for this baseline, from the canonical checkout at `cfb955dd52`:

```
cd packages/ai && bun test test/api-registry.test.ts test/devin-usage.test.ts test/devin-trailer-evidence.test.ts test/stream.test.ts
→ 18 pass, 90 skip, 0 fail, 61 expect() calls, 108 tests across 4 files, 2.72s
```

The 90 skips are the E2E provider tests in `stream.test.ts`, skipped for
absent live provider credentials — they are skips, not failures. This
subset (custom-api registry, the reference agent provider Devin, and the
stream dispatch suite) is the regression surface PR-2's new api must join.

### Existing-provider task-start latency (in-process dispatch overhead)

Measured with a throwaway script (not committed): a custom api registered
through the repo's own `registerCustomApi` (the §7 extension path in
14-CONTRACT.md), a model carrying that api, and `streamSimple(model, ctx, {apiKey})`
timed to the first (`start`) event. This measures the Harness's own
dispatch path (`streamSimple → stream → streamDispatch → provider`) with a
zero-latency provider, i.e. the floor any real provider's start latency
adds to:

| Sample | Time to `start` event |
|---|---|
| 1 (cold) | 252.14 ms |
| 2 | 1.81 ms |
| 3 | 0.69 ms |
| 4 | 1.16 ms |
| 5 | 4.13 ms |

Warm median ≈ 1.49 ms (median of 1.81, 0.69, 1.16, 4.13 ms). PR-2's overhead bound is therefore set by the
apparatus/Space call latencies below, not by Harness dispatch.

### Apparatus entry-point latency (VM loopback, 5 samples each)

| Surface | Samples (ms) | Median |
|---|---|---|
| `GET http://127.0.0.1:18743/health` (unauthenticated) | 109.0, 10.9, 5.5, 1.6, 5.6 | 5.6 ms |
| `python3 tools/host.py provider` (authenticated `GET /provider` via `tools/bridge_client.py`, incl. process start) | 192.3, 121.2, 141.5, 148.2, 209.2 | 148.2 ms |

From Texas, the same bridge is **unreachable directly** (the Muse VM's tailnet address, port 18743): 5/5 attempts HTTP `000` at 168.1, 194.2, 233.5, 155.2, 211.9 ms
(connection failure, not latency). Any Harness→apparatus path must first
solve the same transport gap as probe (a).

### Space action surface latency

**Not measurable — no reachable surface exists to time** (probe (a)). The
only Space-surface timings in the estate are agent-seat invocations, which
are not a Harness-callable path. Recorded as `N/A (unreachable)` rather
than estimated. When a transport exists, PR-2 must re-run this probe and
record 5 samples before its perf box can pass.

### Baseline summary for PR-2's perf box

- Harness dispatch floor: ~1.49 ms warm median (negligible).
- Apparatus call (where reachable, VM-local): ~6 ms raw / ~148 ms through
  the Python client process.
- Space call: unmeasured — unreachable from the Harness host today.
- The staged start transaction's added latency is therefore dominated by
  transports that do not yet exist; PR-2's bound must be set from the
  transport chosen at the owner Decision, re-measured then.
