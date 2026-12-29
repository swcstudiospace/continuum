# Install & update

> Install Continuum from source on macOS, Linux, or Windows, keep it updated, and remove it cleanly.

Continuum installs from source: you clone the repository and run `bun setup`, which builds it on your machine. There are no prebuilt Continuum binaries or package-manager releases.

## Supported platforms

- **macOS:** Apple Silicon (`arm64`) and Intel (`x86_64`)
- **Linux:** `x86_64` and `arm64`, both glibc and musl (Alpine)
- **Windows:** `x86_64` and `arm64`, with Windows PowerShell 5.1 or PowerShell 7+
- **Toolchain:** Git, Bun 1.4.4 or newer, and the Rust toolchain named in `rust-toolchain.toml`

## Install Continuum

```sh
git clone https://github.com/swcstudiospace/continuum
cd continuum
bun setup      # workspaces, the native addon (needs Rust), and the `continuum` command
continuum
```

`bun setup` puts `continuum` in Bun's global bin directory (`bun pm -g bin`, usually `~/.bun/bin`). Keep the clone: the command runs from it. Earlier versions also linked `omp` to the clone; `bun setup` removes that link.

### Verify the install

```sh
continuum --version
```

If your shell reports that `continuum` is not found, add Bun's global bin directory (`~/.bun/bin` by default) to `PATH`, open a new terminal, and run `continuum --version` again.

### Shell completions

Continuum generates completions for `zsh`, `bash`, and `fish` directly from its live command metadata, including model catalog names and on-disk sessions for `--resume`:

```sh
# zsh — add to ~/.zshrc
eval "$(continuum completions zsh)"

# bash — add to ~/.bashrc
eval "$(continuum completions bash)"

# fish
continuum completions fish > ~/.config/fish/completions/continuum.fish
```

## First-run setup

Running `continuum` for the first time in an interactive terminal launches the six-step setup wizard:

1. **Sign in to your providers** — connect one or more OAuth/subscription providers, or press `Esc` if you use API-key environment variables.
2. **Choose your default model** — confirm the auto-selected model or search for another.
3. **Choose glyph mode** — pick **Nerd Font**, **Unicode**, or **ASCII** based on what renders cleanly in your terminal.
4. **Choose composer shape** — pick the prompt and status-line layout.
5. **Pick a theme** — preview and save a color theme (**Match terminal**, **Continuum**, **Continuum Light**, **Colorblind colors**, **ANSI-safe**, or **Browse all…**).
6. **Keep Continuum up to date** — choose **Update automatically** or **Notify me**.

Re-run the wizard anytime with `continuum setup` from your shell or `/setup` inside a session.

To install optional dependencies for Python `eval` kernels or local speech features, run:

```sh
continuum setup python
continuum setup speech
```

Add `--check` (or `--json`) to inspect dependency status without installing.

## Update Continuum

From your clone, pull and set up again:

```sh
git pull && bun setup
```

On a source checkout `continuum update` installs nothing and only reminds you to run `git pull && bun setup`; `update.auto` and `update.channel` do not apply there.

Plugins update separately with `continuum update --plugins` (add `--check` for a dry run). `marketplace.autoUpdate` sets the plugin update check on startup (`off`, `notify`, or `auto`).

## Uninstall Continuum

Remove the command, then delete your clone:

```sh
rm "$(bun pm -g bin)/continuum"
```

Continuum stores sessions, settings, credentials, caches, and created worktrees in `~/.continuum` (or `$HOME/$CONTINUUM_CONFIG_DIR`, plus `$XDG_*_HOME/continuum` if you ran `continuum config init-xdg`). Removing the command and the clone keeps that state. Delete those directories too if you want to remove everything.

## Terminal requirements

- **Color:** Any 24-bit color (truecolor) terminal renders full themes. Basic terminals can choose **ANSI-safe** in the theme step or `/settings`.
- **Fonts:** A Nerd Font enables file icons and box glyphs. If glyphs look broken, switch to **Unicode** or **ASCII** in `continuum setup` or `/settings`.
- **Keyboard shortcuts:** Terminals that forward modified Enter keys (Kitty, Ghostty, WezTerm, iTerm2, Tern) support `Shift+Enter` for newlines and `Ctrl+Enter` for follow-ups and approvals. On terminals that do not distinguish those chords, use these built-in fallbacks:
  - Newline: `Ctrl+J` or `Alt+Enter`
  - Follow-up or approve pending tool call (Windows Terminal): `Ctrl+Q`
  - Dequeue message (macOS Terminal.app, where Option composes characters): `Shift+Up`
  - Paste clipboard image on Windows when `Ctrl+V` is captured: `Alt+V`
- **Native surface features:** Running Continuum inside [Tern](https://swcstudiospace.github.io/continuum/docs/tern) adds live subagent cards, inline plan comments, and split-pane session forks.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `continuum: command not found` after install | Add Bun's global bin directory (`bun pm -g bin`, usually `~/.bun/bin`) to `PATH`, then open a new shell |
| `bun setup` fails while building the native addon | Install the Rust toolchain named in `rust-toolchain.toml` (rustup reads the file), then run `bun setup` again |
| Another `continuum` on `PATH` shadows your checkout | Run `which -a continuum` (macOS/Linux) or `where.exe continuum` (Windows), remove the other install, or place Bun's global bin directory earlier in `PATH` |
| `continuum update` does not update your checkout | Run `git pull && bun setup` in your clone |

## Related

- [Quickstart](https://swcstudiospace.github.io/continuum/docs/quickstart): sign in, pick a model, and finish your first task.
- [Providers](https://swcstudiospace.github.io/continuum/docs/providers): connect OAuth accounts, API keys, and local model servers.
- [Keybindings](https://swcstudiospace.github.io/continuum/docs/keybindings): view all default shortcuts and remap chords for your terminal.
- [Tern](https://swcstudiospace.github.io/continuum/docs/tern): use Continuum's native terminal for live cards and panes.
