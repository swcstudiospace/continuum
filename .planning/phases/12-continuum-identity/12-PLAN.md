# Phase 12 plan

Shared contract: brand + naming rules handed to every worker. Workers edit only; the orchestrator verifies at join.

## Wave 1 (parallel, disjoint paths)

| Unit | Scope |
| ---- | ----- |
| brand | `scripts/brand/`, `assets/brand/`, icons and favicons, `docs/brand.md` |
| tui-mark | welcome, splash, wizard backdrop, tips |
| tui-motion | themes, spinners, shimmer, their defaults and `DEFAULT_CHANGES` |
| copy-cli / copy-core / copy-ui / copy-prompts / copy-apps | product name and commands in user-facing strings, with their tests |
| license | LICENSE/NOTICE, manifests, nix, Docker, `--license`, cargo-deny/about |
| readme-en / readme-zh | root READMEs |
| docs ×4 | `docs/**` |
| docs-repo | package/SDK/infra READMEs, CONTRIBUTING, SECURITY, PR template |
| site-shell / site-docs ×2 | `site/` |

## Wave 2

Orchestrator: CHANGELOG entries, gates, visual check.
