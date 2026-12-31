# Continuum Harness on the Cosmo Nomad estate

Declarative, reversible deployment of the Continuum Harness Cosmo Core
(`packages/continuum`) as a Nomad-scheduled service on the Cosmo estate host.
The bundle lives under `infra/nomad/`; the data-plane and Cosmo host jobs come
from the Cosmo repo's own Nomad bundle (`cosmo_host/deploy/nomad/`, documented
in its `docs/deploy-nomad.md`).

## Design

- **Separate `cosmo-nomad` agent.** The harness runs on the Cosmo repo's own
  Nomad agent (`cosmo-nomad`), never on the Wanda agent. It is a single
  server+client in datacenter `"cosmo"`, bound and advertised on loopback
  `127.0.0.1` with HTTP `5646` (RPC `5647`, Serf `5648`), ACL disabled because
  the API is loopback-only on a single-user host. On the Texas host its
  `cosmo-nomad.service` runs as root with no capability bounding set, so the
  raw_exec harness task runs as root. This bundle adds the raw_exec drop-in to
  that agent; it does not replace the base config.
- **Why `raw_exec`.** The harness boot connections are host-bound surfaces:
  Core runs a registry script in the sibling repo `gsd-pstack`, Swarm runs its
  live script in the sibling repo `agent-swarm`, Ultrathink and Substrate are
  reached on host loopback (`https://127.0.0.1:8795/mcp`,
  `http://127.0.0.1:7410/mcp`) reading their `/etc/ultrathink/ultrathink.env`
  and `/etc/substrate/substrate.env` files (plus TLS files) through passwordless
  `sudo -n` pipelines, and the Cosmo host connector defaults to host loopback
  at `http://127.0.0.1:4000/connector/tools/run` with its token read from
  `~/.omega-host/connector-token` (cosmo-host.service listens on
  `127.0.0.1:4000` when it runs on the Texas host; the config helper default
  remains host loopback for a host `cosmo-host`). When `cosmo-host` runs in
  the Nomad Kata VM instead (as in the 2026-12-30 migration), point
  `HARNESS_COSMO_URL` at the stable tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`,
  published by `tailscale serve --bg --https=8444 http://10.99.0.10:4000`
  (tailnet only; Nomad service/VM address `10.99.0.10:4000`). Host loopback
  port 4000 is no longer mapped, and the host-mapped Nomad port is dynamic
  (changed across restarts: 30010→20123→25321), so do not hardcode it. A container
  cannot see host loopback, `/etc`, the host user's `sudo -n` policy, or the
  sibling checkouts. `raw_exec` runs the task on the host with `HOME` and the
  sibling repo paths supplied by env, so those paths and credentials work
  unchanged. The agent drop-in `agent/zz-continuum-harness.hcl` sorts after
  `cosmo-nomad.hcl`, overrides `client.options["driver.allowlist"]` to
  `docker,raw_exec` (Docker stays for the data-plane jobs), and enables
  `plugin "raw_exec" { config { enabled = true } }`.
- **Systemd capability drop-in (conditional).** A `cosmo-nomad.service` that
  restricts `CapabilityBoundingSet` (for example to `CAP_NET_ADMIN CAP_SYS_ADMIN`)
  blocks the setuid `sudo -n` helper the boot connections use. The drop-in
  `agent/cosmo-nomad-continuum-harness.conf` sets `CapabilityBoundingSet=~` to
  reset it. The Texas unit runs as root with the full bounding set, so the
  drop-in is a no-op there; install it only when the unit restricts the set.
- **Release directory.** `/data/opt/continuum-harness/current` is a symlink to
  a full checkout of this repository at a pinned commit under
  `/data/opt/continuum-harness/releases/<commit>`. A full checkout is required
  (not just `packages/continuum`): the root workspace lockfile and
  `node_modules` resolution are used by the prestart
  `bun install --frozen-lockfile --ignore-scripts`, and the service task runs
  `bun packages/continuum/src/serve.ts` with that directory as `work_dir`.
