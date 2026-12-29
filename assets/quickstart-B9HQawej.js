import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Get started`,slug:`quickstart`,title:`Quickstart`,lede:`Install Continuum, sign in to a model provider, finish a first coding task, and resume the session later.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`This guide takes you from a fresh terminal to a completed, verified code change. You need no configuration file to start.`}),`
`,(0,n.jsx)(r.h2,{id:`1-install-continuum`,children:`1. Install Continuum`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum installs from source. You need Git, Bun 1.4.4 or newer, and the Rust toolchain named in `,(0,n.jsx)(r.code,{children:`rust-toolchain.toml`}),`.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`git clone https://github.com/swcstudiospace/continuum
cd continuum
bun setup      # workspaces, the native addon (needs Rust), and the \`continuum\` command
continuum
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Check that the command is on your `,(0,n.jsx)(r.code,{children:`PATH`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --version
`})}),`
`,(0,n.jsxs)(r.p,{children:[`You should see the version number. If your shell cannot find `,(0,n.jsx)(r.code,{children:`continuum`}),`, add the folder that `,(0,n.jsx)(r.code,{children:`bun pm -g bin`}),` prints to your `,(0,n.jsx)(r.code,{children:`PATH`}),` and open a new terminal. To update later, run `,(0,n.jsx)(r.code,{children:`git pull && bun setup`}),` in the checkout. See `,(0,n.jsx)(r.a,{href:`/docs/install`,children:`Install & update`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`2-open-a-project-and-launch-continuum`,children:`2. Open a project and launch Continuum`}),`
`,(0,n.jsxs)(r.p,{children:[`Change into a repository you know. The directory where you launch `,(0,n.jsx)(r.code,{children:`continuum`}),` becomes the project root for the session.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`cd ~/code/my-project
`})}),`
`,(0,n.jsx)(r.p,{children:`If you plan to use an API key instead of browser sign-in, export it in this shell before launching:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`export ANTHROPIC_API_KEY=sk-ant-...
`})}),`
`,(0,n.jsx)(r.p,{children:`Start the interactive app:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum
`})}),`
`,(0,n.jsx)(r.h2,{id:`3-sign-in-and-pick-a-model`,children:`3. Sign in and pick a model`}),`
`,(0,n.jsx)(r.p,{children:`Your first interactive launch opens the six-step setup wizard:`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Sign in to your providers:`}),` Select a subscription or OAuth provider and press `,(0,n.jsx)(r.code,{children:`Enter`}),`, complete the browser login, and return to the terminal. You should see `,(0,n.jsxs)(r.strong,{children:[`Signed in to `,(0,n.jsx)(r.code,{children:`<provider>`})]}),` below the list. You can connect more than one provider; press `,(0,n.jsx)(r.code,{children:`Esc`}),` when finished (or immediately if you exported an API key).`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose your default model:`}),` Signing in discovers the provider's models and automatically selects a default model when none is set. Press `,(0,n.jsx)(r.code,{children:`Enter`}),` to confirm the highlighted choice, or type to search and pick another model for new sessions.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose glyph mode:`}),` Pick `,(0,n.jsx)(r.strong,{children:`Nerd Font`}),`, `,(0,n.jsx)(r.strong,{children:`Unicode`}),`, or `,(0,n.jsx)(r.strong,{children:`ASCII`}),` based on which preview row renders cleanly.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Choose composer shape:`}),` Pick your prompt and status-line layout.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Pick a theme:`}),` Move through the list to preview themes live, then press `,(0,n.jsx)(r.code,{children:`Enter`}),` to save.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Keep Continuum up to date:`}),` Choose `,(0,n.jsx)(r.strong,{children:`Update automatically`}),` (background updates applied on your next launch) or `,(0,n.jsx)(r.strong,{children:`Notify me`}),` (startup notice only). A source checkout never installs updates in the background; update it with `,(0,n.jsx)(r.code,{children:`git pull && bun setup`}),`.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Note:`}),` If you previously ran Continuum with another agent's home-directory configuration enabled (such as `,(0,n.jsx)(r.code,{children:`~/.claude`}),`, `,(0,n.jsx)(r.code,{children:`~/.codex`}),`, or `,(0,n.jsx)(r.code,{children:`~/.config/opencode`}),`), Continuum shows a one-time prompt offering to `,(0,n.jsx)(r.strong,{children:`Keep, symlinked`}),`, `,(0,n.jsx)(r.strong,{children:`Keep, copied`}),`, or `,(0,n.jsx)(r.strong,{children:`Don't keep`}),` those files in `,(0,n.jsx)(r.code,{children:`~/.continuum/agent`}),`, since Continuum now reads only project-level files from other agents.`]}),`
`,(0,n.jsxs)(r.p,{children:[`After the wizard finishes, the composer prompt opens in your project directory with your active model and git branch in the status line. Later launches go straight to the prompt. Use `,(0,n.jsx)(r.code,{children:`/login`}),` to add providers, `,(0,n.jsx)(r.code,{children:`/model`}),` to change your default model, or `,(0,n.jsx)(r.code,{children:`/setup`}),` to re-run the wizard.`]}),`
`,(0,n.jsx)(r.h2,{id:`4-run-your-first-task`,children:`4. Run your first task`}),`
`,(0,n.jsx)(r.p,{children:`Type a concrete request with a clear way to verify the result:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`Inspect this project for one small bug or inconsistency that can be verified locally. Explain what you found, make the smallest safe fix, and run the most relevant check.
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Press `,(0,n.jsx)(r.code,{children:`Enter`}),`. As Continuum works, you see:`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Tool cards`}),` for file reads, searches, edits, and shell commands. Press `,(0,n.jsx)(r.code,{children:`Ctrl+O`}),` to expand or collapse full tool output and diffs, or `,(0,n.jsx)(r.code,{children:`Ctrl+Shift+O`}),` to cycle tool display between detailed, concise (one row per call), and hidden.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Streamed reasoning and final summary`}),` explaining what changed and what the check reported.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`If Continuum starts heading in the wrong direction mid-turn, press `,(0,n.jsx)(r.code,{children:`Esc`}),` to stop the turn and send a correction, or type a message and press `,(0,n.jsx)(r.code,{children:`Enter`}),` to steer it.`]}),`
`,(0,n.jsx)(r.h2,{id:`5-review-the-change`,children:`5. Review the change`}),`
`,(0,n.jsx)(r.p,{children:`Before accepting the edit, inspect it from the same session.`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Run `,(0,n.jsx)(r.code,{children:`/git`}),` to open the fullscreen git view with split diffs and hunk staging.`]}),`
`,(0,n.jsx)(r.li,{children:`Or ask in plain language:`}),`
`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`Show me the diff and explain each changed file. Do not make more changes.
`})}),`
`,(0,n.jsxs)(r.p,{children:[`When the change looks right, ask Continuum to verify once more or run `,(0,n.jsx)(r.code,{children:`/commit`}),` to commit only the files Continuum changed without disturbing unrelated edits in your working tree.`]}),`
`,(0,n.jsx)(r.h2,{id:`6-exit-and-resume-later`,children:`6. Exit and resume later`}),`
`,(0,n.jsxs)(r.p,{children:[`Press `,(0,n.jsx)(r.code,{children:`Ctrl+D`}),` or enter `,(0,n.jsx)(r.code,{children:`/exit`}),` (or type `,(0,n.jsx)(r.code,{children:`exit`}),`, `,(0,n.jsx)(r.code,{children:`quit`}),`, or `,(0,n.jsx)(r.code,{children:`q`}),` in an empty session) to leave. Continuum saves every session locally automatically.`]}),`
`,(0,n.jsx)(r.p,{children:`To pick up the most recent session in the same project directory:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --continue
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The transcript and model reopen right where you left off. To choose from recent sessions instead — including sessions across all projects by pressing `,(0,n.jsx)(r.code,{children:`Tab`}),` in the picker — run:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --resume
`})}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`No models appear in `,(0,n.jsx)(r.strong,{children:`Choose your default model`})]}),(0,n.jsxs)(r.td,{children:[`Press `,(0,n.jsx)(r.code,{children:`Esc`}),` to finish setup, then run `,(0,n.jsx)(r.code,{children:`/login`}),` to sign in or export a provider API key and restart `,(0,n.jsx)(r.code,{children:`continuum`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Icons look like boxes or question marks`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/setup`}),` and switch `,(0,n.jsx)(r.strong,{children:`Choose glyph mode`}),` to `,(0,n.jsx)(r.strong,{children:`Unicode`}),` or `,(0,n.jsx)(r.strong,{children:`ASCII`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`Shift+Enter`}),` sends the message instead of adding a newline`]}),(0,n.jsxs)(r.td,{children:[`Use `,(0,n.jsx)(r.code,{children:`Ctrl+J`}),` or `,(0,n.jsx)(r.code,{children:`Alt+Enter`}),` in terminals that do not distinguish `,(0,n.jsx)(r.code,{children:`Shift+Enter`})]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/using`,children:`Using Continuum`}),`: master the composer, steering, follow-up queues, and shell shortcuts.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/how-it-works`,children:`How Continuum works`}),`: understand sessions, tools, approvals, compaction, and subagents.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`: connect additional OAuth accounts, API keys, and local endpoints.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/best-practices`,children:`Best practices`}),`: prompt clearly, plan before big changes, and keep sessions lean.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};