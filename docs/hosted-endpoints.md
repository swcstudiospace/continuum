<p align="center"><img src="../assets/brand/doc-header.svg" alt="Continuum" width="100%"></p>

# Hosted Endpoints (Upstream Compatibility Defaults)

This inventory lists every remaining hosted endpoint tied to upstream Oh My Pi / Stencil Labs in
first-party source. It is the canonical endpoint register for the Continuum brand rename: the
hosts remain upstream-owned compatibility defaults until Continuum operates its own services.

Related references:

- [Environment Variables](./environment-variables.md) — runtime configuration and endpoint overrides
- [Session Operations, Export, Share, Fork, Resume](./session-operations-export-share-fork-resume.md)
- [Stream](./stream.md), [Collab](./collab.md), [Models](./models.md)

## Default owner decision

The blocking question — whether Continuum should replace upstream Oh My Pi/Stencil endpoints in
this phase — has the following default answer, applied and recorded:

```text
Decision: keep upstream Omp/Stencil endpoints as compatibility defaults until Continuum
operates its own hosts. Introduce no new Continuum-owned hosts in this phase.

Guardrails:
- Every endpoint below remains an upstream/Stencil host by default; override mechanisms are
  preserved where they exist and no endpoint is silently repointed to an invented origin.
- Export asset origin (W7 FLIP-PROOF row 7): accept upstream hosting for now. The
  marked/highlight SRI pins were verified hash-identical against upstream bytes at W6; the
  packaged viewer URL derives from the same build-service origin as the updater.
- The RPC wire JSON-schema `$id` (`https://omp.sh/schemas/rpc-wire.json`) is a retained
  protocol identifier, not a fetched endpoint.
- Compatibility `rename:keep` keys (process name, headers, stored keys) are intentional and
  remain untouched.