- **Service task.** `packages/continuum/src/serve.ts` connects to the data
  plane, ensures the ledger/data-mesh/event-currents tables and the
  `CONTINUUM_HARNESS` stream, probes the four boot connections once, then
  serves `packages/continuum/src/service.ts`:
  - `GET /health` — liveness, no I/O, always `200 {"ok":true}`.
  - `GET /ready` — `200` only when three probes succeed in parallel on every
    request: the ledger answers `SELECT 1`, `flow.streamInfo()` succeeds, and
    the live Cosmo host connector surface answers the sibling
    `GET /connector/tools` URL derived by stripping the configured
    `HARNESS_COSMO_URL`'s `/run` suffix. The probe reads the token file
    in-pipeline, validates the JSON surface `omega-host-connector/1.0.0` with
    a tools array, uses a 2s curl timeout (3s shell guard, under the Nomad 5s
    check timeout), and fails on unreachable, unauthorized, non-JSON/HTML/404,
    redirects or wrong surface/stale endpoints. It is live per request, not
    cached from boot; otherwise `503` with a fixed, value-free reason (never a
    raw error). This makes Nomad's `/ready` health check catch Cosmo host
    migrations and endpoint drift automatically.
  - `GET /status` — the `continuum_harness` database, `CONTINUUM_HARNESS`
    stream and `harness.continuum.>` subjects constants, the four boot
    connection entries (already value-free), and the flow stream info.
  - Any other path — `404` JSON.
  The task binds `HARNESS_SERVICE_HOST=${NOMAD_IP_http}` on
  `HARNESS_SERVICE_PORT=${NOMAD_PORT_http}` and registers the Nomad service
  `continuum-harness` with host-mode addressing (`address_mode = "host"`) and
  an HTTP check on `/ready` (host networking allocations have no alloc network
  status; `address_mode = "alloc"` fails the group's service setup).
  SIGTERM/SIGINT stop the server and drain the flow (`kill_signal = "SIGTERM"`,
  `kill_timeout = "30s"`).
- **Stale host responses.** Host tool calls now fail cleanly on stale non-JSON
  or HTTP error responses instead of treating an HTML/404 body as success.
- **Data plane.** Databend is the ledger (`continuum_harness` database; the
  ledger, data-mesh and event-currents `ensureTables` methods create the
  `continuum_*` tables at startup), and NATS JetStream is the flow
  (`CONTINUUM_HARNESS` stream over `harness.continuum.>`). The upstream jobs
  are `cosmo-databend` (query published on static host port `8000`; the
  legacy `substrate-prod-databend` keeps `18000`) and `cosmo-nats` (registered
  in Nomad service discovery as `cosmo-nats`). **Pre-creating the
  `CONTINUUM_HARNESS` stream is optional and not required**:
  `Flow.ensureStream()` creates it idempotently at startup.
- **Secrets.** No credential, token or password is written in this repository,
  its job file, or this README. Two Nomad templates render secrets into the
  task's secrets directory (`secrets/...`, exposed to the task as
  `NOMAD_SECRETS_DIR`), mode `0600`, `change_mode = "restart"`:
  - `secrets/databend.pass` from the Nomad variable
    `nomad/jobs/cosmo-databend/credentials`, field `root_password`
    (`nomadVar`), used only through
    `OMEGA_DATABEND_PASSWORD_PATH=${NOMAD_SECRETS_DIR}/databend.pass`.
  - `secrets/nats.token` from the 0600 host file
    `/home/administrator/.omega-host/nats/token` (`file`), used only through
    `OMEGA_NATS_TOKEN_PATH=${NOMAD_SECRETS_DIR}/nats.token`.
  `client.template.disable_file_sandbox = true` in the base
  `cosmo-nomad.hcl` is required for the host-file template. The process reads
  both files at call time and never logs or returns them.
