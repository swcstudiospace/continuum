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
# Output defaults to /data/administrator/w1-baseline/<timestamp> when /data is
# writable, else ./w1-baseline-out/<timestamp>. Nothing is written into the
# repository tree or the real HOME.
set -u
REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
if [ -w /data/administrator ]; then OUT="${1:-/data/administrator/w1-baseline/$STAMP}"; else OUT="${1:-$REPO_ROOT/w1-baseline-out/$STAMP}"; fi
mkdir -p "$OUT"
ISO_HOME="$(mktemp -d)"
trap 'rm -rf "$ISO_HOME"' EXIT
cd "$REPO_ROOT" || exit 1
echo "repo: $REPO_ROOT" > "$OUT/meta.txt"
git rev-parse HEAD >> "$OUT/meta.txt" 2>/dev/null
date -u +%FT%TZ >> "$OUT/meta.txt"

# Level 1 — output
HOME="$ISO_HOME" bun packages/coding-agent/src/cli.ts --version > "$OUT/output-version.txt" 2>&1; echo "exit=$?" >> "$OUT/output-version.txt"
HOME="$ISO_HOME" bun packages/coding-agent/src/cli.ts --help > "$OUT/output-help.txt" 2>&1; echo "exit=$?" >> "$OUT/output-help.txt"
HOME="$ISO_HOME" bun packages/coding-agent/src/cli.ts --smoke-test > "$OUT/output-smoke.txt" 2>&1; echo "exit=$?" >> "$OUT/output-smoke.txt"
HOME="$ISO_HOME" bun packages/coding-agent/src/cli.ts stats --help > "$OUT/output-stats-help.txt" 2>&1; echo "exit=$?" >> "$OUT/output-stats-help.txt"

# Level 2 — state (what the smoke run created under the isolated HOME)
# Bun populates its own install cache under the isolated HOME; that is the
# runtime cache, not harness state, so it is counted separately.
( cd "$ISO_HOME" && find . -type f -path "./.bun/*" | wc -l ) > "$OUT/state-bun-cache-count.txt"
( cd "$ISO_HOME" && find . -type f ! -path "./.bun/*" | sort ) > "$OUT/state-files.txt"
( cd "$ISO_HOME" && find . -type d ! -path "./.bun*" | sort ) > "$OUT/state-dirs.txt"

# Level 3 — commands (registered names, sorted, one per line)
grep -oE 'name: "[a-zA-Z0-9_-]+"' packages/coding-agent/src/cli-commands.ts | sed 's/name: "//; s/"//' | sort -u > "$OUT/commands-cli.txt"
grep -rhoE 'name: "[a-z][a-z0-9_-]+"' packages/coding-agent/src/slash-commands/builtin-*.ts packages/coding-agent/src/continuum/command.ts | sed 's/name: "//; s/"//' | sort -u > "$OUT/commands-slash.txt"

# Hashes for one-line diffing between waves
( cd "$OUT" && sha256sum output-*.txt state-*.txt commands-*.txt ) > "$OUT/SHA256SUMS.txt" 2>/dev/null || ( cd "$OUT" && shasum -a 256 output-*.txt state-*.txt commands-*.txt ) > "$OUT/SHA256SUMS.txt"
echo "baseline written to $OUT"
cat "$OUT/SHA256SUMS.txt"
