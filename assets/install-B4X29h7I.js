import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Get started`,slug:`install`,title:`Install & update`,lede:`Install Continuum from source on macOS, Linux, or Windows, keep it updated, and remove it cleanly.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsxs)(r.p,{children:[`Continuum installs from source: you clone the repository and run `,(0,n.jsx)(r.code,{children:`bun setup`}),`, which builds it on your machine. There are no prebuilt Continuum binaries or package-manager releases.`]}),`
`,(0,n.jsx)(r.h2,{id:`supported-platforms`,children:`Supported platforms`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`macOS:`}),` Apple Silicon (`,(0,n.jsx)(r.code,{children:`arm64`}),`) and Intel (`,(0,n.jsx)(r.code,{children:`x86_64`}),`)`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Linux:`}),` `,(0,n.jsx)(r.code,{children:`x86_64`}),` and `,(0,n.jsx)(r.code,{children:`arm64`}),`, both glibc and musl (Alpine)`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Windows:`}),` `,(0,n.jsx)(r.code,{children:`x86_64`}),` and `,(0,n.jsx)(r.code,{children:`arm64`}),`, with Windows PowerShell 5.1 or PowerShell 7+`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Toolchain:`}),` Git, Bun 1.4.4 or newer, and the Rust toolchain named in `,(0,n.jsx)(r.code,{children:`rust-toolchain.toml`})]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`install-continuum`,children:`Install Continuum`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`git clone https://github.com/swcstudiospace/continuum
cd continuum
bun setup      # workspaces, the native addon (needs Rust), and the \`continuum\` command
continuum
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`bun setup`}),` puts `,(0,n.jsx)(r.code,{children:`continuum`}),` in Bun's global bin directory (`,(0,n.jsx)(r.code,{children:`bun pm -g bin`}),`, usually `,(0,n.jsx)(r.code,{children:`~/.bun/bin`}),`). Keep the clone: the command runs from it. Earlier versions also linked `,(0,n.jsx)(r.code,{children:`omp`}),` to the clone; `,(0,n.jsx)(r.code,{children:`bun setup`}),` removes that link.`]}),`
`,(0,n.jsx)(r.h3,{id:`verify-the-install`,children:`Verify the install`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --version
`})}),`
`,(0,n.jsxs)(r.p,{children:[`If your shell reports that `,(0,n.jsx)(r.code,{children:`continuum`}),` is not found, add Bun's global bin directory (`,(0,n.jsx)(r.code,{children:`~/.bun/bin`}),` by default) to `,(0,n.jsx)(r.code,{children:`PATH`}),`, open a new terminal, and run `,(0,n.jsx)(r.code,{children:`continuum --version`}),` again.`]}),`
`,(0,n.jsx)(r.h3,{id:`shell-completions`,children:`Shell completions`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum generates completions for `,(0,n.jsx)(r.code,{children:`zsh`}),`, `,(0,n.jsx)(r.code,{children:`bash`}),`, and `,(0,n.jsx)(r.code,{children:`fish`}),` directly from its live command metadata, including model catalog names and on-disk sessions for `,(0,n.jsx)(r.code,{children:`--resume`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`# zsh — add to ~/.zshrc
eval "$(continuum completions zsh)"

# bash — add to ~/.bashrc
eval "$(continuum completions bash)"

# fish
continuum completions fish > ~/.config/fish/completions/continuum.fish
`})}),`
`,(0,n.jsx)(r.h2,{id:`first-run-setup`,children:`First-run setup`}),`
`,(0,n.jsxs)(r.p,{children:[`Running `,(0,n.jsx)(r.code,{children:`continuum`}),` for the first time in an interactive terminal launches the six-step setup wizard:`]}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Sign in to your providers`}),` — connect one or more OAuth/subscription providers, or press `,(0,n.jsx)(r.code,{children:`Esc`}),` if you use API-key environment variables.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose your default model`}),` — confirm the auto-selected model or search for another.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose glyph mode`}),` — pick `,(0,n.jsx)(r.strong,{children:`Nerd Font`}),`, `,(0,n.jsx)(r.strong,{children:`Unicode`}),`, or `,(0,n.jsx)(r.strong,{children:`ASCII`}),` based on what renders cleanly in your terminal.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose composer shape`}),` — pick the prompt and status-line layout.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Pick a theme`}),` — preview and save a color theme (`,(0,n.jsx)(r.strong,{children:`Match terminal`}),`, `,(0,n.jsx)(r.strong,{children:`Continuum`}),`, `,(0,n.jsx)(r.strong,{children:`Continuum Light`}),`, `,(0,n.jsx)(r.strong,{children:`Colorblind colors`}),`, `,(0,n.jsx)(r.strong,{children:`ANSI-safe`}),`, or `,(0,n.jsx)(r.strong,{children:`Browse all…`}),`).`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Keep Continuum up to date`}),` — choose `,(0,n.jsx)(r.strong,{children:`Update automatically`}),` or `,(0,n.jsx)(r.strong,{children:`Notify me`}),`.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`Re-run the wizard anytime with `,(0,n.jsx)(r.code,{children:`continuum setup`}),` from your shell or `,(0,n.jsx)(r.code,{children:`/setup`}),` inside a session.`]}),`
`,(0,n.jsxs)(r.p,{children:[`To install optional dependencies for Python `,(0,n.jsx)(r.code,{children:`eval`}),` kernels or local speech features, run:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum setup python
continuum setup speech
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Add `,(0,n.jsx)(r.code,{children:`--check`}),` (or `,(0,n.jsx)(r.code,{children:`--json`}),`) to inspect dependency status without installing.`]}),`
`,(0,n.jsx)(r.h2,{id:`update-continuum`,children:`Update Continuum`}),`
`,(0,n.jsx)(r.p,{children:`From your clone, pull and set up again:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`git pull && bun setup
`})}),`
`,(0,n.jsxs)(r.p,{children:[`On a source checkout `,(0,n.jsx)(r.code,{children:`continuum update`}),` installs nothing and only reminds you to run `,(0,n.jsx)(r.code,{children:`git pull && bun setup`}),`; `,(0,n.jsx)(r.code,{children:`update.auto`}),` and `,(0,n.jsx)(r.code,{children:`update.channel`}),` do not apply there.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Plugins update separately with `,(0,n.jsx)(r.code,{children:`continuum update --plugins`}),` (add `,(0,n.jsx)(r.code,{children:`--check`}),` for a dry run). `,(0,n.jsx)(r.code,{children:`marketplace.autoUpdate`}),` sets the plugin update check on startup (`,(0,n.jsx)(r.code,{children:`off`}),`, `,(0,n.jsx)(r.code,{children:`notify`}),`, or `,(0,n.jsx)(r.code,{children:`auto`}),`).`]}),`
`,(0,n.jsx)(r.h2,{id:`uninstall-continuum`,children:`Uninstall Continuum`}),`
`,(0,n.jsx)(r.p,{children:`Remove the command, then delete your clone:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`rm "$(bun pm -g bin)/continuum"
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum stores sessions, settings, credentials, caches, and created worktrees in `,(0,n.jsx)(r.code,{children:`~/.continuum`}),` (or `,(0,n.jsx)(r.code,{children:`$HOME/$CONTINUUM_CONFIG_DIR`}),`, plus `,(0,n.jsx)(r.code,{children:`$XDG_*_HOME/continuum`}),` if you ran `,(0,n.jsx)(r.code,{children:`continuum config init-xdg`}),`). Removing the command and the clone keeps that state. Delete those directories too if you want to remove everything.`]}),`
`,(0,n.jsx)(r.h2,{id:`terminal-requirements`,children:`Terminal requirements`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Color:`}),` Any 24-bit color (truecolor) terminal renders full themes. Basic terminals can choose `,(0,n.jsx)(r.strong,{children:`ANSI-safe`}),` in the theme step or `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Fonts:`}),` A Nerd Font enables file icons and box glyphs. If glyphs look broken, switch to `,(0,n.jsx)(r.strong,{children:`Unicode`}),` or `,(0,n.jsx)(r.strong,{children:`ASCII`}),` in `,(0,n.jsx)(r.code,{children:`continuum setup`}),` or `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Keyboard shortcuts:`}),` Terminals that forward modified Enter keys (Kitty, Ghostty, WezTerm, iTerm2, Tern) support `,(0,n.jsx)(r.code,{children:`Shift+Enter`}),` for newlines and `,(0,n.jsx)(r.code,{children:`Ctrl+Enter`}),` for follow-ups and approvals. On terminals that do not distinguish those chords, use these built-in fallbacks:`,`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Newline: `,(0,n.jsx)(r.code,{children:`Ctrl+J`}),` or `,(0,n.jsx)(r.code,{children:`Alt+Enter`})]}),`
`,(0,n.jsxs)(r.li,{children:[`Follow-up or approve pending tool call (Windows Terminal): `,(0,n.jsx)(r.code,{children:`Ctrl+Q`})]}),`
`,(0,n.jsxs)(r.li,{children:[`Dequeue message (macOS Terminal.app, where Option composes characters): `,(0,n.jsx)(r.code,{children:`Shift+Up`})]}),`
`,(0,n.jsxs)(r.li,{children:[`Paste clipboard image on Windows when `,(0,n.jsx)(r.code,{children:`Ctrl+V`}),` is captured: `,(0,n.jsx)(r.code,{children:`Alt+V`})]}),`
`]}),`
`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Native surface features:`}),` Running Continuum inside `,(0,n.jsx)(r.a,{href:`/docs/tern`,children:`Tern`}),` adds live subagent cards, inline plan comments, and split-pane session forks.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum: command not found`}),` after install`]}),(0,n.jsxs)(r.td,{children:[`Add Bun's global bin directory (`,(0,n.jsx)(r.code,{children:`bun pm -g bin`}),`, usually `,(0,n.jsx)(r.code,{children:`~/.bun/bin`}),`) to `,(0,n.jsx)(r.code,{children:`PATH`}),`, then open a new shell`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`bun setup`}),` fails while building the native addon`]}),(0,n.jsxs)(r.td,{children:[`Install the Rust toolchain named in `,(0,n.jsx)(r.code,{children:`rust-toolchain.toml`}),` (rustup reads the file), then run `,(0,n.jsx)(r.code,{children:`bun setup`}),` again`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Another `,(0,n.jsx)(r.code,{children:`continuum`}),` on `,(0,n.jsx)(r.code,{children:`PATH`}),` shadows your checkout`]}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`which -a continuum`}),` (macOS/Linux) or `,(0,n.jsx)(r.code,{children:`where.exe continuum`}),` (Windows), remove the other install, or place Bun's global bin directory earlier in `,(0,n.jsx)(r.code,{children:`PATH`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum update`}),` does not update your checkout`]}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`git pull && bun setup`}),` in your clone`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/quickstart`,children:`Quickstart`}),`: sign in, pick a model, and finish your first task.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`: connect OAuth accounts, API keys, and local model servers.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/keybindings`,children:`Keybindings`}),`: view all default shortcuts and remap chords for your terminal.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/tern`,children:`Tern`}),`: use Continuum's native terminal for live cards and panes.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};