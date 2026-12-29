<p align="center"><img src="../assets/brand/doc-header.svg" alt="Continuum" width="100%"></p>

# Brand

Continuum — **Every step a recorded transition.** A terminal coding agent whose work advances by recorded transitions instead of loops.

## Palette

| Name  | Hex       | Use                                    |
| ----- | --------- | -------------------------------------- |
| Ember | `#FFA53D` | gradient start (top-left)              |
| Pulse | `#FF5C7A` | gradient middle                        |
| Iris  | `#7A5CFF` | gradient end (bottom-right)            |
| Ink   | `#0E0B16` | dark background                        |
| Panel | `#17131F` | raised dark surface                    |
| Paper | `#FBF8F4` | light background, primary text on dark |
| Mist  | `#9A93A8` | muted text                             |

The gradient runs top-left to bottom-right, Ember → Pulse → Iris. In 256-colour terminals the ramp is `215, 209, 204, 168, 134, 99`.

## Mark

<p><img src="../assets/brand/mark.svg" alt="Continuum mark: a gradient lemniscate with a pulse travelling along it" width="240"></p>

A lemniscate drawn with one round-capped stroke: work that flows on without a loop counter. The pulse travelling along it is the current step.

- [`assets/brand/mark.svg`](../assets/brand/mark.svg): the mark alone, on a transparent background.
- [`assets/icon.svg`](../assets/icon.svg): the square app icon, on Ink. Icons under 48 px use a heavier stroke and drop the pulse.

## Wordmark

<p><img src="../assets/brand/lockup.svg" alt="Continuum lockup: mark and wordmark" width="420"></p>

`continuum`, always lowercase in the drawn wordmark, in its own geometric round-capped letterforms. It is vector paths, not a font, so it looks the same everywhere. In running text write **Continuum**.

- [`assets/brand/lockup.svg`](../assets/brand/lockup.svg): mark and wordmark for light or dark backgrounds.
- On Ink the wordmark is Paper, as in the [banner](../assets/brand/banner.svg).

Taglines and body copy on brand artwork are set in Inter Medium.

## Do

- Use the lockup, or the mark alone where space is tight.
- Keep clear space around either of at least one stroke width of the mark.
- Put the banner, header and icon on their own Ink background.

## Don't

- Don't recolour, rotate, stretch or outline the mark, or reverse the gradient.
- Don't retype the wordmark in a font or capitalise it.
- Don't place the transparent mark or lockup on a busy or saturated background.
- Don't draw a second pulse or add shadows and glows.

## Files

| File | Size | Use |
| ---- | ---- | --- |
| `assets/brand/banner.svg` | 1280×360 | README hero, animated |
| `assets/brand/doc-header.svg` | 1280×150 | header of documentation pages |
| `assets/brand/social-preview.png` | 1280×640 | repository social preview |

The generator also writes the favicons and Open Graph images of the site and the collab client, the stats favicon, the Windows executable icon and the browser extension icons.

## Regenerate

```sh
bun scripts/brand/generate.ts
```

Requires [Inkscape](https://inkscape.org) and the [Inter](https://rsms.me/inter/) font. Palette, mark and wordmark geometry live in [`scripts/brand/brand.ts`](../scripts/brand/brand.ts); layouts live in [`scripts/brand/generate.ts`](../scripts/brand/generate.ts). Never edit the generated files by hand.