- **Environment.** The job's `env` block and service-discovery template set:

  | Variable | Value | Source |
  | --- | --- | --- |
  | `HOME` | `/home/administrator` | makes `~` paths resolve to the host user's files (`~/.omega-host`, defaults) |
  | `HARNESS_CORE_REPO` | `/home/administrator/src/repos/gsd-pstack` | Core registry probe repo |
  | `HARNESS_SWARM_REPO` | `/home/administrator/src/repos/agent-swarm` | Swarm live probe repo |
  | `OMEGA_DATABEND_URL` | `http://127.0.0.1:8000` | `cosmo-databend` query static port |
  | `OMEGA_DATABEND_USER` | `root` | Databend root principal |
  | `OMEGA_DATABEND_ROLE` | `""` (empty → role `null`, no `role` sent) | root principal uses its default roles |
  | `OMEGA_DATABEND_PASSWORD_PATH` | `${NOMAD_SECRETS_DIR}/databend.pass` | rendered `nomadVar` password template |
  | `OMEGA_NATS_URL` | `nats://<cosmo-nats .Address>:<cosmo-nats .Port>` | `env = true` template with `nomadService "cosmo-nats"` |
  | `OMEGA_NATS_TOKEN_PATH` | `${NOMAD_SECRETS_DIR}/nats.token` | rendered host-file token template |
  | `HARNESS_COSMO_URL` | `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` | aligned stable tailnet Cosmo host connector (Kata VM `cosmo-host`; host `tailscale serve :8444` → `http://10.99.0.10:4000`). Helper default remains host loopback `http://127.0.0.1:4000/connector/tools/run` for a host `cosmo-host`; do not hardcode the dynamic Nomad host-mapped port (changed 30010→20123→25321 across restarts) |
  | `HARNESS_SERVICE_HOST` | `${NOMAD_IP_http}` | Nomad host port `http` (`127.0.0.1` with the agent's `network_interface = "lo"`) |
  | `HARNESS_SERVICE_PORT` | `${NOMAD_PORT_http}` | Nomad dynamic port `http` |

  The default endpoint and path values in the config helpers
  (`dataPlaneConfig`, `bootConnectionsConfig`, `cosmoTransportConfig`) are a
  documented decision recorded separately; this deployment sets the paths
  above explicitly so a raw_exec task does not inherit root's home.

## Prerequisites

All `nomad` commands here target the loopback `cosmo-nomad` agent, never
Wanda's default `4646`; set `export NOMAD_ADDR=http://127.0.0.1:5646` in the
shell first.

- **`cosmo-nomad` agent installed** from the Cosmo repo's Nomad bundle:
  datacenter `"cosmo"`, loopback `127.0.0.1:5646`, ACL disabled,
  `client.network_interface = "lo"`, `client.template.disable_file_sandbox = true`,
  and base `client.options["driver.allowlist"] = "docker"`. Confirm with
  `nomad server members` and `nomad node status` on `127.0.0.1:5646` before
  installing this bundle. Wanda's agent (`/etc/nomad.d`, ports `4646-4648`) is
  untouched.
- **Data plane jobs running** from the Cosmo repo's bundle: `cosmo-databend`
  (`curl -fsS http://127.0.0.1:8000/health`) and `cosmo-nats`
  (`nomad service info cosmo-nats`). `cosmo-nats` must be registered before
  the harness's `nomadService` template can render `OMEGA_NATS_URL`.
- **Cosmo host reachable.** When the host `cosmo-host` service runs on the
  Texas host, it is at `http://127.0.0.1:4000` and
  `curl -fsS http://127.0.0.1:4000/health` must answer ok. When `cosmo-host`
  runs in the Nomad Kata VM, use the stable tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444`
  (`tailscale serve --bg --https=8444 http://10.99.0.10:4000`; Nomad
  service/VM address `10.99.0.10:4000`) and confirm
  `curl -fsS https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/health`
  answers ok. Host loopback port 4000 is no longer mapped, and the Nomad
  host-mapped port is dynamic (changed across restarts 30010→20123→25321), so
  do not hardcode it.
