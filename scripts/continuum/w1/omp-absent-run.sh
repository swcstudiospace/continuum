#!/bin/bash
# Start the harness inside the Omp-absent verification environment (Wave 1).
# See docs/continuum/w1-verification-environment.md for the full definition.
#
# Access watching: after the run, the script lists (a) any file created under
# the REAL home's legacy locations during the run window, and (b) any path
# containing ".omp" created inside the sandbox. Either is a finding, printed
# verbatim — this script never hides a reach for an Omp artefact.
set -u
REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
# shellcheck disable=SC1091
. "$(dirname "$0")/omp-absent.env"
mkdir -p "$HOME" "$PI_CODING_AGENT_DIR"
REAL_HOME="${REAL_HOME_OVERRIDE:-/home/administrator}"
MARKER="$(mktemp)"; trap 'rm -f "$MARKER"' EXIT
cd "$REPO_ROOT" || exit 1
echo "sandbox: $CONTINUUM_W1_SANDBOX"
echo "--- harness start (omp-absent) ---"
bun packages/coding-agent/src/cli.ts --version; echo "version exit=$?"
bun packages/coding-agent/src/cli.ts --smoke-test; echo "smoke exit=$?"
bun packages/coding-agent/src/cli.ts --help > /dev/null; echo "help exit=$?"
echo "--- access watch ---"
echo "legacy locations touched in real home since run start:"
find "$REAL_HOME/.omp" -newer "$MARKER" -print 2>/dev/null | head -50
echo "(end)"
echo ".omp paths created inside the sandbox:"
find "$CONTINUUM_W1_SANDBOX" -name '*omp*' -print 2>/dev/null | head -50
echo "(end)"
echo "sandbox state tree:"
( cd "$CONTINUUM_W1_SANDBOX" && find . | sort | head -100 )
