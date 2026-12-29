# Agent Notes — site

Landing + docs for **Continuum** (<https://swcstudiospace.github.io/continuum>).
React, TanStack Router, Rsbuild and Tailwind v4, deployed to GitHub Pages with `bun run deploy`
(`bun run site:deploy` from the repo root), which force-pushes `dist/` to `gh-pages`.

## Structure

- `/` — `src/routes/Landing.tsx`: `Currents.tsx` behind `Hero.tsx` (tagline,
  one-liner, from-source install, provider marquee, the mark) and `Footer.tsx`
  (mark, attribution, license, source).
- `/docs/*` — `src/routes/Docs.tsx` shell + MDX pages in `src/routes/docs/`,
  lazy-loaded per page. `components/docs/nav.ts` is the sidebar and page order.
- `src/router.tsx` declares the routes; `rsbuild.config.ts` builds the browser
  bundle (`web`) and the prerender bundle (`node`).
- `SITE` in `src/seo.ts` is the one canonical URL. The Rsbuild base, the router
  basepath, canonicals, the sitemap and `%SITE%` in `index.html` derive from it.
- SEO is prerendered at build time: `src/entry-server.tsx` renders `/`, `/docs`,
  and every `flatPages` route with React 19 `prerender` + a router on a memory history
  (per-route head from `src/components/Seo.tsx`; docs descriptions are MDX
  frontmatter `description`, else the first rendered paragraph), and
  `scripts/prerender.ts` writes flat `dist/index.html`, `dist/docs.html`,
  `dist/docs/<slug>.html` (no trailing slashes), `dist/404.html` (noindex), a
  generated `dist/sitemap.xml`, `llms.txt` and Markdown copies of the docs.

## Design system

Tokens in `src/styles.css`.

- **Colour**: the gradient Ember `#FFA53D` → Pulse `#FF5C7A` → Iris `#7A5CFF`
  (top-left → bottom-right). Ink `#0E0B16` page, Panel `#17131F` surfaces,
  Paper `#FBF8F4` text, Mist `#9A93A8` muted. `--accent` is Pulse,
  `--accent-2` is Ember.
- **Square everything**: `border-radius: 0`, no shadows, no glass.
- **Motion**: only the currents, the mark's pulse and the provider marquee move,
  and all hold still under `prefers-reduced-motion`.
- **Type**: Geist for everything human, JetBrains Mono for terminal/labels.
  Mono microlabels are 10–11px uppercase, tracking 0.18–0.28em.

## Brand

- Mark: `ContinuumMark.tsx`, the lemniscate with an optional travelling pulse.
- Tagline: "Every step a recorded transition."
- The product is "Continuum"; commands shown to users are `continuum …`. Oh My Pi
  and Pi appear only as attribution.
- Install is from source only (`InstallBlock.tsx`); upstream installers do not
  install Continuum.

## Copy voice

Declarative, technical, concrete tokens (commands, flags, real numbers).
No memes, no superlatives, no hedging.

## Commands

```bash
bun run dev      # rsbuild dev server
bun run build    # tsc -b && rsbuild build && prerender
bun run lint     # oxlint + oxfmt --check on src, rsbuild.config.ts
```