- **Co-located Nomad Docker GC disabled.** `wanda-nomad` and `cosmo-nomad`
  share one Docker daemon. Nomad's Docker driver reclaims containers it does
  not track on a periodic GC tick; without this, each agent deletes the other
  agent's containers every few minutes (`removed untracked container` in the
  journal, exit 137, then `joining network namespace ... No such container` for
  the pause container). In both `/etc/nomad.d/wanda.hcl` and
  `/etc/cosmo-nomad.d/cosmo-nomad.hcl`, add `container = false` inside the
  existing `plugin "docker" { config { gc { ... } } }` block, validate, and
  restart the agent.
- **Secrets prepared out of band** (never committed or echoed):
  - Databend root password in Nomad variable
    `nomad/jobs/cosmo-databend/credentials` field `root_password` (must match
    the hash used by `cosmo-databend` and, during migration, the legacy
    `~/.omega-bridge/databend-omega.pass`). From a protected terminal/file:
    `nomad var put nomad/jobs/cosmo-databend/credentials root_password=<root_password>`.
  - NATS token at `/home/administrator/.omega-host/nats/token`, mode `0600`,
    owned by `administrator` (for example `openssl rand -hex 32 >` the file
    from a protected shell, then `chmod 0600`; do not paste the token into
    job files or logs).
