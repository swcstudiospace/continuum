# Phase 18 — 18-2 Endpoint Inventory and Owner Decision

## Question

Should this phase replace the remaining upstream Oh My Pi / Stencil Labs hosted endpoints with
Continuum-owned hosts, or retain them as compatibility defaults?

## Default answer applied

The default owner decision is recorded in
[docs/hosted-endpoints.md](../../../docs/hosted-endpoints.md):

- Keep upstream endpoints as compatibility defaults until Continuum operates its own hosts;
  introduce no new Continuum-owned hosts in this phase.
- Accept upstream hosting for the export asset origin (W7 FLIP-PROOF row 7) for now; the
  marked/highlight SRI pins were verified hash-identical at W6.
- Retain the RPC wire JSON-schema `$id` as a protocol identifier.
- Keep compatibility `rename:keep` keys (process name, headers, stored keys) intentional and
  untouched.

The full endpoint table (definition file:line, override, visibility, owner) lives in
[docs/hosted-endpoints.md](../../../docs/hosted-endpoints.md) and is not duplicated here.

## Inventory summary

The canonical inventory covers: `build.stencil.so` update/version/build service and the packaged
export viewer URL (now derived from `buildServiceUrl()`); `stencil.so/assets/omp/{marked,highlight}`
SRI-pinned export libraries; `cloud.stencil.so` (`STENCIL_CLOUD_URL`, KDL base URL);
`api.stencil.so`/`auth.stencil.so` (`STENCIL_BASE_URL`, `STENCIL_AUTH_URL`,
`STENCIL_CLIENT_ID`); `catalog.stencil.so/models.json.zstd`; `my.omp.sh` relay and `/s` share
service (`collab.relayUrl`, `share.serverUrl`); `skills.omp.sh` (`skills.registryUrl` and OIDC
audience); `live.omp.sh` stream/clip (`stream.serverUrl`); consent-gated
`qa.omp.sh/v1/grievances` (`dev.autoqaPush.endpoint`); the `omp.sh` JSON-schema `$id`; package
metadata URLs and Homebrew homepage/release metadata.

## Changes in this wave

- `packages/coding-agent/src/export/html/index.ts` — packaged export viewer URL derives from
  `buildServiceUrl()` (imported from `../../cli/build-service`) instead of the hard-coded
  `https://build.stencil.so`. Default output is unchanged
  (`https://build.stencil.so/web/omp/<VERSION>/<file>`), and the `marked`/`highlight` URLs and
  integrity pins are unchanged.
- `packages/coding-agent/test/export-html-template.test.ts` — added an isolated subprocess test
  that sets `CONTINUUM_BUILD_URL` for the packaged probe and asserts the viewer URL uses that
  origin while the shared libraries remain on `stencil.so` with their integrity pins; extended
  the bundle stub with `$env` so `buildServiceUrl()` resolves the subprocess environment.
- `scripts/ci-build-upload.ts` — `AUDIENCE` is derived from `new URL(SERVICE_URL).host` instead
  of the hard-coded `build.stencil.so`; behavior is identical for the default URL.
- `docs/provider-quirks.md` — corrected the stale OpenRouter `HTTP-Referer` header doc to match
  `APP_URL` in `packages/utils/src/dirs.ts`
  (`https://swcstudiospace.github.io/continuum/`); other header docs left accurate.
- `docs/hosted-endpoints.md` — created the canonical inventory and fenced decision/guardrails.

No wire schema `$id`, `rename:keep` key, or KDL rule was changed.

## Verification commands (orchestrator)

```bash
bun test packages/coding-agent/test/export-html-template.test.ts
bun test packages/coding-agent/test/cli/build-service.test.ts
bun scripts/continuum/check-no-loops.ts
```
