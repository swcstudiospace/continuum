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
  the API is loopback-only on a single-user host, and it runs as the
  `administrator` user. This bundle adds two drop-ins to that agent; it does
  not replace or edit the base config.
- **Why `raw_exec`.** The harness boot connections are host-bound surfaces:
  Core runs a registry script in the sibling repo `gsd-pstack`, Swarm runs its
  live script in the sibling repo `agent-swarm`, Ultrathink and Substrate are
  reached on host loopback (`https://127.0.0.1:8795/mcp`,
  `http://127.0.0.1:7410/mcp`) reading their `/etc/ultrathink/ultrathink.env`
  and `/etc/substrate/substrate.env` files (plus TLS files) through passwordless
  `sudo -n` pipelines, and the Cosmo host connector is reached at
  `http://cosmo-vm:4000/connector/tools/run` with its token read from
  `~/.omega-host/connector-token`. A container cannot see host loopback,
  `/etc`, the host user's `sudo -n` policy, or the sibling checkouts.
  `raw_exec` runs the task as the same `administrator` user as the agent, so
  those paths and credentials work unchanged. The agent drop-in
  `agent/zz-continuum-harness.hcl` sorts after `cosmo-nomad.hcl`, overrides
  `client.options["driver.allowlist"]` to `docker,raw_exec` (Docker stays for
  the data-plane jobs), and enables `plugin "raw_exec" { config { enabled = true } }`.
- **Systemd capability drop-in.** The base `cosmo-nomad.service` restricts
  `CapabilityBoundingSet=CAP_NET_ADMIN CAP_SYS_ADMIN`. That bounding set is
  inherited by descendants, so the setuid `sudo -n` helper used by the boot
  connections cannot gain the capabilities it needs and fails. The drop-in
  `agent/cosmo-nomad-continuum-harness.conf` sets `CapabilityBoundingSet=~`,
  which resets the bounding set to the full available capability set and
  undoes the base unit's restriction while leaving ambient capabilities and
  the rest of the unit unchanged. Install it as
  `/etc/systemd/system/cosmo-nomad.service.d/continuum-harness.conf`.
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
  - `GET /ready` — `200` only when the ledger answers a `SELECT 1` probe and
    `flow.streamInfo()` succeeds; otherwise `503` with a fixed, value-free
    reason (never a raw error).
  - `GET /status` — the `continuum_harness` database, `CONTINUUM_HARNESS`
    stream and `harness.continuum.>` subjects constants, the four boot
    connection entries (already value-free), and the flow stream info.
  - Any other path — `404` JSON.
  The task binds `HARNESS_SERVICE_HOST=${NOMAD_IP_http}` on
  `HARNESS_SERVICE_PORT=${NOMAD_PORT_http}` and registers the Nomad service
  `continuum-harness` with an HTTP check on `/ready`. SIGTERM/SIGINT stop the
  server and drain the flow (`kill_signal = "SIGTERM"`, `kill_timeout = "30s"`).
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
  | `OMEGA_DATABEND_URL` | `http://127.0.0.1:8000` | `cosmo-databend` query static port |
  | `OMEGA_DATABEND_USER` | `root` | Databend root principal |
  | `OMEGA_DATABEND_ROLE` | `""` (empty → role `null`, no `role` sent) | root principal uses its default roles |
  | `OMEGA_DATABEND_PASSWORD_PATH` | `${NOMAD_SECRETS_DIR}/databend.pass` | rendered `nomadVar` password template |
  | `OMEGA_NATS_URL` | `nats://<cosmo-nats .Address>:<cosmo-nats .Port>` | `env = true` template with `nomadService "cosmo-nats"` |
  | `OMEGA_NATS_TOKEN_PATH` | `${NOMAD_SECRETS_DIR}/nats.token` | rendered host-file token template |
  | `HARNESS_COSMO_URL` | `http://cosmo-vm:4000/connector/tools/run` | Cosmo host connector surface |
  | `HARNESS_SERVICE_HOST` | `${NOMAD_IP_http}` | Nomad host port `http` (`127.0.0.1` with the agent's `network_interface = "lo"`) |
  | `HARNESS_SERVICE_PORT` | `${NOMAD_PORT_http}` | Nomad dynamic port `http` |

  The default endpoint and path values in the config helpers
  (`dataPlaneConfig`, `bootConnectionsConfig`, `cosmoTransportConfig`) are a
  documented decision recorded separately; this deployment overrides only the
  variables above and leaves the boot-connection defaults (sibling repos,
  loopback Ultrathink/Substrate surfaces and `/etc` files) in place.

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
  (`curl -fsS http://127.0.0.1:8000/v1/health`) and `cosmo-nats`
  (`nomad service info cosmo-nats`). `cosmo-nats` must be registered before
  the harness's `nomadService` template can render `OMEGA_NATS_URL`.
- **Cosmo host reachable** as `http://cosmo-vm:4000` (the `cosmo-host` job
  from the Cosmo bundle, over the tailnet) for `HARNESS_COSMO_URL`.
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

  ```sh
  sudo install -d -o administrator -g administrator -m 0755 /data/opt/continuum-harness
  sudo install -d -o administrator -g administrator -m 0755 /data/opt/continuum-harness/releases
  sudo -u administrator git clone <continuum-repo-url> /data/opt/continuum-harness/releases/<commit>
  sudo -u administrator git -C /data/opt/continuum-harness/releases/<commit> checkout --detach <commit>
  sudo -u administrator ln -sfn releases/<commit> /data/opt/continuum-harness/current
  ```

## Install waves

With `NOMAD_ADDR=http://127.0.0.1:5646` exported for every command below:

### Wave 1 — Install the agent and systemd drop-ins

```sh
sudo install -m 0644 infra/nomad/agent/zz-continuum-harness.hcl \
  /etc/cosmo-nomad.d/zz-continuum-harness.hcl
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
curl -fsS http://127.0.0.1:8000/v1/health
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
curl -fsS "http://$ADDR/ready"    # {"ok":true} once ledger + flow answer
curl -fsS "http://$ADDR/status"   # value-free namespace, connections, flow
```

The `/status` body should name `continuum_harness`, `CONTINUUM_HARNESS`,
`harness.continuum.>`, the four connections in ADR order (`core`,
`ultrathink`, `substrate`, `swarm`) and stream state; it contains no secrets.
A `503` from `/ready` carries only a fixed reason (`ledger_unavailable`,
`flow_unavailable`, or `ledger_and_flow_unavailable`).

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
