# Mission Unpromptable — client (W4)

The client for Mission Unpromptable: mission UX, live play, and
spectating. One source tree serves the web shell today and the
ReactLynx shell by construction (ARCHITECTURE.md §1.3, §6):

- `src/useFlueAgent.ts` — **the port.** `@flue/react`'s `useSiAgent`
  does not port to Lynx; this re-implements its binding (React
  `useSyncExternalStore` over the SDK conversation store) directly
  against `@superintelligence-ai/sdk`, with the view stream on the
  host's EventSource transport — the SDK's adapter names
  `lynx.EventSource` explicitly. No DOM global is touched; a relative
  instance URL stays dormant, an absolute one works on any host.
- `src/replay.ts` — the spectating projection: a session's
  append-only transmission log → frames + score facts. Pure and
  unit-tested against a real session artefact.
- `src/App.tsx` — Missions / Play / Spectate screens.
- `src/platform.ts` — the element mapping (web ↔ Lynx); only this
  and the entry point differ between shells.
- `src/sample-session.ts` — a real W3 session artefact (transmission
  log + summary, copied verbatim) bundled as the spectate source
  until a live session source is wired. The model is the
  deterministic stub; its tokens are synthetic and labelled so.

## Develop

```sh
pnpm install   # installs the SDK runtime deps (@earendil-works/* 1.10.0)
pnpm run types:sdk  # generates vendor/sdk/*.d.ts from the vendored SDK sources
                    # in vendor/sdk (committed; refresh by copying the
                    # si/flue packages/sdk/src/*.ts files over them, then re-run)
pnpm test      # replay model tests (tsx)
pnpm build     # tsc --noEmit + vite build (the vite alias resolves the SDK
               # runtime from the sibling si/flue checkout's built dist) → dist-web/
```

Play screen: open the built app with `?instance=<agent instance URL>`
to follow a live session; without one the console is dormant by
design.

## Not yet (named remainders)

- **R-1 — Lynx on-device build.** No Lynx/Rspeedy toolchain is
  installed on Texas; the Lynx shell entry + Rspeedy config land
  with the toolchain. Desktop is Lynxtron, a fast-follow per the
  W1 verdict, not part of this wave.
- **R-2 — live spectating source.** Spectate replays artefact logs;
  the live feed rides the W3 bridge (Durable Streams edge per
  ARCHITECTURE §4) once the bridge's bus leg clears.
