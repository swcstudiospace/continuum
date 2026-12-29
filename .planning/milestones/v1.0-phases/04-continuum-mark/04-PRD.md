# Phase 04 PRD: Continuum CLI mark and animation

**Wave:** W2 · **Requirements:** UI-01

## Goal

A Continuum lemniscate mark that moves (a pulse travels the path), a continuum wordmark, brand glyph ∞ and a `continuum` bin beside `omp`.

## Design

```text
 ▄▀▀▀▄   ▄▀▀▀▄
█     ▀▄▀     █      intro: pulse with a fading tail laps the path (INTRO_MS)
█     ▄▀▄     █      reduceMotion: resting frame; 256-colour fallback
 ▀▄▄▄▀   ▀▄▄▄▀
```

## Acceptance

- [ ] Welcome, splash, setup wizard, status line and title show the Continuum brand
- [ ] Intro animates and settles; reduce-motion shows the resting frame
- [ ] Native terminals receive the mark as an image blob

## Verification

```sh
(cd packages/coding-agent && bun test test/continuum-mark.test.ts test/terminal-title-state.test.ts test/title-generator.test.ts)
```

## Plans

- 04-01: Terminal mark and pulse animation
- 04-02: Status line, title, native terminals, icon.svg
- 04-03: continuum bin
