# Phase 15 — W6 UI Redesign: Omp-Derived Visual Patterns Removed (SI-49)

Wave record for the Cosmo Core Integration programme (15-PLAN.md). Executed
2026-12-30 by a Muse seat in the Texas /data scratch clone
`/data/administrator/scratch/continuum-cosmo-core-w6`, branch `w6/ui-redesign`
at canonical `15fb7075`.

## Gates

- Realm: FRESH PASS for this lane — receipt
  `superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w6.json`
  (labelled_mcp_probe outcome='done', all checks ok, probe-attributed tool
  calls 297→299, muse-ssh attached=154). A designated session was already
  live (another actor's hold — used, not released). The W5 PASS did not
  carry forward.
- Governor: advisory PASS, lane
  `continuum-cosmo-core-integration-20261230-w6` (load1 230.34, build
  procs 112, window CLOSED — advisory per the owner's 2026-12-30 03:13
  lift); released at phase end.
- Canonical verified HEAD == origin/main ==
  `15fb7075b218597b03150ca86fd1751a4097fc6b` before cloning; the
  execution-risk check did not fire on this lane's clone.
- Housekeeping from W5 discharged in this PR: the W5 record's merge
  placeholder in 15-PLAN.md now reads PR #50 / merge `15fb7075`.

## Scope rule applied

The commission default recorded in 15-PLAN.md governs: **remove
Omp-derived visual patterns only — nothing further invented.** No new
design, layout, theme or branding was created. Surfaces the W1 census
did not inventory (§2(d): packages/tui 261 files + packages/collab-web
116 files = 377, plus the three provenances the census names as W6's
removal inventory) were not redesigned. Attribution and provenance
statements (README credit lines, NOTICE, docs lineage) are MIT
attribution, not visual patterns, and are retained untouched.

## Inventory method

Tree-wide greps over the two inventoried packages and the export code
for: `oh-my-pi` / `Oh My Pi` / wordmark `omp`, `stencil.so`,
`cdn.stencil.so`, `build.stencil.so`, `can1357`, brand/splash/logo
assets, theme data, and Omp-named persistence keys; plus the census's
three named provenances checked one by one. Findings and verdicts per
surface follow.

## Per-surface verdicts

### 1. packages/tui (261 files) — NO CHANGE (no Omp visual pattern found)

Zero Omp wordmarks, brand glyphs, stencil references or Omp-named
keys anywhere in `packages/tui/src`. The theme system
(`src/theme/data/{dark,light,defaults,symbols}.json`) is generic
palette/symbol data with no Omp identity. What the TUI inherits from
Oh My Pi is code architecture — the Pi lineage the census records as
RETAINED — not a visual pattern removable under the removal-only
default; replacing the inherited layout would be inventing a design,
which the commission forbids. Verdict: nothing to remove; recorded,
not silently passed over.

### 2. packages/collab-web (116 files) — CHANGED (persistence-key naming)

The surface was already Continuum-branded end to end (page title,
Open Graph, manifest, favicons all verified as Continuum). The
Omp-derived residue was naming inside the guest client's own
persistence:

- Theme store key `omp-collab-theme` → `continuum-collab-theme`
  (`src/lib/theme.ts`), with a one-time migration: on first load a
  stored legacy value is copied to the new key, so no guest loses
  their chosen theme. The pre-paint bootstrap in `index.html` reads
  the new key first and falls back to the legacy key.
- Guest name key `omp.collab.name` → `continuum.collab.name`
  (`src/app.tsx`); reads fall back to the legacy key, writes go to
  the new key only.

Proof: typecheck clean (181 files); package tests 45 pass / 0 fail
(bun) + 58 pass (rstest, 4 files); production build succeeds and the
built `dist/index.html` carries the new key as primary with exactly
one legacy-key occurrence (the fallback read); both changed files
pass oxfmt 0.80.0 + the repo `.oxfmtrc.json` (checked on an
AVX2-capable machine — the Texas CPU SIGILLs oxfmt, per the standing
W2/W3/W5 condition).

### 3. HTML export surface (census provenance 2) — PARTIAL: key renamed; hosting retained with reason

Code: `packages/coding-agent/src/export/html/` (the surface the
census names; the viewer itself is built from packages/collab-web).

- **Removed:** the export theme persistence key `omp-export-theme` →
  `continuum-export-theme` in `template.html.txt` (pre-paint
  bootstrap) and `template.js` (viewer), with legacy-key fallback
  reads in both, so previously exported files keep a returning
  reader's theme.
- **Retained with reason — the stencil.so hosting.** Exported
  documents load `marked` 15.0.4 and `highlight.js` 11.9.0 from
  `https://stencil.so/assets/omp/…` (SRI-pinned; licence texts in
  `packages/coding-agent/THIRD-PARTY-NOTICES.txt`), and packaged
  (non-checkout) exports load the viewer itself from
  `https://build.stencil.so/web/omp/<VERSION>/…`. This is upstream
  Omp/Stencil hosting of the Harness's own visual surface — an
  Omp-derived dependency, recorded plainly. It is not removable
  inside W6's authority: the repo's recorded design is a *tiny
  loader* — packaged export HTML is pinned under 3072 bytes by
  `export-html-template.test.ts`, dist bundles are single-file, and
  the pack test forbids `dist/` library sidecars — so inlining the
  libraries would break a deliberate, test-pinned design (a redesign,
  not a removal); and no Continuum asset origin exists to repoint to
  (docs/environment-variables.md records that the build service
  publishes upstream Oh My Pi releases, not Continuum's). Vendoring
  feasibility is proven for the day an origin exists: on 2026-12-30
  both pinned files were fetched and their sha256 digests match the
  template's SRI hashes exactly (marked: 28,804 bytes,
  `MzVhuUicTTOmBQF03OgI9HBhlGcICMhDRSPIdD9aYmM=`; highlight.js:
  121,727 bytes, `g3pvpbDHNrUrveKythkPMF2j/J7UFoHbUyFQcFe1yEY=`).
  → carried to W7 as a FLIP-PROOF/deployment row (row 7 below).

Proof: `export-html-template.test.ts` — the seat-local run waits on the clone's native-addon build (the template import chain loads continuum_natives; build in progress at PR time under Texas load) — CI's Native addon + coding-agent test legs are the deciding run for this file, and the seat-local result is recorded in the scaffold record when the build lands. The
test's pinned assertions on the retained hosting (stencil URLs,
integrity format, tiny loader) still hold by design; its assertions
were not weakened.

