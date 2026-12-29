import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Get started`,slug:`best-practices`,title:`Best practices`,lede:`Write prompts that land on the first pass, verify changes reliably, and keep long sessions sharp.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,li:`li`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`Good results with Continuum come less from clever wording and more from giving clear constraints, a real verification step, and clean context. These habits save turns on both small fixes and multi-file refactors.`}),`
`,(0,n.jsx)(r.h2,{id:`write-prompts-with-four-parts`,children:`Write prompts with four parts`}),`
`,(0,n.jsxs)(r.p,{children:[`A prompt that includes a `,(0,n.jsx)(r.strong,{children:`goal`}),`, `,(0,n.jsx)(r.strong,{children:`context`}),`, `,(0,n.jsx)(r.strong,{children:`constraints`}),`, and `,(0,n.jsx)(r.strong,{children:`done-when`}),` usually finishes in one pass instead of four.`]}),`
`,(0,n.jsx)(r.p,{children:`Weak prompt:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`Fix the retry bug in the HTTP client.
`})}),`
`,(0,n.jsx)(r.p,{children:`Strong prompt:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`Fix the retry bug where 429 responses ignore the Retry-After header.
Context: client code is in src/http/client.ts and tests are in test/http/client.test.ts.
Constraints: keep the public fetchWithRetry signature unchanged and do not add dependencies.
Done when: a new test covers both delta-seconds and HTTP-date Retry-After headers and \`bun test test/http/client.test.ts\` passes.
`})}),`
`,(0,n.jsx)(r.p,{children:`You do not need to paste file contents — pointing Continuum to the right area and stating what must not change is enough.`}),`
`,(0,n.jsx)(r.h2,{id:`plan-before-large-changes`,children:`Plan before large changes`}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.a,{href:`/docs/plan`,children:`Plan mode`}),` (`,(0,n.jsx)(r.code,{children:`/plan`}),` or `,(0,n.jsx)(r.code,{children:`Alt+Shift+P`}),`) whenever a task touches several files, alters a schema or API, or has multiple valid designs.`]}),`
`,(0,n.jsx)(r.p,{children:`In Plan mode, Continuum inspects the repository without editing files and writes a concrete plan for you to review. Catching a wrong assumption in a 20-line plan takes seconds; unwinding edits across ten files takes minutes. Once you approve the plan, Continuum implements it step by step.`}),`
`,(0,n.jsxs)(r.p,{children:[`For tasks that benefit from a stronger planner and a faster implementer, enable `,(0,n.jsx)(r.a,{href:`/docs/prewalk`,children:`Prewalk`}),` to pair your `,(0,n.jsx)(r.code,{children:`plan`}),` model with your everyday coding model automatically.`]}),`
`,(0,n.jsx)(r.h2,{id:`keep-standing-instructions-in-context-files`,children:`Keep standing instructions in context files`}),`
`,(0,n.jsxs)(r.p,{children:[`Do not repeat the same build commands, style rules, or architectural quirks in every prompt. Run `,(0,n.jsx)(r.code,{children:`/init`}),` to draft a starter `,(0,n.jsx)(r.code,{children:`AGENTS.md`}),`, or create `,(0,n.jsx)(r.code,{children:`.continuum/AGENTS.md`}),` for project background and `,(0,n.jsx)(r.code,{children:`.continuum/RULES.md`}),` for short rules that must hold on every turn (including in subagents).`]}),`
`,(0,n.jsxs)(r.p,{children:[`Keep context files concise. Every line in `,(0,n.jsx)(r.code,{children:`AGENTS.md`}),` is sent on every turn:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Put this in…`}),(0,n.jsx)(r.th,{children:`When…`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.a,{href:`/docs/context-files`,children:`Context files`}),` (`,(0,n.jsx)(r.code,{children:`AGENTS.md`}),`, `,(0,n.jsx)(r.code,{children:`RULES.md`}),`)`]}),(0,n.jsx)(r.td,{children:`The rule applies to almost every task in the repo`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.a,{href:`/docs/skills`,children:`Skills`})}),(0,n.jsx)(r.td,{children:`The workflow is detailed and only needed occasionally (migrations, release checklists)`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.a,{href:`/docs/ttsr`,children:`Stream rules`})}),(0,n.jsx)(r.td,{children:`The model keeps repeating a specific mistake and should be corrected only when it happens`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.a,{href:`/docs/prompt-templates`,children:`Prompt templates`})}),(0,n.jsx)(r.td,{children:`You run the same parameterized prompt repeatedly`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`verify-every-change`,children:`Verify every change`}),`
`,(0,n.jsx)(r.p,{children:`Never stop at "looks right." Give Continuum a fast, local check to run — a focused unit test, typecheck, or linter target — rather than the entire test suite on every edit.`}),`
`,(0,n.jsx)(r.p,{children:`Before wrapping up a change:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Open `,(0,n.jsx)(r.code,{children:`/git`}),` to read the split diff and stage hunks, or run `,(0,n.jsx)(r.code,{children:`/review`}),` for an automated review of your local diff or a pull request.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Run `,(0,n.jsx)(r.code,{children:`/commit`}),` when you are working in a tree alongside your own edits or other tools: it stages and commits only the changes Continuum and its subagents made.`]}),`
`,(0,n.jsx)(r.li,{children:`If a check fails, let Continuum read the failure output and fix the root cause instead of patching around symptoms.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/review`,children:`Code review`}),` and `,(0,n.jsx)(r.a,{href:`/docs/commit`,children:`Commits & git`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`delegate-when-work-actually-splits`,children:`Delegate when work actually splits`}),`
`,(0,n.jsx)(r.p,{children:`Keep your main session focused on one thread of work and offload side tracks:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Quick side question without cluttering context:`}),` use `,(0,n.jsx)(r.code,{children:`/btw`}),` (or start a message with `,(0,n.jsx)(r.code,{children:`?`}),`) for an answer that stays outside your main transcript, or `,(0,n.jsx)(r.code,{children:`/tan`}),` for a short exploratory tangent.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Parallel independent work:`}),` ask Continuum to fan out independent investigations or edits across `,(0,n.jsx)(r.a,{href:`/docs/subagents`,children:`Subagents`}),` (for example, auditing three packages in parallel). Press `,(0,n.jsx)(r.code,{children:`Alt+A`}),` to open Agent Hub, watch progress, or steer a worker.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Objective, unattended iteration:`}),` use `,(0,n.jsx)(r.a,{href:`/docs/goal`,children:`Goals & loops`}),` (`,(0,n.jsx)(r.code,{children:`/goal`}),` or `,(0,n.jsx)(r.code,{children:`/loop --until <command>`}),`) when you have an automated pass/fail command such as a test suite or benchmark.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Continuous second-opinion review:`}),` enable `,(0,n.jsx)(r.a,{href:`/docs/advisor`,children:`Advisor`}),` on sensitive refactors so a second model flags gaps while you work.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`match-the-model-to-the-task`,children:`Match the model to the task`}),`
`,(0,n.jsx)(r.p,{children:`You do not need your slowest, most expensive model for every turn:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Use `,(0,n.jsx)(r.code,{children:`/switch`}),` (`,(0,n.jsx)(r.code,{children:`Alt+P`}),`) to swap models for the current session without changing your global default (`,(0,n.jsx)(r.code,{children:`/model`}),` or `,(0,n.jsx)(r.code,{children:`Alt+M`}),`).`]}),`
`,(0,n.jsxs)(r.li,{children:[`Press `,(0,n.jsx)(r.code,{children:`Shift+Tab`}),` or run `,(0,n.jsx)(r.code,{children:`/effort`}),` to raise reasoning effort on hard debugging and lower it on mechanical edits.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Toggle `,(0,n.jsx)(r.code,{children:`/fast`}),` or `,(0,n.jsx)(r.code,{children:`/ultrafast`}),` for quick iterations, and `,(0,n.jsx)(r.code,{children:`/slow`}),` when you want your deeper reasoning role.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Save combinations of roles and thinking levels with `,(0,n.jsx)(r.code,{children:`/modelpreset`}),` so you can switch setups in one command.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Use one-word `,(0,n.jsx)(r.strong,{children:`magic keywords`}),` directly inside a prompt when you want a per-turn boost — such as `,(0,n.jsx)(r.code,{children:`ultrathink`}),` for maximum reasoning, `,(0,n.jsx)(r.code,{children:`chillax`}),` for minimum effort, or `,(0,n.jsx)(r.code,{children:`orchestrate`}),` for multi-agent dispatch. See `,(0,n.jsx)(r.a,{href:`/docs/prompt-templates`,children:`Prompt templates & keywords`}),` for the full list and how to toggle them.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/roles`,children:`Models & roles`}),` and `,(0,n.jsx)(r.a,{href:`/docs/usage`,children:`Speed, usage & cost`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`keep-sessions-lean`,children:`Keep sessions lean`}),`
`,(0,n.jsx)(r.p,{children:`Long, meandering transcripts degrade model focus and increase cost per turn.`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`One task per session:`}),` When you move to an unrelated task, start fresh with `,(0,n.jsx)(r.code,{children:`/new`}),` (or `,(0,n.jsx)(r.code,{children:`/clear`}),` to drop context while keeping the session).`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Compact or hand off early:`}),` Auto-compaction kicks in before the window fills (capped at 690,000 tokens on million-token models), but running `,(0,n.jsx)(r.code,{children:`/compact`}),` or `,(0,n.jsx)(r.code,{children:`/handoff`}),` right after finishing a milestone gives you a cleaner summary than waiting until the limit.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Rewind dead ends instead of arguing:`}),` If a branch went wrong, open `,(0,n.jsx)(r.code,{children:`/tree`}),`, jump back to the last good turn, and try again with clearer constraints. The failed attempt disappears from active context while staying saved in history.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/plan`,children:`Plan mode`}),`: review and refine an implementation plan before any code changes.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/prompt-templates`,children:`Prompt templates & keywords`}),`: reusable slash commands and magic keywords (`,(0,n.jsx)(r.code,{children:`ultrathink`}),`, `,(0,n.jsx)(r.code,{children:`chillax`}),`, `,(0,n.jsx)(r.code,{children:`orchestrate`}),`, `,(0,n.jsx)(r.code,{children:`workflowz`}),`, `,(0,n.jsx)(r.code,{children:`jevify`}),`).`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/context`,children:`Context & compaction`}),`: manage context size, compaction methods, and clean handoffs.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/session-tree`,children:`Session tree`}),`: rewind mistakes and fork alternative approaches without losing history.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};