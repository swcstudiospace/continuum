# Phase 24 Live Deployment Proof

Date: 2026-12-30 (UTC), updated 2026-12-31 (UTC). Host: `baremetal-jxyc`.
Current release: `6887a1b23888` (PR #66, merged to `main`). Prior release
`8194276e2b76` (`main`, PR #60) was the original deployment proof. User
authorized deployment and live proof ("Now let's deploy it and live prove").

## Consolidated live proof (2026-12-31, 00:54 UTC)

This section is the single source of truth for the current final deployment and
the consolidated live run.

- **Harness deployment:** release `/data/opt/continuum-harness/releases/6887a1b23888`
  (git merge `6887a1b23888`, PR #66), symlinked as
  `/data/opt/continuum-harness/current`; process cwd verified via alloc exec =
  `/data/opt/continuum-harness/releases/6887a1b23888`. `continuum-harness` job
  v3 alloc `9d59865a` running on node `77ab6538` (created 00:50 UTC); prestart
  `install` exit 0; service `continuum-harness` at `127.0.0.1:25567` (dynamic
  host port); Nomad service check `/ready` `success`; log
  `continuum-harness: listening on http://127.0.0.1:25567`. Old alloc
  `f0b2f06b` stopped complete after the release swap; prior submission
  deployment `e620e976` was `successful` (the job spec was unchanged by
  PR #66; the alloc was replaced for the new release).
- **HTTP probes:** `/health` → HTTP 200 `{"ok":true}`; `/ready` → HTTP 200
  `{"ok":true}` (two consecutive checks, ~156ms each; now probes the ledger,
  flow AND the live Cosmo host connector per request); `/status` → HTTP 200
  with database `continuum_harness`, stream `CONTINUUM_HARNESS`, subjects
  `harness.continuum.>`, flow messages `92` active (at 00:54 UTC), and all
  four boot connections `core`, `ultrathink`, `substrate`, `swarm`
  `ok: true`. `/status` shape unchanged.
- **Data plane:**
  - `cosmo-databend` alloc `5d184ab1` running; query HTTP `127.0.0.1:8000`
    `/health` HTTP 200.
  - `cosmo-nats` alloc `2d584538` running (job v3; service address
    `172.26.64.21:4222`, monitor `127.0.0.1:21380`).
  - Wanda untracked-container removals: `0` since the Docker GC fix.
- **Cosmo host current:** `cosmo-host` job v19 alloc `4d33a171` running in the
  Kata VM CNI bridge (`cosmo-vm`; service/VM address `10.99.0.10:4000`) at
  00:54 UTC (previous alloc `689df609`, job v9, superseded). Host loopback
  port `4000` is not mapped, and the Nomad host-mapped port is dynamic
  (`30010` → `20123` → `25321` observed across restarts), so the stable proof
  endpoint is the tailnet route
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (`tailscale serve --bg --https=8444 http://10.99.0.10:4000`; tailnet only).
  Tailnet `/health` and `/ready` returned HTTP 200; connector GET
  `/connector/tools` returned
  `{"surface":"omega-host-connector/1.0.0","tools":[...]}` in ~70ms;
  connector `/connector/tools/run` works. The Cosmo host is concurrently
  managed outside this repository.
- **Harness env alignment:** the deployed `continuum-harness` alloc env was
  verified via `nomad alloc exec` to contain
  `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (and `HOME=/home/administrator`), matching the job file and tailnet endpoint
  after the Cosmo Kata VM migration.
- **Consolidated live run** (run as root; the agent shell has `NoNewPrivs=1`,
  which blocks setuid `sudo` used by boot connections; no secrets in env; the
  temporary 0600 password file was removed after the run):

  Env variable names: `HARNESS_BOOT_CONNECTIONS_LIVE`, `HARNESS_DATA_PLANE_LIVE`,
  `HARNESS_COSMO_CORE_LIVE`, `OMEGA_DATABEND_URL`, `OMEGA_DATABEND_USER`,
  `OMEGA_DATABEND_ROLE`, `OMEGA_DATABEND_PASSWORD_PATH`, `OMEGA_NATS_URL`,
  `OMEGA_NATS_TOKEN_PATH`, `HARNESS_CORE_REPO`, `HARNESS_SWARM_REPO`,
  `HARNESS_COSMO_URL`, `HOME`.

  Command:

  ```sh
  HARNESS_BOOT_CONNECTIONS_LIVE=1 \
  HARNESS_DATA_PLANE_LIVE=1 \
  HARNESS_COSMO_CORE_LIVE=1 \
  OMEGA_DATABEND_URL=http://127.0.0.1:8000 \
  OMEGA_DATABEND_USER=root \
  OMEGA_DATABEND_ROLE= \
  OMEGA_DATABEND_PASSWORD_PATH=/tmp/continuum-live-databend.pass \
  OMEGA_NATS_URL=nats://172.26.64.21:4222 \
  OMEGA_NATS_TOKEN_PATH=/home/administrator/.omega-host/nats/token \
  HARNESS_CORE_REPO=/home/administrator/src/repos/gsd-pstack \
  HARNESS_SWARM_REPO=/home/administrator/src/repos/agent-swarm \
  HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run \
  PATH=/usr/local/bin:/usr/bin:/bin \
  /usr/local/bin/bun test --timeout 600000 \
    packages/continuum/test/boot-connections.live.test.ts \
    packages/continuum/test/data-plane.live.test.ts \
    packages/continuum/test/engine.live.test.ts \
    packages/continuum/test/cosmo-core.live.test.ts
  ```

  Result: **16 pass, 0 fail, 86 expect() calls across 4 files; 131.31s.**

  Per-suite breakdown:
  - `boot-connections.live.test.ts`: 2 pass (cold boot all four estate
    services + degradation leg).
  - `data-plane.live.test.ts`: 1 pass (ledger append/read-back, flow
    publish/consume/checkpoint, registry round trips).
  - `engine.live.test.ts`: 1 pass (transition set driven end to end).
  - `cosmo-core.live.test.ts`: 12 pass (registry/pack, `skill_read`, native
    gates, estate reads, data-plane health, `ult_sessions_list`, desk read,
    HOST-BOUND `ast_grep`, approval gate refusal, `a2a_discover` unserved
    refusal, dispatch receipts, and the new
    `host readiness probe accepts the configured live Cosmo host`, passed in
    216.46ms).

- **PR #66 local gates:** `bun --cwd=packages/continuum run test` **206 pass,
  16 skip, 0 fail, 541 expect() across 18 files**; typecheck clean (49 files);
  loop gate `0/0/0`; `oxlint`/`oxfmt` clean on changed files; Continuum CI
  run 52872184264 `success` (Muse Review failed as skipped).

## Readiness failure proof (2026-12-31)

PR #66 makes the harness fail cleanly when the Cosmo host endpoint becomes
unreachable or stale, so migrations are caught automatically.

- **Implementation behavior:** `/ready` runs three probes in parallel on every
  request: ledger `SELECT 1`, `flow.streamInfo()`, and `cosmoHost.probe()`. The
  Cosmo probe derives sibling `GET /connector/tools` by stripping `/run` from
  `HARNESS_COSMO_URL`, reads the token in-pipeline, validates surface
  `omega-host-connector/1.0.0` plus a `tools` array, uses a 2s curl timeout /
  3s shell guard, and is not cached. HTTP 503 body carries fixed value-free
  reasons: `ledger_unavailable`, `flow_unavailable`, `cosmo_host_unavailable`,
  or `_and_` combinations (`ledger_and_flow_unavailable`,
  `ledger_and_cosmo_host_unavailable`, `flow_and_cosmo_host_unavailable`,
  `ledger_and_flow_and_cosmo_host_unavailable`). Host tool calls now use curl
  `--fail-with-body` and reject stale non-JSON / HTTP error bodies (HTML/404)
  instead of returning fake success.
- **Failure proof with real `serve.ts`** from this commit on alternate local
  ports against the real data plane (temporary 0600 password file removed after
  the runs):
  - **Unreachable endpoint:** `http://127.0.0.1:4000/connector/tools/run` →
    `/health` 200, `/ready` **503
    `{"ok":false,"reason":"cosmo_host_unavailable"}`**, `/status` 200.
  - **Stale 200 non-connector endpoint:** `http://127.0.0.1:29999/status/run`
    (derives `/status`, which returns 200 JSON) → `/health` 200, `/ready`
    **503 `{"ok":false,"reason":"cosmo_host_unavailable"}`**.

## Host prerequisites and changes (with backups)

- Backups:
  - `/etc/nomad.d/wanda.hcl.bak-20261230T211840Z`
  - `/etc/cosmo-nomad.d/cosmo-nomad.hcl.bak-20261230T211840Z`
- Root cause of the recurring data-plane failures: `cosmo-databend` and
  `cosmo-nats` allocations failed every ~5 minutes with exit 137 and a missing
  pause container. The co-located `wanda-nomad` agent shares one Docker daemon
  and its Docker-driver GC removed the `cosmo-nomad` containers as "untracked"
  (`journalctl -u wanda-nomad` showed `removed untracked container` at 21:03,
  21:08, 21:13 UTC).
- Fix: added `container = false` inside the existing
  `plugin "docker" { config { gc { ... } } }` block of both
  `/etc/nomad.d/wanda.hcl` and `/etc/cosmo-nomad.d/cosmo-nomad.hcl`; installed
  `infra/nomad/agent/zz-continuum-harness.hcl` as
  `/etc/cosmo-nomad.d/zz-continuum-harness.hcl` (`driver.allowlist =
  "docker,raw_exec"`, `plugin "raw_exec" { config { enabled = true } }`).
  Both configs validated; `wanda-nomad` and `cosmo-nomad` restarted. Node now
  reports drivers `docker,raw_exec` with `raw_exec true Healthy`.
- Systemd capability drop-in not installed: `cosmo-nomad.service` on this host
  runs as root with the full capability bounding set, so `sudo -n` works
  without it. The drop-in remains documented for hosts that restrict the set.

## Earlier deployment history (2026-12-30, 21:22–23:38 UTC; superseded)

These are historical earlier-deployment observations, not the current state.
The current final state is the consolidated section above.

- Superseded consolidated deployment (2026-12-30, 23:38 UTC; release
  `8194276e2b76`, PR #60): `continuum-harness` job v3 alloc `f0b2f06b` running
  on node `77ab6538`; deployment `e620e976` `successful`; service
  `127.0.0.1:21937` (dynamic host port); `/status` flow messages `77` active;
  Cosmo host job v9 alloc `689df609` in the Kata VM CNI bridge
  (`10.99.0.10:4000`) with aligned tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`;
  data-plane allocs `5d184ab1` / `2d584538`; consolidated suite 15 pass, 0
  fail, 85 expect(), 4 files, 135.13s (boot-connections 2, data-plane 1,
  engine 1, cosmo-core 11). Superseded by the 2026-12-31 00:54 UTC state
  above (release `6887a1b23888`, alloc `9d59865a`, service `25567`).
- Previous consolidated deployment (23:17 UTC, superseded by the 23:38 UTC
  state above): `continuum-harness` job v2 alloc `9aa252ca` on node
  `77ab6538`; deployment `f93f3b8a` `successful`; service `127.0.0.1:31685`;
  `/status` flow messages `47` active; Cosmo host job v6 alloc `d28d2a9b` with
  the proof endpoint `http://127.0.0.1:30010/connector/tools/run` (host-mapped
  port `30010`, since replaced as the Nomad host port became dynamic); earlier
  `00acd8d2` / port `29909` were replaced after a stale orphan process held
  port `29909` and caused `EADDRINUSE`; consolidated suite 15 pass, 0 fail, 85
  expect(), 4 files, 123.49s.

- Earlier data-plane state: `cosmo-databend` alloc `5d184ab1`; `cosmo-nats`
  alloc `b7745f0d` (subsequently replaced by alloc `2d584538`, job v3; service
  `172.26.64.21:4222`). At 21:30:25 UTC databend had been running 13m6s and
  nats 14m8s (previously killed every ~5 minutes); Wanda untracked removals
  were `0` since the 21:18:50 UTC agent restart. Database
  `continuum_harness` contains all nine `continuum_*` tables
  (`continuum_graphs`, `continuum_transitions`, `continuum_snapshots`,
  `continuum_receipts`, `continuum_data_products`,
  `continuum_data_contracts`, `continuum_current_streams`,
  `continuum_current_checkpoints`, `continuum_current_seed_caps`); streams
  `CONTINUUM_HARNESS` (`harness.continuum.>`), `CONTINUUM_MACHINES`,
  `KANBANOS_BRIDGE` were present.
- Harness release built with `git archive HEAD` (no clone/worktree) into
  `/data/opt/continuum-harness/releases/8194276e2b76`, symlinked as
  `/data/opt/continuum-harness/current`; `bun install --frozen-lockfile
  --ignore-scripts` installed 268 packages. Job file changes in the receipt
  PR: env adds `HOME=/home/administrator`,
  `HARNESS_CORE_REPO=/home/administrator/src/repos/gsd-pstack`,
  `HARNESS_SWARM_REPO=/home/administrator/src/repos/agent-swarm`, and
  `HARNESS_COSMO_URL=http://127.0.0.1:4000/connector/tools/run`; service uses
  `address_mode = "host"`. (The proof endpoint later moved to the host-mapped
  `http://127.0.0.1:30010/connector/tools/run` after the CNI migration, then
  to the stable tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  with job v3; port `4000` is no longer mapped on the host.)
- First deployment attempt (job version 0, allocs `7132b013`, `0a690bf9`)
  failed at group service setup: `cannot use address_mode="alloc": no
  allocation network status reported`. Fixed by host-mode addressing; job
  version 2 deployed.
- Earlier 21:22 UTC deployment state: alloc `00acd8d2` running on node
  `77ab6538` (later replaced by alloc `9aa252ca`); prestart `install` exit 0;
  log `continuum-harness: listening on http://127.0.0.1:29909`; Nomad service
  `continuum-harness` at `127.0.0.1:29909` (later replaced by
  `127.0.0.1:31685`). Probes at 21:30 UTC: `/health`, `/ready`, `/status` HTTP
  200 with all four boot connections `ok: true` and flow messages `15` (the
  23:38 UTC run showed messages `77`; the current 00:54 UTC run shows
  messages `92`).
- Historical per-suite runs at ~21:30–21:40 UTC were superseded by the
  consolidated run above: `boot-connections` 2 pass; `data-plane` + `engine`
  2 pass total; `cosmo-core` initially 10 pass, 1 fail because live Cosmo host
  release `17e3dbda` (`pr/v29-clean-kata`, deployed independently at 20:58 UTC)
  archived `agentos_fs_list` (`host: unknown or archived tool:
  agentos_fs_list — the kept surface is closed`; harness routing was not at
  fault, host route proven by `durable_status`). The follow-up replaced the
  HOST-BOUND leg with the served HOST-BOUND tool `ast_grep` (bounded_compute;
  inline Elixir `defmodule Foo do\nend\n`, count 1), connector and Cosmo Core
  host transport verified, bringing `cosmo-core` to 11 pass (subsequently 12
  pass with the PR #66 live readiness-probe test). The sudo-dependent
  `ult_sessions_list` passes as root.

## Stability and rollback

- Current consolidated state (2026-12-31, 00:54 UTC): harness release
  `6887a1b23888` (PR #66), job v3 alloc `9d59865a` running on node `77ab6538`;
  deployment `e620e976` `successful` (job spec unchanged; alloc replaced for
  the new release; old alloc `f0b2f06b` stopped complete); service
  `127.0.0.1:25567` (dynamic host port), service check `/ready` `success`;
  Cosmo host job v19 alloc `4d33a171` in the Kata VM CNI bridge
  `10.99.0.10:4000`, aligned tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`;
  data-plane allocs `5d184ab1` / `2d584538` running; Wanda untracked removals 0
  since the GC fix.
- No secret values were printed or committed. The temporary 0600 password file
  `/tmp/continuum-live-databend.pass` was created only for the consolidated
  test run and removed after (verified no longer present).
- Rollback: `nomad job stop -address=http://127.0.0.1:5646 continuum-harness`;
  restore the two agent configs from their backups; remove
  `/etc/cosmo-nomad.d/zz-continuum-harness.hcl`; restart agents. Data-plane
  jobs stay untouched.

## Live harness tools and data-plane proof (2026-12-31, 01:30 UTC)

This supplements the consolidated proof at 00:54 UTC above; it does not replace
it, and the current deployment remains harness release `6887a1b23888` (PR #66),
job v3 alloc `9d59865a`, service `127.0.0.1:25567`. The existing sections and
history above are unchanged.

### Deployed harness health and status

- Harness release `6887a1b23888`, job v3 alloc `9d59865a`, service
  `127.0.0.1:25567`.
- `/health` HTTP 200 `{"ok":true}`; `/ready` HTTP 200 `{"ok":true}`; service
  check `/ready` `success`.
- `/status`: database `continuum_harness`; stream `CONTINUUM_HARNESS`;
  subjects `harness.continuum.>`; all four boot connections
  (`core`, `ultrathink`, `substrate`, `swarm`) `ok: true`; flow messages
  `92` before the demo and `97` after it.

### Live Cosmo Core tool run

Executed as root (boot connections require root; env
`OMEGA_DATABEND_URL=http://127.0.0.1:8000`, `OMEGA_DATABEND_USER=root`,
`OMEGA_DATABEND_ROLE=`, `OMEGA_DATABEND_PASSWORD_PATH` pointing at a temporary
0600 file removed after the run, `OMEGA_NATS_URL=nats://172.26.64.21:4222`,
`OMEGA_NATS_TOKEN_PATH=/home/administrator/.omega-host/nats/token`,
`HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`,
`HOME=/home/administrator`). The temporary runner script was not stored in the
repository.

| Live Cosmo Core observation | Result |
| --- | --- |
| Registry / prepared / skills | 130 tools registered, 25 prepared, 363 skills |
| `lead_roster_status` | `ok`, route `native` |
| `lead_receipt_check` | `ok`, `rows=8`, `markerFound=true` |
| `durable_status` | route `host`; counts `continuum_graphs=178`, `continuum_receipts=8543`, `continuum_snapshots=518`, `continuum_transitions=1719` |
| `ast_grep` | route `host`, `count=1` |
| `ult_sessions_list` | `ok`, route `connection` |

The `durable_status` counts are host-side counts as reported at 01:30 UTC, not
totals attributed to the harness ledger.

### Live data-plane and engine demo

- Graph `harness-live-demo-1798680680495`, node
  `live-demo-1798680680495-node`.
- Transition path: `PROPOSE -> ACTIVATE -> GATE -> GATE_APPROVE -> LAND`.
- Ledger rows: `1:PROPOSE -> 2:ACTIVATE -> 3:GATE -> 4:GATE_APPROVE -> 5:LAND`.
- Final state: `{"phase":"landed"}` at `seq=5` (full `nodeId` / `graphId`
  fields persisted).
- Flow consumed 5 events: `PROPOSE`, `ACTIVATE`, `GATE`, `GATE_APPROVE`,
  `LAND`.
- Deployed harness `/status` flow messages moved `92 -> 97`, matching the five
  consumed events.
- Temporary 0600 password file removed after the run; no secrets printed or
  stored; no repository code changed for this proof.
