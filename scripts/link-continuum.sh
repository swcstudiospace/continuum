#!/bin/sh
# Install the dev `continuum` wrapper into Bun's global bin directory.
#
# Replaces the bun-shebang symlinks that `bun --cwd=packages/coding-agent link`
# creates (pointing at `src/cli.ts`) with the safer wrapper at
# `packages/coding-agent/scripts/continuum`. See that wrapper's header comment for
# the bunfig.toml-preload bug it works around.
#
# We resolve Bun's global bin path defensively because `bun pm -g bin` aborts
# (`No package.json was found for directory "$HOME/.bun/install/global"`) on
# fresh hosts where the global install has not been initialized. Falling
# through that error would expand `$(bun pm -g bin)/continuum` to `/continuum`
# and try to write under `/` — see https://github.com/can1357/oh-my-pi/issues/3701.
set -e

repo_root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
target=$repo_root/packages/coding-agent/scripts/continuum

if [ ! -x "$target" ]; then
	echo "link-continuum: target wrapper not found or not executable: $target" >&2
	exit 1
fi

global_bin=$(bun pm -g bin 2>/dev/null || true)
if [ -z "$global_bin" ]; then
	global_bin=${BUN_INSTALL:-$HOME/.bun}/bin
fi

mkdir -p "$global_bin"
ln -sfn "$target" "$global_bin/continuum"
echo "link-continuum: linked $global_bin/continuum -> $target"

# Earlier setups also linked `omp` to this checkout's old wrapper. Remove only # rename:keep
# that link; any other `omp` (upstream Oh My Pi) is left alone. rename:keep
old_link=$global_bin/omp # rename:keep
if [ -L "$old_link" ] && [ "$(readlink "$old_link")" = "$repo_root/packages/coding-agent/scripts/omp" ]; then # rename:keep
	rm "$old_link"
	echo "link-continuum: removed the old $old_link link"
fi