- **Host prerequisites:** `bun` >= 1.4.4 reachable on the agent user's `PATH`
  (`/usr/local/bin/bun` is in systemd's default `PATH`); the sibling repos
  `/home/administrator/src/repos/gsd-pstack` and
  `/home/administrator/src/repos/agent-swarm`; `/etc/ultrathink/` and
  `/etc/substrate/` env/TLS files; `/home/administrator/.omega-host/connector-token`
  mode `0600`; and passwordless `sudo -n` for the reads those boot pipelines
  perform (available once the systemd drop-in is installed).
- **Release checkout** under `/data/opt/continuum-harness`:

  Repo rules forbid a second clone or worktree of the checkout, so build the
  release by archiving the canonical checkout at the pinned commit:

  ```sh
  sha=$(git -C /home/administrator/src/repos/superintelligence rev-parse --short=12 HEAD)
  sudo install -d -o administrator -g administrator -m 0755 /data/opt/continuum-harness
  sudo install -d -o administrator -g administrator -m 0755 /data/opt/continuum-harness/releases
  mkdir -p /data/opt/continuum-harness/releases/$sha
  git -C /home/administrator/src/repos/superintelligence archive HEAD | \
    tar -x -C /data/opt/continuum-harness/releases/$sha
  ln -sfn /data/opt/continuum-harness/releases/$sha /data/opt/continuum-harness/current
  cd /data/opt/continuum-harness/current && bun install --frozen-lockfile --ignore-scripts
  ```

## Install waves

With `NOMAD_ADDR=http://127.0.0.1:5646` exported for every command below:

### Wave 1 — Disable cross-agent Docker GC, install the raw_exec drop-in

Back up the two agent configs, add `container = false` to each existing
`plugin "docker" { config { gc { ... } } }` block (see Prerequisites), and
install the raw_exec drop-in:

```sh
ts=$(date -u +%Y%m%dT%H%M%SZ)
sudo cp -a /etc/nomad.d/wanda.hcl /etc/nomad.d/wanda.hcl.bak-$ts
sudo cp -a /etc/cosmo-nomad.d/cosmo-nomad.hcl /etc/cosmo-nomad.d/cosmo-nomad.hcl.bak-$ts
# add `container = false` inside each existing docker `gc { ... }` block, then:
sudo nomad config validate /etc/nomad.d/wanda.hcl
sudo nomad config validate /etc/cosmo-nomad.d/cosmo-nomad.hcl
sudo install -m 0644 infra/nomad/agent/zz-continuum-harness.hcl \
  /etc/cosmo-nomad.d/zz-continuum-harness.hcl
sudo nomad config validate /etc/cosmo-nomad.d/cosmo-nomad.hcl \
  /etc/cosmo-nomad.d/zz-continuum-harness.hcl
sudo systemctl restart wanda-nomad
sudo systemctl restart cosmo-nomad
```

Install the systemd capability drop-in only if the unit restricts
`CapabilityBoundingSet` (not needed on the Texas host, where it runs as root
with the full set):

```sh
sudo install -d -m 0755 /etc/systemd/system/cosmo-nomad.service.d
sudo install -m 0644 infra/nomad/agent/cosmo-nomad-continuum-harness.conf \
  /etc/systemd/system/cosmo-nomad.service.d/continuum-harness.conf
sudo systemctl daemon-reload
sudo systemctl restart cosmo-nomad
```

Verify the agent is back and healthy; the drop-in filename sorts after
`cosmo-nomad.hcl`:

```sh
systemctl is-active cosmo-nomad
nomad server members
nomad node status
```

Rollback this wave independently with the drop-in removal commands below.

### Wave 2 — Confirm the data-plane jobs and secrets

If not already running from the Cosmo repo's bundle:

```sh
nomad job run /home/administrator/src/repos/Cosmo/cosmo_host/deploy/nomad/jobs/databend.nomad.hcl
nomad job run /home/administrator/src/repos/Cosmo/cosmo_host/deploy/nomad/jobs/nats.nomad.hcl
```

Confirm the variable and host token exist (without printing values), then:

```sh
nomad var get nomad/jobs/cosmo-databend/credentials >/dev/null
test -s /home/administrator/.omega-host/nats/token
curl -fsS http://127.0.0.1:8000/health
nomad service info cosmo-nats
```

Do **not** pre-create the `CONTINUUM_HARNESS` stream; `Flow.ensureStream()` in
the harness startup creates it (and `continuum_harness` tables) idempotently.

### Wave 3 — Prepare the release checkout

Follow the checkout commands in Prerequisites. The prestart task runs
`bun install --frozen-lockfile --ignore-scripts` in
`/data/opt/continuum-harness/current` on each allocation start.

### Wave 4 — Submit and verify the harness job

```sh
nomad job validate infra/nomad/jobs/continuum-harness.nomad.hcl
nomad job run infra/nomad/jobs/continuum-harness.nomad.hcl
```

Verify the allocation and live endpoints (the port is dynamic; ask Nomad
service discovery for the current address):

```sh
nomad job status continuum-harness
ALLOC=$(nomad job allocs -t '{{ range . }}{{ .ID }}{{ end }}' continuum-harness)
nomad alloc status "$ALLOC"
nomad alloc logs -task install "$ALLOC"
nomad alloc logs -task harness "$ALLOC"
nomad service info continuum-harness
ADDR=$(nomad service info -t '{{ range . }}{{ .Address }}:{{ .Port }}{{ end }}' continuum-harness)
curl -fsS "http://$ADDR/health"   # {"ok":true}
curl -fsS "http://$ADDR/ready"    # {"ok":true} once ledger + flow + cosmo host answer
curl -fsS "http://$ADDR/status"   # value-free namespace, connections, flow
```

The `/status` body should name `continuum_harness`, `CONTINUUM_HARNESS`,
`harness.continuum.>`, the four connections in ADR order (`core`,
`ultrathink`, `substrate`, `swarm`) and stream state; it contains no secrets.
A `503` from `/ready` carries only a fixed, value-free reason:
`ledger_unavailable`, `flow_unavailable`, `cosmo_host_unavailable`, or their
`_and_` combinations (`ledger_and_flow_unavailable`,
`ledger_and_cosmo_host_unavailable`, `flow_and_cosmo_host_unavailable`,
`ledger_and_flow_and_cosmo_host_unavailable`). The live Cosmo host probe
(`GET /connector/tools`) causes `/ready` to fail closed on endpoint migrations
or drift, and `/status` is unchanged.

## Live deployment record (2026-12-31)

Current live state on the Texas host `baremetal-jxyc`: release
`6887a1b23888` (PR #66 merge; `/data/opt/continuum-harness/current` points to
`/data/opt/continuum-harness/releases/6887a1b23888`), `continuum-harness`
job version 3, alloc `9d59865a`, Nomad service `continuum-harness` at
`127.0.0.1:25567`; deployment `e620e976` completed successfully (job spec
unchanged; old alloc `f0b2f06b` stopped complete after the release swap) and
the `service check /ready` is healthy. The deployed alloc env was verified
(`HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`,
`HOME=/home/administrator`). `/health` and `/ready` answer `200 {"ok":true}`
and `/ready` now probes the ledger, flow, and the live Cosmo connector
(`GET /connector/tools`) per request; `/status` lists `core`, `ultrathink`,
`substrate` and `swarm` all `ok: true` with 92 flow messages active at 00:54
UTC, the `CONTINUUM_HARNESS` stream over `harness.continuum.>` and all nine
`continuum_*` tables created in `continuum_harness`. Consolidated live suite:
**16/16 pass, 86 expect(), 131.31s** (boot connections 2, data plane 1,
engine 1, Cosmo Core 12 including the new host readiness probe test). Failure
proof: an unreachable endpoint (`http://127.0.0.1:4000/connector/tools/run`)
and a stale 200 non-connector endpoint (`http://127.0.0.1:29999/status/run`)
both yield `/ready` `503 {"ok":false,"reason":"cosmo_host_unavailable"}`
while `/health` stays `200`; host tool calls also reject stale non-JSON/HTTP
error bodies instead of reporting fake success.

The data plane runs on `cosmo-databend` alloc `5d184ab1` and `cosmo-nats`
alloc `2d584538` (job v3, service address `172.26.64.21:4222`, monitor
`127.0.0.1:21380`); both are stable past Wanda's Docker-GC window after the
`container = false` fix (zero `removed untracked container` entries since the
GC fix). The Cosmo host is `cosmo-host` job v19 alloc `4d33a171` in the Kata
VM (`cosmo-vm`, `10.99.0.10:4000`), reached over the aligned stable tailnet
endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`;
the HOST-BOUND leg uses served `ast_grep` on the Cosmo host connector,
replacing the archived `agentos_fs_list` (`the kept surface is closed` in host
release `17e3dbda`). Full receipt:
`.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md`.

History (superseded): the earlier 2026-12-30 release
`8194276e2b76`/alloc `f0b2f06b` on port `21937` ran the consolidated live
suite at **15/15 pass, 85 expect(), 135.13s** (boot connections 2, data plane
1, engine 1, Cosmo Core 11). Before that, alloc `00acd8d2` on port `29909` was
replaced after a stale orphan process held that port and caused `EADDRINUSE`;
alloc `9aa252ca` on port `31685` (job v2, deployment `f93f3b8a`) used the
transient host-mapped connector `http://127.0.0.1:30010/connector/tools/run`
and was replaced by job v3 once the Cosmo host moved into the Kata VM (host
loopback 4000 no longer mapped; Nomad host-mapped port is dynamic,
30010→20123→25321) and `HARNESS_COSMO_URL` was aligned to the stable tailnet
endpoint.

## Rollback

Stop the harness (the task gets SIGTERM, stops the HTTP server and drains the
flow; Nomad deregisters the service and releases its dynamic port):

```sh
nomad job stop continuum-harness
```

If `raw_exec` and the lifted capability bounding set are no longer needed,
remove the drop-ins and restart the agent; the base Cosmo config is restored
(no data-plane or Cosmo host jobs are affected):

```sh
sudo rm /etc/cosmo-nomad.d/zz-continuum-harness.hcl
sudo rm /etc/systemd/system/cosmo-nomad.service.d/continuum-harness.conf
sudo systemctl daemon-reload
sudo systemctl restart cosmo-nomad
```

The release checkout under `/data/opt/continuum-harness` can stay for a retry
or be removed once no allocation uses it. The Nomad Databend variable and
the host NATS token are external to this bundle and are left untouched.
