# Phase 24: Cosmo Core on Nomad

## Goal

The Continuum Harness Cosmo Core runs as a long-lived service and deploys onto the Cosmo Nomad estate as a cluster bundle with health probes, secrets templates, runbook and tests.

## Waves

| Wave | Work | Plane |
| --- | --- | --- |
| 5 | Harness HTTP service entry (`/health`, `/ready`, `/status`) and executable `serve.ts` | CONTINUUM-86 |
| 5 | Nomad agent drop-ins and `continuum-harness` job bundle | CONTINUUM-87 |
| 5 | Deployment runbook, service tests and bundle drift tests | CONTINUUM-88 |

## Decisions

- **HITL decision, default applied:** deploy on the Cosmo estate's separate `cosmo-nomad` agent (datacenter `cosmo`, loopback API `127.0.0.1:5646`, ACL off, user `administrator`).
- **raw_exec amendment:** the harness boot connections need host loopback, `/etc` service env files read through `sudo -n`, and sibling checkouts, so the bundle adds `agent/zz-continuum-harness.hcl` (sorts after `cosmo-nomad.hcl`, allowlist `docker,raw_exec`, raw_exec enabled) and `agent/cosmo-nomad-continuum-harness.conf` (`CapabilityBoundingSet=~`) rather than moving the harness into a container.
- **Data plane:** cosmo-databend on static port `8000` (user `root`, no role; password from Nomad var `nomad/jobs/cosmo-databend/credentials` field `root_password` rendered to `secrets/databend.pass`), cosmo-nats discovered via `nomadService "cosmo-nats"` (token rendered from the 0600 host file to `secrets/nats.token`). `Flow.ensureStream()` creates `CONTINUUM_HARNESS`; pre-creation is optional.
- **No literal secrets** anywhere; probes emit value-free reasons; `/status` returns namespace constants, the four boot connection entries in ADR order and flow info.
- `shutdown_delay = "10s"` deregisters `/ready` before SIGTERM drains the flow.
- **Live Cosmo host readiness probe:** `/ready` probes the live Cosmo host connector surface per request via the sibling `GET /connector/tools` URL (stripping `/run` from `HARNESS_COSMO_URL`), reading the token in-pipeline and validating surface `omega-host-connector/1.0.0` with a tools array under a 2s curl timeout (3s guard). It fails closed with `cosmo_host_unavailable` (or `_and_` combinations) on unreachable, unauthorized, non-JSON/HTML/404, redirects or wrong surface/stale endpoints, catching host endpoint migrations automatically.

## Verification

- `bun test packages/continuum/test/service.test.ts packages/continuum/test/nomad-bundle.test.ts`
- `bun test packages/continuum/test/transport.test.ts packages/continuum/test/service.test.ts`
- `bun --cwd=packages/continuum run test`
- `bun --cwd=packages/continuum run check:types`
- `nomad config validate /data/administrator/src/repos/Cosmo/cosmo_host/deploy/nomad/agent/cosmo-nomad.hcl infra/nomad/agent/zz-continuum-harness.hcl`
- `nomad job validate infra/nomad/jobs/continuum-harness.nomad.hcl`
- `bun scripts/continuum/check-no-loops.ts`
