<p align="center"><img src="../../assets/brand/doc-header.svg" alt="Continuum" width="100%"></p>

# @oh-my-pi/pi-utils

Shared utilities for [Continuum](https://github.com/swcstudiospace/continuum) packages. Zero ceremony, Bun-first.

## Notable modules

| Module                                                                                                             | Purpose                                                                                      |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `logger`                                                                                                           | Centralized logger writing to `~/.omp/logs/` (`bun test`: temp dir), rotating, never stdout  |
| `prompt`                                                                                                           | Jinja-style prompt templating and formatting helpers                                         |
| `dirs`                                                                                                             | Path helpers for Continuum config directories (`~/.omp`, XDG-aware on Linux)                       |
| `stream`                                                                                                           | `readStream` / `readLines` helpers over `ReadableStream`                                     |
| `ptree` / `procmgr`                                                                                                | Process trees, `ChildProcess` wrapper, process lifecycle management                          |
| `postmortem`                                                                                                       | Cleanup callbacks on exit, signals, and fatal exceptions                                     |
| `which`                                                                                                            | `$which()` binary lookup with caching                                                        |
| `fetch-retry`                                                                                                      | `fetch` with retry/backoff policies                                                          |
| `fs-error`                                                                                                         | Errno guards (`isEnoent` and friends)                                                        |
| `env` / `worker-host`                                                                                              | Environment plumbing and side-effect-free worker-host entry contract (`workerHostEntry`)     |
| `abortable` / `async`                                                                                              | AbortSignal-aware stream/promise helpers                                                     |
| `math-delimiters`                                                                                                  | LaTeX span/block delimiter grammar (offsets only) shared by the TUI and collab-web renderers |
| `peek-file`                                                                                                        | Read the first N bytes of a file with pooled buffers                                         |
| `frontmatter`, `glob`, `mime`, `temp`, `format`, `color`, `snowflake`, `tab-spacing`, `path-tree`, `sanitize-text` | Smaller single-purpose helpers                                                               |

Import from the root barrel or per-module subpaths (`@oh-my-pi/pi-utils/<module>`).

## Install

Continuum does not publish to npm: `@oh-my-pi/pi-utils` on the npm registry is upstream Oh My Pi's. Use this package from a Continuum checkout (see the [install steps](https://github.com/swcstudiospace/continuum#readme), ending in `bun setup`), where a workspace package under `packages/` depends on it through the root catalog:

```json
{
	"dependencies": {
		"@oh-my-pi/pi-utils": "catalog:"
	}
}
```

Ships TypeScript source directly (no build step); requires Bun ≥ 1.4.4.

## References

- [Monorepo README](https://github.com/swcstudiospace/continuum#readme)
- [CHANGELOG](./CHANGELOG.md)

## License

AGPL-3.0-only — see [LICENSE](LICENSE). Portions © Mario Zechner, Can Bölük and Stencil Labs, Inc. under the MIT License (notices preserved there).
