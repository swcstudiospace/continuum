#!/bin/bash
# Mission Unpromptable three-level baseline — Continuum Harness Standalone, Wave 1.
#
# Mission Unpromptable has no dedicated binary in this repository: it is a
# programme played through this harness (least prompting wins), with benchmark
# runs managed by packages/metaharness. The baseline therefore records the
# harness surface the game depends on, at three levels:
#   1. output   — `continuum --version`, `--help` and `--smoke-test` output
#   2. state    — the state tree a smoke run creates under an isolated HOME
#   3. commands — the CLI subcommand table and the builtin slash-command names
# Re-run at every wave close; diff the output directory against the previous run.
#
# Usage: scripts/continuum/w1/mission-baseline.sh [output-dir]
# Output defaults to /data/administrator/w1-baseline/<timestamp>. The output
# directory must lie OUTSIDE the repository tree: if /data is not writable
# and no output dir is given, the script refuses rather than writing into
# the repo. Nothing is written into the repository tree or the real HOME.
# Exit status is non-zero if any harness run failed or any level came back
# empty — a failed baseline is never reported as success.
set -u
REPO_ROOT="$(realpath -m "$(cd "$(dirname "$0")/../../.." && pwd)")"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
if [ -n "${1:-}" ]; then
  OUT="$1"
elif [ -w /data/administrator ]; then
  OUT="/data/administrator/w1-baseline/$STAMP"
else
  echo "mission-baseline: /data/administrator is not writable and no output dir was given; refusing to write into the repository tree" >&2
  exit 1
fi
OUT="$(realpath -m "$OUT")"
if [ "$OUT" = "$REPO_ROOT" ]; then
  echo "mission-baseline: refusing the repository tree itself as the output dir" >&2
  exit 1
fi
case "$OUT/" in
  "$REPO_ROOT"/*)
    echo "mission-baseline: output dir must be outside the repository tree (got: $OUT)" >&2
    exit 1
    ;;
esac
mkdir -p "$OUT"
ISO_HOME="$(mktemp -d)"
trap 'rm -rf "$ISO_HOME"' EXIT
cd "$REPO_ROOT" || exit 1
echo "repo: $REPO_ROOT" > "$OUT/meta.txt"
git rev-parse HEAD >> "$OUT/meta.txt" 2>/dev/null || echo "git-head-unavailable" >> "$OUT/meta.txt"
date -u +%FT%TZ >> "$OUT/meta.txt"

FAIL=0
# capture <file> <cmd...>: run cmd under the isolated HOME, record its exit
# code in the same file immediately (the $? of the command itself, taken
# before anything else can overwrite it), and mark the baseline failed.
capture() {
  _file="$1"; shift
  # env -i: nothing but HOME and PATH crosses into the isolated run — no
  # inherited XDG_*, PI_*, OMP_* or credential variable can redirect state
  # out of the isolated home or leak into the recorded surface.
  env -i HOME="$ISO_HOME" PATH="$PATH" "$@" > "$_file" 2>&1
  _rc=$?
  echo "exit=$_rc" >> "$_file"
  [ "$_rc" -eq 0 ] || FAIL=1
}

# Level 1 — output
capture "$OUT/output-version.txt" bun packages/coding-agent/src/cli.ts --version
capture "$OUT/output-help.txt" bun packages/coding-agent/src/cli.ts --help
capture "$OUT/output-smoke.txt" bun packages/coding-agent/src/cli.ts --smoke-test
capture "$OUT/output-stats-help.txt" bun packages/coding-agent/src/cli.ts stats --help

# Level 2 — state (what the smoke run created under the isolated HOME)
# Bun populates its own install cache under the isolated HOME; that is the
# runtime cache, not harness state, so it is counted separately.
( cd "$ISO_HOME" && find . -type f -path "./.bun/*" | wc -l ) > "$OUT/state-bun-cache-count.txt"
( cd "$ISO_HOME" && find . -type f ! -path "./.bun/*" | sort ) > "$OUT/state-files.txt"
# Level 2 must not record silently empty: a smoke run that created no state
# is a failed baseline, not an empty one.
for _f in state-files.txt state-bun-cache-count.txt meta.txt; do
  if [ ! -s "$OUT/$_f" ]; then
    echo "mission-baseline: level-2 output $_f is empty — failing the baseline" >&2
    FAIL=1
  fi
done
( cd "$ISO_HOME" && find . -type d ! -path "./.bun*" | sort ) > "$OUT/state-dirs.txt"

# Level 3 — commands (registered names, sorted, one per line). The pattern
# accepts single-, double- and backtick-quoted names; an empty result means
# the extraction broke (e.g. the registry moved), which fails the baseline
# instead of silently recording an empty command surface.
grep -oE "name: *['\"\`][A-Za-z0-9_-]+['\"\`]" packages/coding-agent/src/cli-commands.ts | sed -E "s/^name: *['\"\`]//; s/['\"\`]$//" | sort -u > "$OUT/commands-cli.txt"
grep -rhoE "name: *['\"\`][A-Za-z0-9_-]+['\"\`]" packages/coding-agent/src/slash-commands/builtin-*.ts packages/coding-agent/src/continuum/command.ts | sed -E "s/^name: *['\"\`]//; s/['\"\`]$//" | sort -u > "$OUT/commands-slash.txt"
for _f in commands-cli.txt commands-slash.txt; do
  if [ ! -s "$OUT/$_f" ]; then
    echo "mission-baseline: level-3 extraction produced no names for $_f — extraction is broken, not the command surface" >&2
    FAIL=1
  fi
done

# Hashes for one-line diffing between waves
if command -v sha256sum >/dev/null 2>&1; then
  ( cd "$OUT" && sha256sum output-*.txt state-*.txt commands-*.txt ) > "$OUT/SHA256SUMS.txt"
else
  ( cd "$OUT" && shasum -a 256 output-*.txt state-*.txt commands-*.txt ) > "$OUT/SHA256SUMS.txt"
fi

if [ "$FAIL" -ne 0 ]; then
  echo "mission-baseline: INCOMPLETE — one or more harness runs failed or a level came back empty (see the exit= lines in $OUT)" >&2
  exit 1
fi
echo "baseline written to $OUT"
cat "$OUT/SHA256SUMS.txt"
