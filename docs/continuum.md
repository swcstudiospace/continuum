<p align="center"><img src="../assets/brand/doc-header.svg" alt="Continuum" width="100%"></p>

# Continuum: work without loop statements

Continuum ([`swcstudiospace/continuum`](https://github.com/swcstudiospace/continuum)), a fork of [Oh My Pi](https://github.com/can1357/oh-my-pi), holds no loop statements in first-party source. Repetition is a step function that a kernel repeats. Upstream Oh My Pi still writes loops, so the rewrite is mechanical and upstream merges go through it.

## The pattern

A step returns `undefined` to run again and any other value to stop.

TypeScript (`@swcstudio/continuum-kernel`, `packages/continuum/src/`):

| Use | For |
| --- | --- |
| `unfold`, `unfoldAsync` | a `while` or `for(;;)` |
| `first`, `firstAsync`, `forAwait` | `for…of` with an early exit |
| `each`, `eachAsync` | `for…of` without one |
| `iterate`, `iterateAsync` | a C-style `for` with per-iteration bindings |
| `BREAK`, `returning` | `break` without a value; carrying the enclosing function's `return` out of a walk |
| `drive` | named phases over explicit state (control flow that drives, retries or waits) |
| `generate`, `generateAsync` | generators written as their step |

Stacks stay shallow: `unfold` needs only logarithmically more frames for a longer walk, and the asynchronous forms start each step after the previous one settled.

Rust (`continuum-kernel`, `crates/continuum/src/lib.rs`): `unfold` and `try_unfold` for synchronous steps, `drive` and `unfold_async` for asynchronous ones, `try_each`, `each_async` and `for_each_async` for items. A step answers `ControlFlow`, alone or inside the `Result` or `Option` that `?` propagates.

## The loop gate

```sh
bun scripts/continuum/check-no-loops.ts            # check
bun scripts/continuum/check-no-loops.ts --update   # lower the baseline
```

It prints loop totals and exits 1 when a file has more loops than `scripts/continuum/loop-baseline.json` allows. A missing file or entry allows none. `--update` writes the current counts and refuses to raise an existing baseline. `.github/workflows/continuum.yml` runs the check.

Counted: `for`, `for…of`, `for…in`, `for await`, `while` and `do…while` in TypeScript and JavaScript; `for`, `while` and `loop` in Rust; `for`, `async for` and `while` statements in Python (comprehensions are not statements and are not counted).

Scanned:

- `packages/*/src/**` (TS, JS, Rust, Python), `packages/*/scripts/**`, top-level files of each package
- `packages/browser-relay/extension/**`, `packages/natives/native/**`, `packages/metaharness/{adapters,agent}/**`
- `scripts/**`, `crates/*/src/**`, `crates/*/{tools,scripts}/**`, `sdk/**/src/**`
- `site/{src,scripts}/**`, `infra/**`, `bazel/**`, `.continuum/{tools,skills}/**`

Skipped: `test`, `tests`, `__tests__`, `fixtures`, `bench`, `benches`, `benchmarks`, `testkit`, `research`, `vendor`, `node_modules`, `dist`, `build`, `target` and `devin-gen` directories; `*.test.*`, `*.spec.*`, `*.bench.*`, `*.d.ts`, generated files, `test.rs`/`tests.rs`; `site/src/gen`, `crates/natives/tools/cache` and the metaharness task repositories. In Rust, everything from the first `#[cfg(test)]` line followed by `mod ` is ignored.

## The Continuum interface

The Continuum interface (`continuum.interface`, on by default; set it to `false` to turn it off) ties the composer and status line to the session's phase:

- The composer is a single rail colored by the session's phase, with a rule along its top.
- A phase panel sits over the composer and counts and lists tool calls by phase; every tool card shows its call's phase.
- The bottom bar leads with the live Graph Phase Continuum summary, using each phase's glyph and color: `∞ ⟳ 1 active · ⚠ 1 gated · ✔ 2 landed`. Before any call is recorded it shows `∞ ready`. `/continuum` opens the graph.

Recording runs while the interface is on; `continuum.record` enables recording on its own. The interface sets `composer.shape: continuum` and `statusLine.preset: continuum` only when you have not chosen those values yourself. In a custom status line, the summary is the `graph` segment (the older `phase` segment remains available for custom lines).

## The codemods

### TypeScript

```sh
bun scripts/continuum/codemod.ts [--dry-run] [path or glob ...]
```

Without arguments it rewrites `packages/*/src/**/*.{ts,tsx}`. It skips generated files, `packages/continuum` itself and `packages/coding-agent/src/tools/browser/` (serialized into pages, where an import would not exist). Loops it cannot rewrite without changing behaviour are listed and left unchanged. It does not convert JavaScript or Python.

It does not format; run the formatter afterwards. Where narrowing from before a walk no longer reaches into its callback, type checking fails; `scripts/continuum/fix-narrowing.ts` adds the assertions the checker asks for.

### Rust

```sh
cargo run --release --manifest-path scripts/continuum/rust-codemod/Cargo.toml -- [--dry-run] [--keep=<list>] <dirs...>
```

It rewrites `.rs` files under the directories, skipping test code, `build.rs`, `vendor` and `target`, and adds the `continuum-kernel` dependency to the `Cargo.toml` and `BUILD.bazel` of crates that need it. Loops it cannot rewrite faithfully (in a `const fn` or a macro, for example) are printed as `MANUAL file:line reason`. Each `--keep` line, `[async ]<file>[#<function>]`, keeps those loops as written, for rewrites that would not compile. Check the result with `cargo check` and format it with `rustfmt`.

## Merging upstream

The rule: an upstream merge is followed by the codemod, never by rewriting upstream files by hand a second time.

```sh
bun scripts/continuum/upstream-merge.ts <old-upstream-rev> <new-upstream-rev> [--dry-run]
```

`<old-upstream-rev>` is the upstream commit the working tree already contains; `<new-upstream-rev>` is the one to bring in. Both must exist locally (`git fetch upstream`). For every file changed between them:

- base = codemod(old version), theirs = codemod(new version), ours = the working-tree file.
- TypeScript and Rust files in the gate's scope go through their codemod; TypeScript the codemod rewrote is then formatted with `oxfmt` using `.oxfmtrc.json` (rerun under `qemu-x86_64 -cpu max` when the host lacks AVX2 and oxfmt dies with SIGILL), Rust with `rustfmt`. All other files are taken as they are.
- `git merge-file` merges the three. Additions, deletions and renames are applied; a file deleted on one side and changed on the other, a rename onto a different existing file, a binary file changed on both sides, and symlinks or submodules are reported as conflicts and left alone.

Only the working tree is written. History, the index and branches are not touched, so record the merge yourself; no `git merge`, `checkout` or `reset` is run. Temporary files go to `TMPDIR`. `--dry-run` writes nothing and reports the same result.

Each file is listed with its action (`merge`, `update`, `add`, `delete`, `rename`, `unchanged`, `CONFLICT`, `skip`). Conflicted files contain `diff3` markers (`ours`, `base`, `upstream`). `MANUAL` lines name loops left for a hand rewrite: loop statements in the merged files that the gate would reject, and, in conflicted files, loops the codemod could not convert in upstream's version (line numbers of that version). The exit status is 0 when clean, 1 with a conflict or `MANUAL` loop, 2 on failure.

After a merge:

1. Resolve the conflicts and `MANUAL` loops.
2. Run the loop gate, the type check, `cargo check` and the formatters. A clean textual merge is not proof the result compiles.
3. When upstream adds the first loop to a package or crate, add its `@swcstudio/continuum-kernel` or `continuum-kernel` dependency; the script does not edit manifests.

The Rust codemod runs here without a `--keep` list, so a loop whose rewrite does not compile shows up at step 2.

### Exercised example

`upstream/farm/aae7a457/compaction-rebuild-freeze` is two commits past the fork's base `e9a492a637` and changes 8 files (3 TypeScript sources, 2 tests, 2 changelogs, 1 doc).

```sh
bun scripts/continuum/upstream-merge.ts e9a492a637 upstream/farm/aae7a457/compaction-rebuild-freeze --dry-run
```

Observed (exit 1): 7 files merge or update cleanly, including `packages/tui/src/term/backend.ts`; `packages/tui/src/term/transcript-document.ts` has 10 conflicting hunks; 0 `MANUAL` loops.

The reverse range (`upstream/farm/...` to `e9a492a637`, run against the same tree, which does not contain the branch) leaves 7 files `unchanged` and reports the same 10 conflicting hunks in `transcript-document.ts`, exit 1.

Those conflicts come from the codemod's output shape. In that file the working tree's rewrite differs from what the current codemod produces for the same upstream text (for example, a counter held in a `let` instead of passed as a parameter), and upstream's change renumbers generated names (`spin11` becomes `spin12`), so both sides change the same lines. Resolve such a file by taking upstream's codemodded logic and keeping only intentional local changes.
