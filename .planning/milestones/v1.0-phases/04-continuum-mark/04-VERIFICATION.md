---
phase: 04-continuum-mark
status: passed
verified: 2026-12-29
---
# Phase 4 verification

Paths are under `packages/coding-agent/` unless they start with `packages/`, `assets/` or `scripts/`.

| # | Criterion | Result | Evidence |
|---|-----------|--------|----------|
| 1 | Welcome, splash, setup wizard, status line and title show the Continuum brand | pass | Read the code. Welcome: `src/ui/styles/welcome/welcome.ts` paints `introMark` with `WORDMARK` or plain `continuum`; native `src/ui/welcome/welcome.tsx` shows the mark and `continuum`. Splash: `splashRows` in `src/ui/styles/setup/splash.ts` draws `markRows`; `splash.tsx` shows mark and wordmark. Wizard: scene head and outro in `src/ui/styles/setup/wizard.ts` draw `markRows`; `src/ui/setup/wizard.tsx` shows the mark and `continuum`. Status line: `src/ui/styles/status/status-line.ts` `brand()` uses `icon("omp")`, which `packages/tui/src/theme/data/symbols.json` sets to `∞` (nerd-font infinity glyph and `co` in the other two presets). Title: `src/utils/title-generator.ts` uses `∞` (native title `continuum`), covered by `test/terminal-title-state.test.ts` (`BRAND = "∞"`) and `test/title-generator.test.ts`. No test asserts the status-line glyph. |
| 2 | Intro animates and settles; reduce-motion shows the resting frame | pass | `src/ui/welcome/logo.ts` `introMark` runs the pulse with a fading tail for `INTRO_MS` and returns the resting mark at progress 1; the welcome painter forces `INTRO_MS` under `reduceMotion`; `WelcomeModel.playIntro` settles through a timer. 256-colour path in `cellSgr`. `test/continuum-mark.test.ts`: "lights the lemniscate mid-intro and settles on the resting frame" (truecolor and 256), "paints the resting frame under reduced motion", "fits the splash into a tiny terminal and holds it still under reduced motion". |
| 3 | Native terminals receive the mark as an image blob | pass | `logo.ts` registers `MARK_SVG` as `MARK_BLOB` (`bun -e` probe: `getBlob(MARK_BLOB)` is `image/svg+xml`, 579 bytes). `<image blob={MARK_BLOB}>` is in `welcome.tsx`, `splash.tsx` and `wizard.tsx` (scene head and outro). `packages/tui/src/native/reconcile.ts` `collectBlobs` gathers `blob` props and `connection.ts` `ensureBlobs` uploads them; generic upload behaviour is covered by the blob tests in `packages/tui/test/native/backend.test.tsx`. No test asserts the mark's image node itself. Native terminals get the still picture (`frame.tsx` `playWelcomeIntro` skips the intro). |

## Requirements

| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| UI-01 | Continuum lemniscate mark that moves, continuum wordmark, brand glyph ∞ and a `continuum` bin beside `omp` | passed | Mark, pulse, `WORDMARK` and `∞` as above; `package.json` `bin` has `continuum` -> `src/cli.ts`. The "beside `omp`" clause was superseded later, see Notes. |

## Notes

- The `continuum` bin is no longer "beside `omp`". `df8185b63f` wired the mark and bin; `a9d8f14b4e` ("feat!: rebrand as Continuum and rename the command to continuum", Phase 12) then removed the `omp` bin, recorded as breaking in `packages/coding-agent/CHANGELOG.md` and `12-PR.md`. This is not counted as a Phase 4 gap. The UI-01 and Phase 4 goal wording, and `.planning/PROJECT.md` ("`omp` command ... stay[s]; `continuum` is an added bin"), still describe the earlier scope and should be updated or the change accepted by the developer.
