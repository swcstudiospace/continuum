# Phase 14 — Session Provider Apparatus Record (PR-1 Discovery)

Inspected read-only on 2026-12-30. Nothing was modified, restarted, or
dispatched. Sources: the live apparatus on this Muse VM
(`~/workspace/Omega-Prime-provider/session-provider/` + the host launcher
`~/workspace/harness/kanbanos-bridge/bridge.py`), and the KanbanOS
dual-harness bridge lineage (Agent Tasks Space task 65 — read via the
agent-tasks-sync board export, the Space's sync record; the direct Space
action surface is not invocable from this seat, see 14-BASELINE.md probe (a)).

## 1. Lineage (what exists vs what was planned)

- **Space task 65** = "Dual-Harness — KanbanOS host, USSR stack plugins,
  Omega Prime peer" (tracked `goal_96269d27310e`), status at read time:
  RUNNING — 4 of 7 waves ticked (board-export reconcile note,
  2026-12-29T19:46Z; heartbeat refreshed 2026-12-30T06:46+11:00). The bridge
  is that programme's Muse-side peer.
- The provider component was extracted from the `bridge.py` monolith in
  Wave 2 of the "Session Provider into the Omega-Prime repo" programme,
  behind 12 interfaces from a Wave 1 seam census
  (`session-provider/README.md`). The repo folder
  `~/workspace/Omega-Prime-provider` is deliberately **not** renamed; the
  live bridge runs from it (per 14-CONTEXT.md).