- No wire schema `$id`, `rename:keep` key, or KDL rule is changed by this wave.
```

## Inventory

| Endpoint | Definition (file:line) | Override | Visibility | Owner |
| --- | --- | --- | --- | --- |
| `https://build.stencil.so` — updater/version/build service | `packages/coding-agent/src/cli/build-service.ts:44` (`DEFAULT_BUILD_URL`), `:52` (`buildServiceUrl()`) | `CONTINUUM_BUILD_URL` (trailing slashes trimmed) | Runtime: update checks, binary takeover, ABKit download | Upstream / Stencil Labs (host); Continuum runtime owns client and override |
| `https://build.stencil.so/web/omp/<VERSION>/<file>` — packaged export viewer URL | `packages/coding-agent/src/export/html/index.ts:52` (derived from `buildServiceUrl()`) | `CONTINUUM_BUILD_URL` via shared `buildServiceUrl()` | Runtime: packaged/compiled HTML exports | Upstream / Stencil Labs (host); Continuum runtime owns URL derivation |
| `https://stencil.so/assets/omp/marked.333561b9.js` — export viewer Markdown library | `packages/coding-agent/src/export/html/index.ts:56` | None (SRI-pinned upstream asset) | Runtime/public: exported HTML documents | Upstream / Stencil Labs (host); W7 row 7 accepts upstream hosting |
| `https://stencil.so/assets/omp/highlight.837a6fa5.js` — export viewer syntax highlighter | `packages/coding-agent/src/export/html/index.ts:58` | None (SRI-pinned upstream asset) | Runtime/public: exported HTML documents | Upstream / Stencil Labs (host); W7 row 7 accepts upstream hosting |
| `https://cloud.stencil.so` — Stencil Cloud API / model provider | `packages/catalog/src/compat/rules/providers/stencil.kdl:16`; `packages/catalog/src/wire/stencil-cloud.ts:36` (`stencilCloudOrigin()`), `:69` (`stencilCloudUrl()`) | `STENCIL_CLOUD_URL`; also `STENCIL_SEARCH_URL` and `STENCIL_SPOTLIGHT_URL` for their endpoints | Runtime: models, inference, usage, search, spotlight, System One | Upstream / Stencil Labs (host); Continuum runtime owns client and overrides |
| `https://api.stencil.so` — Stencil API / OAuth base | `packages/catalog/src/compat/rules/auth/stencil.kdl:15` | `STENCIL_BASE_URL` | Runtime: Stencil auth/login | Upstream / Stencil Labs (host); Continuum runtime owns KDL/env override |
| `https://auth.stencil.so` — Stencil OIDC issuer | `packages/catalog/src/compat/rules/auth/stencil.kdl:18`; client id `omp` at `:14` | `STENCIL_AUTH_URL`; client id via `STENCIL_CLIENT_ID`; redirect via `STENCIL_REDIRECT_URI` | Runtime: OAuth code + PKCE login and refresh | Upstream / Stencil Labs (host); Continuum runtime owns client and overrides |
| `https://catalog.stencil.so/models.json.zstd` — models.dev catalog mirror | `packages/catalog/src/provider-models/openai-compat.ts:105` (`MODELS_DEV_URL`) | None in runtime constant (fetched via catalog refresh) | Runtime: background catalog refresh; build: `generate-models` fetch | Upstream / Stencil Labs (host); Continuum runtime owns catalog client |
| `wss://my.omp.sh` — collab relay | `packages/wire/src/index.ts:574` (`DEFAULT_RELAY_URL`); wired through `packages/coding-agent/src/collab/settings.ts:10` | `collab.relayUrl` setting; inline `/collab` relay | Runtime/public: `/collab` sessions and guest links | Upstream / Stencil Labs (host); Continuum runtime owns setting |
| `https://my.omp.sh/s` — session share server/viewer | `packages/wire/src/index.ts:577` (`DEFAULT_SHARE_URL`); wired through `packages/coding-agent/src/commands/settings.ts:9` | `share.serverUrl` setting | Runtime/public: `/share` upload and viewer links | Upstream / Stencil Labs (host); Continuum runtime owns setting |
| `https://skills.omp.sh` — Skillshare registry | `packages/wire/src/skillshare.ts:18` (`DEFAULT_SKILLS_URL`); OIDC audience identifier `skills.omp.sh` at `:72`; wired through `packages/coding-agent/src/extensibility/settings.ts:39` | `skills.registryUrl` setting; `--registry` flag; `SKILLS_TOKEN`/Stencil credential for mutations | Runtime/public: `continuum skill` install/search/publish | Upstream / Stencil Labs (host); Continuum runtime owns client and setting |
| `https://live.omp.sh` — live stream and clip server | `packages/wire/src/stream.ts:17` (`DEFAULT_STREAM_URL`); wired through `packages/coding-agent/src/stream/settings.ts:12` | `stream.serverUrl` setting; `--server` flag on `continuum stream`/`continuum clip` | Runtime/public: `continuum stream` channels and `continuum clip` uploads | Upstream / Stencil Labs (host); Continuum runtime owns client and setting |
| `https://qa.omp.sh/v1/grievances` — auto-QA grievance endpoint | `packages/coding-agent/src/tools/settings.ts:1547` (default of `dev.autoqaPush.endpoint`) | `dev.autoqaPush.endpoint` setting; `dev.autoqaPush.token` credential; consent-gated first report | Runtime: opt-in/consent-gated tool issue pushes (`report_issue`, `continuum grievances push`) | Upstream / Stencil Labs (host); Continuum runtime owns consent gate and settings |
| `https://omp.sh/schemas/rpc-wire.json` — RPC wire JSON-schema `$id` | `packages/coding-agent/src/modes/rpc/wire/index.ts:204`; generated copy `packages/coding-agent/src/modes/rpc/wire/rpc-wire.schema.json:3` | None | Protocol identifier (not fetched) | Continuum runtime owner (retained upstream-origin identifier) |
| Package metadata `author.url: https://stencil.so` | `package.json:6`; `packages/*/package.json` (author/contributor URLs; e.g. `packages/agent/package.json:7`, `packages/ai/package.json:21`, `packages/coding-agent/package.json:20`) | None | Package metadata / attribution | Upstream / Stencil Labs (metadata attribution); Continuum owns package manifests |
| `https://omp.sh` — Homebrew formula homepage; skill/extension example homepages | `scripts/ci-update-brew-formula.ts:27` (`HOMEPAGE`); examples at `docs/skills/examples/*/package.json:5` and `packages/coding-agent/examples/extensions/with-deps/package.json:4` | None | Build metadata (brew formula) / example package metadata | Upstream / Stencil Labs (homepage destination); Continuum runtime owns formula generator and examples |
| `https://github.com/can1357/oh-my-pi/releases/download` — Homebrew release mirror | `scripts/ci-update-brew-formula.ts:31` (`RELEASE_DOWNLOAD_URL`) | None | Build metadata (brew formula mirror stanza) | Upstream / Stencil Labs (host); Continuum runtime owns formula generator |
| `https://build.stencil.so` — CI release upload and brew formula inputs | `scripts/ci-build-upload.ts:62` (`SERVICE_URL`; `AUDIENCE` derived from its host at `:63`); `scripts/ci-update-brew-formula.ts:26` (`SERVICE_URL`) | `BUILD_URL` (trailing slashes trimmed) | Build/CI: release publish, signed manifest upload, formula generation | Upstream / Stencil Labs (host); Continuum runtime owns CI scripts and override |

## Guardrails for future changes

- Repoint an endpoint only together with an operational Continuum host, override docs, and tests;
  do not hard-code a new origin in one call site.
- Keep SRI hashes for export assets verified against whatever bytes the origin serves; changing
  the origin requires regenerating `viewer.generated.json`, notices, and the tiny-loader proof.
- Keep protocol identifiers (`$id`, OIDC audiences, header keys, stored keys) stable unless a
  versioned protocol migration explicitly includes them.
- Document new hosted endpoints in this file and their overrides in
  [Environment Variables](./environment-variables.md).
