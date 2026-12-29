#!/bin/bash
# Start the harness inside the Omp-absent verification environment (Wave 1).
# See docs/continuum/w1-verification-environment.md for the full definition
# (definition v2).
#
# Access watching: the script snapshots the watched legacy roots (the real
# home's ~/.omp, ~/.pi and the XDG-shaped omp directories under the real
# home) BEFORE the run and diffs them AFTER it, and lists any legacy-named
# path created inside the sandbox. Any hit is a finding, printed in full,
# and the script exits non-zero — as it does if any harness start check
# fails. A clean exit 0 therefore means: harness started, watch empty.
set -u
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

# The real home comes from the passwd entry of the invoking uid — never
# from an environment override, never a hardcoded username, and with no
# fallback: if it cannot be determined, the watch cannot be trusted and
# the run refuses to start.
REAL_HOME="$(getent passwd "$(id -u)" | cut -d: -f6)"
if [ -z "$REAL_HOME" ] || [ ! -d "$REAL_HOME" ]; then
  echo "omp-absent: cannot determine the real home directory from the passwd entry; refusing to run unwatched" >&2
  exit 1
fi

# Canonicalise and validate the sandbox BEFORE the env file derives paths
# from it: the resolved path (symlinks in existing components resolved)
# must be absolute and outside both the real home and the repository tree.
_RAW_SANDBOX="${CONTINUUM_W1_SANDBOX:-/data/administrator/w1-omp-absent}"
case "$_RAW_SANDBOX" in
  /*) ;;
  *) echo "omp-absent: CONTINUUM_W1_SANDBOX must be an absolute path (got: $_RAW_SANDBOX)" >&2; exit 1 ;;
esac
CONTINUUM_W1_SANDBOX="$(realpath -m "$_RAW_SANDBOX")"
case "$CONTINUUM_W1_SANDBOX/" in
  "$REAL_HOME"/*) echo "omp-absent: refusing a sandbox inside the real home ($CONTINUUM_W1_SANDBOX)" >&2; exit 1 ;;
  "$REPO_ROOT"/*) echo "omp-absent: refusing a sandbox inside the repository tree ($CONTINUUM_W1_SANDBOX)" >&2; exit 1 ;;
esac
export CONTINUUM_W1_SANDBOX

# shellcheck disable=SC1091
. "$SCRIPT_DIR/omp-absent.env"

# Refuse pre-planted symlinks at every state root (a symlinked root would
# lead the harness outside the sandbox), then create the full layout the
# definition doc lists, with tight permissions on the private roots.
for _p in "$CONTINUUM_W1_SANDBOX" "$HOME" "$PI_CONFIG_DIR" "$PI_CODING_AGENT_DIR" \
          "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_STATE_HOME" "$XDG_CACHE_HOME"; do
  if [ -L "$_p" ]; then
    echo "omp-absent: refusing to follow a pre-existing symlink at $_p" >&2
    exit 1
  fi
done
mkdir -p "$CONTINUUM_W1_SANDBOX" "$HOME" "$PI_CONFIG_DIR" "$PI_CODING_AGENT_DIR" \
         "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_STATE_HOME" "$XDG_CACHE_HOME"
chmod 700 "$CONTINUUM_W1_SANDBOX" "$HOME"

if ! command -v bun >/dev/null 2>&1; then
  echo "omp-absent: bun is not reachable on the isolated PATH ($PATH)" >&2
  exit 1
fi
if command -v omp >/dev/null 2>&1; then
  echo "omp-absent: an omp binary IS reachable on the isolated PATH — the environment is not Omp-absent" >&2
  exit 1
fi
# The watch relies on GNU find's -printf; on a find without it the script
# refuses loudly instead of diffing two empty snapshots into a clean pass.
if ! find "$REAL_HOME" -maxdepth 0 -printf '' >/dev/null 2>&1; then
  echo "omp-absent: this watch requires GNU find (-printf); refusing to run a watch that would silently see nothing" >&2
  exit 1
fi

# Watched legacy roots under the real home: the plain legacy root, the older
# Pi root, and the XDG-shaped locations the state module can resolve to.
WATCH_ROOTS="$REAL_HOME/.omp
$REAL_HOME/.pi
$REAL_HOME/.config/omp
$REAL_HOME/.local/share/omp
$REAL_HOME/.local/state/omp
$REAL_HOME/.cache/omp"

snapshot_watch() {
  # One line per watched file: path|size|mtime|atime. Missing roots are
  # simply absent from the snapshot; a root that appears during the run
  # shows up as new lines in the diff.
  echo "$WATCH_ROOTS" | while IFS= read -r _root; do
    [ -d "$_root" ] && find "$_root" -type f -printf '%p|%s|%T@|%A@\n' 2>/dev/null
  done | sort
}

SNAP_BEFORE="$(mktemp)"; SNAP_AFTER="$(mktemp)"
trap 'rm -f "$SNAP_BEFORE" "$SNAP_AFTER"' EXIT
snapshot_watch > "$SNAP_BEFORE"

cd "$REPO_ROOT" || exit 1
FAIL=0
echo "sandbox: $CONTINUUM_W1_SANDBOX"
echo "--- harness start (omp-absent) ---"
bun packages/coding-agent/src/cli.ts --version; rc=$?; echo "version exit=$rc"; [ "$rc" -eq 0 ] || FAIL=1
bun packages/coding-agent/src/cli.ts --smoke-test; rc=$?; echo "smoke exit=$rc"; [ "$rc" -eq 0 ] || FAIL=1
bun packages/coding-agent/src/cli.ts --help > /dev/null; rc=$?; echo "help exit=$rc"; [ "$rc" -eq 0 ] || FAIL=1

snapshot_watch > "$SNAP_AFTER"
echo "--- access watch ---"
# Leg 1 — isolation: did the run touch legacy locations in the REAL home?
WATCH_HITS="$(diff "$SNAP_BEFORE" "$SNAP_AFTER" | grep -E '^[<>]' || true)"
if [ -n "$WATCH_HITS" ]; then
  echo "legacy files created, modified or read (atime) under the real home during the run:"
  echo "$WATCH_HITS"
  ISOLATION="HITS — attribution required (see doc: shared-host limit)"
  FAIL=1
else
  echo "legacy locations under the real home: untouched"
  ISOLATION="OK"
fi
echo "(end)"
# Leg 2 — naming: legacy-named artefacts created INSIDE the sandbox are
# register findings (B5), listed in full; the leg clears only when the
# harness creates none. A name counts as legacy-named when "omp" appears as
# a delimited token in it (omp.<…>, _omp_…, .omp, -omp-) — ordinary words
# that merely contain the letters (prompt, complete) are not findings.
SANDBOX_OMP_PATHS="$(find "$CONTINUUM_W1_SANDBOX" -mindepth 1 -print 2>/dev/null | awk -F/ '{ n=$NF; if (n ~ /(^|[._-])omp([._-]|$)/) print }')"
echo "paths with a legacy (omp) name inside the sandbox:"
if [ -n "$SANDBOX_OMP_PATHS" ]; then
  echo "$SANDBOX_OMP_PATHS"
  NAMING="FINDINGS"
  FAIL=1
else
  echo "(none)"
  NAMING="CLEAN"
fi
echo "(end)"
echo "sandbox state tree:"
( cd "$CONTINUUM_W1_SANDBOX" && find . | sort | head -100 )

echo "isolation: $ISOLATION · legacy naming inside sandbox: $NAMING"
if [ "$FAIL" -ne 0 ]; then
  echo "omp-absent: FAIL — see findings above" >&2
  exit 1
fi
echo "omp-absent: OK — harness started, watch empty"