### 4. README captures (census provenance 1) — CHANGED

Removed all eight feature-section poster embeds and their eight
companion "Watch the capture" links served from
`https://cdn.stencil.so/omp/clips/…` (dap, ttsr, irc, advisor,
collab, web, conflict, codemod) — 16 content lines, 32 diff lines
with the doubled blank lines collapsed. The README no longer presents
upstream-hosted captures of the upstream UI as this product's visual
gallery. Retained: the repo's own tracked captures under `assets/`,
and the provenance sentences themselves (the "recorded on upstream
Oh My Pi" disclosure and the MIT credit lines) — attribution is
provenance, not a visual pattern. Post-change grep: zero
`cdn.stencil.so` references in README.md.

### 5. `.omp/robo/` (census provenance 3) — RETAINED WITH REASON

`scripts/rename/rules.ts` records the deliberate estate decision:
"`.omp/robo`, which an external bot reads" is a never-move path.
It is upstream-shaped automation configuration (build.toml,
philosophy.md, pr_review_rubric.md, triage_rules.md,
release_notes.md), not a visual pattern, and removing or renaming
it would break the external bot that reads it. Retained; the census
provenance is dispositioned here, not silently dropped.

## Skills `omp` group provenance review (census §3 — 18 skills, ADAPT)

Method: every `packages/continuum/skills/omp/*/SKILL.json` read;
carry note and description class extracted per skill; group LICENSE
read; pack integrity re-verified through the W5 reader (continuum
package suite, below). **All 18 bodies carry the provenance note**
("Carried from https://github.com/can1357/oh-my-pi.git (MIT). Tool
and command names in it are that project's: use this host's own, and
its approval rules."), and the group LICENSE is the MIT licence
(Copyright (c) 2025 Mario Zechner; (c) 2025-2026 Can Bölük;
(c) 2026 Stencil Labs, Inc.). What carried is **prompt text only** —
the descriptions state per pack that the TypeScript command code
does not carry.

| Skill | Class (per its own description) | Carries |
| --- | --- | --- |
| annotate | Omp bundled product command pack | prompt text only |
| ci-green | Omp bundled product command pack | prompt text only |
| review | Omp bundled product command pack | prompt text only |
| cleanup | Omp repo-local command pack | prompt text only |
| fix-issues | Omp repo-local command pack | prompt text only |
| release | Omp repo-local command pack | prompt text only |
| review-prs | Omp repo-local command pack | prompt text only |
| triage | Omp repo-local command pack | prompt text only |
| frontmatter | Omp agent-definition prompt pack | prompt text only |
| model-mention | Omp agent-definition prompt pack | prompt text only |
| task | Omp agent-definition prompt pack | prompt text only |
| init | command prompt (AGENTS.md generation) | prompt text only |
| reviewer | agent prompt (code review specialist) | prompt text only |
| scout | agent prompt (codebase research) | prompt text only |
| security-reviewer | agent prompt (read-only security review) | prompt text only |
| semantic-compression | prompt pack (prose re-encoding) | prompt text only |
| system-prompts | prompt pack (system-prompt house style) | prompt text only |
| tool-prompt-optimization | prompt pack (tool-description tuning) | prompt text only |

Findings:

- Provenance is clean and self-declaring: upstream
  can1357/oh-my-pi, MIT, prompt-text-only, with the adaptation note
  already riding in every body. The census ADAPT classification is
  confirmed accurate — these are not estate-authored skills and are
  not represented as such anywhere in the pack.
- The adaptation obligation is the one the bodies already state:
  tool and command names inside are Oh My Pi's; a host executing
  them substitutes its own names and approval rules. Two bodies
  reference companions that did **not** carry, and say so in place:
  `system-prompts` points at `small-models.md` ("not carried");
  `tool-prompt-optimization`'s probe script references
  `@oh-my-pi/pi-ai` (the script does not carry — prompt text only).
  Recorded as adaptation notes, not defects.
- Disposition: **retain all 18 as data, unchanged.** The W5 pack is
  byte-frozen (`.gitattributes` + per-file sha256 index); W6 made no
  pack edit, and the continuum package suite re-verifies pack
  integrity over all 529 files (167 pass / 15 skip / 0 fail —
  identical to the W5 baseline). Removal of the group was not
  directed by the commission — the census assigns W6 the provenance
  *review*, and the review's outcome is that the ADAPT
  classification and the in-body carry notes are the correct,
  sufficient provenance treatment.

## FLIP-PROOF rows as they now stand for W7

Rows 1–6 are W5's, carried unchanged (full text in
15-W5-COSMO-CORE-PORT.md):

1. The 25 prepared tools' host-surface live proof at the release flip.
2. The books/storefront native re-host decision.
3. `dispatch`'s Session Provider seam wiring.
4. `forge_run` native wiring.
5. A continuum-native LSP client over a spawned server.
6. W2's `omega_plane` grant follow-up.
7. **(new, W6) Export asset origin.** Exported session HTML loads
   marked/highlight.js from `stencil.so/assets/omp` and packaged
   exports load the viewer from `build.stencil.so/web/omp`. At
   deployment, either stand up a Continuum asset origin and repoint
   the three URLs (vendored bytes verified hash-identical to the
   SRI pins — §3 above), regenerating `viewer.generated.json` and
   the notices, or record the owner's acceptance of upstream
   hosting. The tiny-loader design (< 3072-byte packaged exports)
   is the constraint that makes this an origin decision, not a
   code removal.

## Proof summary

- collab-web: typecheck clean (181 files); bun tests 45/0; rstest
  58 pass; production build OK; built index.html verified for the
  key change; oxfmt 0.80.0 clean on both changed TS files.
- Export surface: the seat-local run waits on the clone's native-addon build (the template import chain loads continuum_natives; build in progress at PR time under Texas load) — CI's Native addon + coding-agent test legs are the deciding run for this file, and the seat-local result is recorded in the scaffold record when the build lands.
- Continuum package (pack integrity + W2–W5 surface regression):
  167 pass / 15 skip / 0 fail (W5 baseline identical).
- Loop gate: 0 repo-wide (`bun scripts/continuum/check-no-loops.ts`).
- README: zero remaining `cdn.stencil.so` references; diff is
  deletions only.

## W7 starting state

Canonical at this wave's merge (see 15-PLAN.md W6 record). W7
(Deployment & proof, SI-50) starts from: W5's six FLIP-PROOF rows
plus W6's row 7 (export asset origin); the live end-to-end proof and
the closing census re-run per 15-PLAN.md. No W6 surface awaits
further redesign work: packages/tui and .omp/robo are dispositioned
above, collab-web and the export theme keys are landed, and the
README gallery no longer hot-links upstream captures.