- **Exists (code + live):** the bridge service, the dispatch lifecycle, the
  seat contract, the XML prompt-structuring hook, HITL relay, principal
  scopes, receipts/refusals in the bridge's Databend plane, event flow over
  JetStream (`kanbanos_bridge` database, stream `KANBANOS_BRIDGE`, subjects
  `kb.>`, per the README's frozen queue identity).
- **Planned / contract-only (not in the running code):** the seat contract's
  §8 fulfilment clause — a dispatch accepted with
  `tool_surface: "kanbanos"` recorded as `fulfilment: "kanbanos-session"`
  generating no Muse seat. `grep` over
  `session-provider/src/muse_session_provider/*.py` and the live
  `bridge.py` finds **no** `tool_surface` / `fulfilment` handling; the
  contract file itself says "generator adoption rides with the bridge
  touch-point; until adopted, a seat generated for one fails at claim".
  PR-2 must not assume this clause is implemented.

## 2. What provisions a Muse session

Nothing in the apparatus spawns a Muse process. Provisioning is
**store-and-forward seat claiming**:

1. A host-face caller POSTs a dispatch (§3). The bridge persists it
   (`persist_dispatch`), emits a `job.stage` event (QUEUED/queued) and a
   `dispatch.intent` event carrying the verbatim prompt plus the bridge's
   deterministic XML restructuring (`prompt_xml`, via `structure_prompt` —
   an unstructurable prompt is refused before the dispatch exists).
2. A **seat** — a real Muse app session, launched by a human/coordinator
   with the generated seat file as its complete instructions — claims the
   dispatch. Seat generation is deterministic:
   `session-provider/tools/generate_seat.py --dispatch <id>` (or `--next`,
   which peeks without claiming) → `run/seats/<dispatch_id>.seat.md`,
   governed by `session-provider/contracts/SEAT-CONTRACT.md` (v1): the seat
   file is a function of exactly the dispatch, the pinned assembled logic
   (`contracts/assembled-logic/OMEGA_PRIME.xml`, sha256-verified), and the
   contract's fixed protocol block. No other input is permitted.
3. The claimed seat does the work (through `tools/host_exec.py`, the only
   execution path, which emits `tool_call` events around every command),
   posts events, raises HITL through the bridge, and completes the dispatch
   exactly once.

So "provision a session" from the Harness's point of view = **create a
dispatch and wait for a seat to claim it**. Session supply is external to
the apparatus: if no seat is launched, a dispatch stays QUEUED. Bounds at
read time (GET /provider): `max_in_flight: 2147483647`,
`max_per_hour: 2147483647` (effectively unbounded in current config),
kill switch `run/DISPATCH.PAUSED` **not** engaged.

## 3. Exact entry points (callable surface)

Live process at read time: `python3 ~/workspace/harness/kanbanos-bridge/bridge.py`
(bridge version `1.4.1`, contract `1.0.0`), listening on
**`127.0.0.1:18743` (VM loopback only)**; unauthenticated `GET /health`
returned `{"service": "kanbanos-bridge", "version": "1.4.1", "health": "READY",
link UP}`. The component it loads is
`session-provider/src/muse_session_provider/` (package imported path-based
by the launcher; `KBRIDGE_PROVIDER_HOME` overrides the checkout).

Route logic: `src/muse_session_provider/provider.py`, symbol
`ProviderService.handle_post` (and its GET counterparts). Routes:

| Route | Principal(s) | Effect |
|---|---|---|
| `POST /dispatch` | kanbanos, operator | create dispatch (202, QUEUED) |
| `POST /dispatch/claim-next` | claude-seat | claim oldest queued dispatch |
| `POST /dispatch/<id>/claim` | claude-seat | claim one dispatch |
| `POST /dispatch/<id>/events` | claude-seat (claimant) | append session/job events |
| `POST /dispatch/<id>/complete` | claude-seat (claimant) | complete dispatch |
| `POST /dispatch/<id>/release` | claimant | release claim |
| `POST /dispatch/<id>/steer` | kanbanos, operator | steer a running dispatch |
| `POST /dispatch/<id>/hitl` | claude-seat | raise a HITL question |
| `POST /dispatch/<id>/hitl/<hid>/answer` | kanbanos, operator | answer HITL |
| `POST /dispatch/<id>/cancel` | operator (host client uses operator) | cancel dispatch |
| `POST /dispatch/<id>/replay` | kanbanos, operator | republish events from a seq |
| `POST /flow/pause` / `POST /flow/resume` | operator only | flow control |
| `POST /sync/conflict` | operator | closed by design (403 feature-42 refusal) |
| `GET /dispatch/<id>`, `GET /dispatch/<id>/events`, `GET /provider`, `GET /health`, `GET /metrics`, `GET /sync`, `GET /link`, `GET /security/scopes` | per `_scopes()` | reads |

Dispatch creation contract (`_create_dispatch`, quoted requirements):
`contract_version` must start `"1."`; `tool` must be `"session.dispatch"`;
`arguments.prompt` required, ≤ 65536 bytes (`MAX_PROMPT_BYTES`);
`arguments.tier` must be a roster tier (`wonder` additionally requires
`arguments.reason`); `idempotency_key` suppresses duplicates (returns the
existing dispatch with `duplicate_suppressed: true`); refusals include the
kill switch, flow-lag (`LINK._depth > FLOW_LAGGED_PENDING` → 503), and the
in-flight / hourly bounds.

Principals are **token-derived server-side, never caller-supplied**
(`auth.py`, symbol `principal_for`; token files under the bridge `run/`
directory — values not read or recorded here). The three principals and
their scopes are exactly as returned by `_scopes()`:
`kanbanos` (dispatch/steer/answer/reads), `operator` (every route),
`claude-seat` (claim + claimant writes only). Per-principal write ceilings
exist in the launcher (`KBRIDGE_WRITE_CEILING_<PRINCIPAL>`).

Client entry points (all in `session-provider/tools/`):

- `tools/bridge_client.py` — `call(method, path, role=None, body=None, token=None)`,
  `token_for(role)`: the single HTTP client; roles map to the token files.
- `tools/host.py` — host/operator CLI: `dispatch <prompt> [tier] [reason] [role=kanbanos|operator]`,
  `status`, `events`, `steer`, `answer`, `cancel`, `conflict`, `sync`,
  `provider`. Its dispatch body sets `plugin_id: "muse-session-provider"`,
  `tool: "session.dispatch"`, and `caller: {"harness": role}`.
- `tools/seat.py` — seat-side verbs only (claim/claim-next/intent/events/
  hitl/wait-answer/steer/event/complete), per SEAT-CONTRACT §5.
- `tools/generate_seat.py`, `tools/host_exec.py` — §2.

Manifest: `session-provider/contracts/provider-manifest.json` —
`id: "muse-session-provider"`, `version: "1.0.0"`, pinned tool
`session.dispatch`; blocked surfaces `session.dispatch.sync`
(refuse-and-report: "A live synchronous app-pool endpoint cannot exist;
dispatch is async store-and-forward only") and
`session.dispatch.wonder.unreasoned`; emits `health.changed`,
`invocation.receipt`, `job.stage`; receipts carry
`correlation_id, caller, plugin_id, tool, outcome, duration_ms, error_code, detail`.

## 4. Does it distinguish frontends?

**Only coarsely, and not by a frontend field.** The recorded `caller` on a
dispatch is the **principal** (`_create_dispatch` stores
`"caller": principal`), i.e. which token called — today that distinguishes
exactly the KanbanOS host face (`kanbanos`) from the `operator`. The
`caller: {"harness": role}` object in `host.py`'s request body is **not**
read by `_create_dispatch`. There is no per-frontend registry, no frontend
id in the dispatch record beyond `caller`, `title`, and `board_ref`
(`arguments.board_ref`, a free 200-char string, is the only caller-supplied
grouping field). The reverse-dial link (`_provider()`'s transport note) is
a single KanbanOS endpoint; frames queue on the bridge plane while it is
down.

## 5. What a Continuum frontend would present

Derived strictly from the surface above — a Continuum frontend has exactly
three honest options, in increasing invasiveness:

1. **Present as the existing `kanbanos` principal** (no apparatus change):
   POST `/dispatch` with `tool: "session.dispatch"`, a stable
   `idempotency_key` derived from the Harness task identity, and
   `arguments.board_ref` carrying the Harness task/session identity.
   Dispatches are then indistinguishable from KanbanOS's own except by
   `board_ref` convention, and share the one QUEUED pool and the same
   claiming seats. This conflates two frontends' traffic in receipts and
   scopes — workable for the W4 hello-world proof, weak as a permanent
   identity.
2. **Present as a new principal** (apparatus change, not config): a new
   token file + principal name (e.g. `continuum`) added to
   `principal_for`, `_scopes()`, the write-ceiling map, and
   `_create_dispatch`'s allowed-dispatchers check. Then `caller` cleanly
   separates Continuum dispatches, with its own scope and ceiling. This is
   the smallest change that gives the Harness its own frontend identity.
3. **Present via the link** (KanbanOS-side protocol): out of scope — the
   link is the KanbanOS peer's reverse-dial channel, not a client API.

Whichever option PR-2 takes, the frontend's call is asynchronous:
202 + `dispatch_id`, then poll `GET /dispatch/<id>` / its events for
claim → completion. There is no synchronous completion call, and the
manifest refuses one by design. Reachability of even option 1/2 from the
Harness's host is a separate, currently-failing question — see
14-BASELINE.md probe (a): the bridge binds VM loopback only, and Texas
cannot reach it directly.
