import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Customize`,slug:`ttsr`,title:`Stream rules`,lede:`Catch a specific mistake while the model is writing it, hand it the correction, and let it try again.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`A stream rule watches what the model writes, both its replies and the arguments of its tool calls, for a pattern you define. When the pattern appears, Continuum stops the output, gives the model your correction, and lets it continue from there. A bad edit is stopped before it reaches your files.`}),`
`,(0,n.jsxs)(r.p,{children:[`Use a stream rule for a mistake you can recognize by its text: a banned function, a dangerous shell flag, a phrase the model keeps using. The rule costs no context until it fires. For guidance that applies to every task, use a `,(0,n.jsx)(r.a,{href:`/docs/context-files`,children:`context file`}),` instead.`]}),`
`,(0,n.jsx)(r.p,{children:`Settings and the command line call this feature TTSR, short for time-traveling stream rules.`}),`
`,(0,n.jsx)(r.h2,{id:`write-your-first-rule`,children:`Write your first rule`}),`
`,(0,n.jsxs)(r.p,{children:[`Create `,(0,n.jsx)(r.code,{children:`.continuum/rules/no-force-push.md`}),` in your project:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
description: Block force pushes
condition: 'git push.*--force(?!-with-lease)'
scope: tool:bash
---

Do not force-push. If the remote has diverged, stop and tell the user what
differs. Use \`--force-with-lease\` only when the user asks for it.
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The file name is the rule's name. The frontmatter says when the rule fires: `,(0,n.jsx)(r.code,{children:`condition`}),` is a regular expression, and `,(0,n.jsx)(r.code,{children:`scope`}),` limits it to the `,(0,n.jsx)(r.code,{children:`bash`}),` tool. The body is the correction the model receives. Keep it short and say what to do instead.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Run `,(0,n.jsx)(r.code,{children:`/new`}),` to load the rule. The next time the model starts a `,(0,n.jsx)(r.code,{children:`git push --force`}),` command, Continuum stops the call before it runs and the model tries again with your instructions.`]}),`
`,(0,n.jsx)(r.h3,{id:`let-continuum-write-the-rule`,children:`Let Continuum write the rule`}),`
`,(0,n.jsx)(r.p,{children:`When the model has just done something you want to stop for good, describe it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/omfg stop adding "as any" casts to make type errors go away
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum drafts a rule from your complaint, checks it against the recent conversation, and asks where to save it: `,(0,n.jsx)(r.strong,{children:`This project (.continuum/rules)`}),` or `,(0,n.jsx)(r.strong,{children:`Global — all projects (~/.continuum/agent/rules)`}),`. The rule is active as soon as you see `,(0,n.jsx)(r.strong,{children:`Saved TTSR rule to`}),` and the path.`]}),`
`,(0,n.jsx)(r.h2,{id:`where-rules-go`,children:`Where rules go`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Scope`}),(0,n.jsx)(r.th,{children:`Location`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Project`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`.continuum/rules/<name>.md`}),` in the directory you start Continuum from`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`User`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`~/.continuum/agent/rules/<name>.md`})})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Files may end in `,(0,n.jsx)(r.code,{children:`.md`}),` or `,(0,n.jsx)(r.code,{children:`.mdc`}),`. Continuum also reads `,(0,n.jsx)(r.code,{children:`.agents/rules/`}),` and `,(0,n.jsx)(r.code,{children:`.agent/rules/`}),` in your project and home directory, and plugins can bundle rules.`]}),`
`,(0,n.jsxs)(r.p,{children:[`If two rules have the same name, the project rule wins over the user rule. Rules are read when a session starts and again on `,(0,n.jsx)(r.code,{children:`/new`}),` and `,(0,n.jsx)(r.code,{children:`/clear`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`test-a-rule`,children:`Test a rule`}),`
`,(0,n.jsx)(r.p,{children:`Check a rule from the shell before you rely on it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum ttsr test --rule .continuum/rules/no-force-push.md \\
  --source tool --tool bash 'git push origin main --force'
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The rule should appear as triggered. `,(0,n.jsx)(r.code,{children:`--source`}),`, `,(0,n.jsx)(r.code,{children:`--tool`}),`, and `,(0,n.jsx)(r.code,{children:`--path`}),` describe where the text would appear, because `,(0,n.jsx)(r.code,{children:`scope`}),` depends on them.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Command`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum ttsr list`})}),(0,n.jsx)(r.td,{children:`Lists every active rule with its triggers, scope, and source file.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum ttsr test '<text>'`})}),(0,n.jsxs)(r.td,{children:[`Reports which rules the text triggers. Add `,(0,n.jsx)(r.code,{children:`--verbose`}),` to see why the others did not.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum ttsr test <file>`})}),(0,n.jsx)(r.td,{children:`Tests the contents of a file as if the model were writing it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum ttsr scan [dir]`})}),(0,n.jsxs)(r.td,{children:[`Finds existing files that already match your rules. Add `,(0,n.jsx)(r.code,{children:`--rule <file>`}),` to scan for one rule.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`what-happens-when-a-rule-fires`,children:`What happens when a rule fires`}),`
`,(0,n.jsx)(r.p,{children:`By default a match interrupts the model at once.`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsx)(r.li,{children:`Continuum stops the response. A tool call that matched does not run.`}),`
`,(0,n.jsxs)(r.li,{children:[`The transcript shows `,(0,n.jsx)(r.strong,{children:`Injecting rule:`}),` and the rule's name.`]}),`
`,(0,n.jsx)(r.li,{children:`The partial output is thrown away, and the rule's body is given to the model.`}),`
`,(0,n.jsx)(r.li,{children:`The model writes a new response with the correction in view.`}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`A rule replaces nothing on its own. It tells the model what was wrong, and the model does the rewrite. Write the body as an instruction, not as a diff.`}),`
`,(0,n.jsx)(r.h2,{id:`when-rules-are-checked`,children:`When rules are checked`}),`
`,(0,n.jsx)(r.p,{children:`How a rule is triggered decides when Continuum checks it and whether it can interrupt.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Trigger`}),(0,n.jsx)(r.th,{children:`Checked`}),(0,n.jsx)(r.th,{children:`Can interrupt`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`condition`}),`, a regular expression`]}),(0,n.jsx)(r.td,{children:`While text streams, on replies and on tool call arguments`}),(0,n.jsx)(r.td,{children:`Yes`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`astCondition`}),`, a code structure pattern`]}),(0,n.jsx)(r.td,{children:`When an edit or write call is complete, before it runs`}),(0,n.jsx)(r.td,{children:`Yes, by blocking the call`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`question`}),`, a yes-or-no question`]}),(0,n.jsx)(r.td,{children:`After a reply, a reasoning block, or a tool call is complete`}),(0,n.jsx)(r.td,{children:`No`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`A rule that cannot interrupt, because of its trigger or its `,(0,n.jsx)(r.code,{children:`interruptMode`}),`, is checked once at the end of the output instead of during it. Continuum still delivers its correction:`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`For a tool call, the call runs, and the correction arrives next to the tool's result.`}),`
`,(0,n.jsx)(r.li,{children:`For reply text, the reply finishes, and the correction follows as a hidden message that the model answers.`}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`Continuum also runs a final check when each reply, reasoning block, and tool call ends, so a pattern that spans several lines is not missed.`}),`
`,(0,n.jsx)(r.h2,{id:`choose-what-a-rule-watches`,children:`Choose what a rule watches`}),`
`,(0,n.jsxs)(r.p,{children:[`Without `,(0,n.jsx)(r.code,{children:`scope`}),`, a rule watches reply text and all tool calls, but not the model's reasoning. Set `,(0,n.jsx)(r.code,{children:`scope`}),` to narrow it:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Scope`}),(0,n.jsx)(r.th,{children:`Watches`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`text`})}),(0,n.jsx)(r.td,{children:`Reply text.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`thinking`})}),(0,n.jsx)(r.td,{children:`The model's reasoning, when the provider shows it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool`})}),(0,n.jsx)(r.td,{children:`Every tool call.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool:bash`})}),(0,n.jsx)(r.td,{children:`One tool, by name.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool:edit(*.ts)`})}),(0,n.jsx)(r.td,{children:`One tool, only for files that match the glob.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`List several as a YAML list or a comma-separated string:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`scope: "tool:edit(*.rs), tool:write(*.rs)"
`})}),`
`,(0,n.jsx)(r.p,{children:`For the edit and write tools, Continuum matches the code being added, not the tool's raw arguments. Code that is already in the file and not repeated in the call is invisible to the rule.`}),`
`,(0,n.jsx)(r.p,{children:`A narrow scope matters. A rule that watches everything fires on discussion, logs, and unrelated code.`}),`
`,(0,n.jsx)(r.h2,{id:`interrupt-or-only-remind`,children:`Interrupt or only remind`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`interruptMode`}),` sets whether a match stops the model. Put it in a rule's frontmatter, or set `,(0,n.jsx)(r.code,{children:`ttsr.interruptMode`}),` for all rules.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Value`}),(0,n.jsx)(r.th,{children:`Behavior`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`always`})}),(0,n.jsx)(r.td,{children:`Stop on any match. This is the default.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`prose-only`})}),(0,n.jsx)(r.td,{children:`Stop on reply text and reasoning. Let tool calls finish, then remind.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool-only`})}),(0,n.jsx)(r.td,{children:`Stop tool calls. Let reply text finish, then remind.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`never`})}),(0,n.jsx)(r.td,{children:`Never stop. Deliver the correction after the output ends.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`never`}),` for style rules where finishing the edit is harmless. Do not use it for an action that must not run.`]}),`
`,(0,n.jsx)(r.h2,{id:`let-a-rule-fire-more-than-once`,children:`Let a rule fire more than once`}),`
`,(0,n.jsxs)(r.p,{children:[`By default a rule fires once per session, and resuming the session does not re-arm it. Change that for one rule with `,(0,n.jsx)(r.code,{children:`repeatMode`}),` in its frontmatter, or for all rules with the `,(0,n.jsx)(r.code,{children:`ttsr.repeatMode`}),` setting.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Value`}),(0,n.jsx)(r.th,{children:`Behavior`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`once`})}),(0,n.jsx)(r.td,{children:`Fire once per session. This is the default.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`after-gap`})}),(0,n.jsxs)(r.td,{children:[`Fire again after `,(0,n.jsx)(r.code,{children:`ttsr.repeatGap`}),` completed turns.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`always`})}),(0,n.jsx)(r.td,{children:`Fire at most once per turn. Only available in a rule's frontmatter.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`ask-a-question-instead-of-matching-text`,children:`Ask a question instead of matching text`}),`
`,(0,n.jsxs)(r.p,{children:[`Some mistakes have no fixed wording. A rule with `,(0,n.jsx)(r.code,{children:`question`}),` is judged by a model:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
description: Catch unverified claims that tests pass
question: "Does the reply claim tests pass without showing that they were run?"
scope: text
---

Do not say tests pass unless you ran them in this session. Run them, or say
that they have not been run.
`})}),`
`,(0,n.jsxs)(r.p,{children:[`After each reply or tool call in scope, Continuum sends the question to the model in the `,(0,n.jsx)(r.code,{children:`judge`}),` role. A yes delivers the rule as a warning. A judged rule never interrupts.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Judging costs a model call per output, so it is controlled by the `,(0,n.jsx)(r.code,{children:`ttsr.judge`}),` setting. With the default, `,(0,n.jsx)(r.code,{children:`auto`}),`, Continuum judges only when the `,(0,n.jsx)(r.code,{children:`judge`}),` role points at a dedicated judge model. Set it to `,(0,n.jsx)(r.code,{children:`on`}),` to judge with whatever model the role resolves to, or `,(0,n.jsx)(r.code,{children:`off`}),` to disable judged rules. See `,(0,n.jsx)(r.a,{href:`/docs/roles`,children:`Models & roles`}),` for roles.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Add a `,(0,n.jsx)(r.code,{children:`condition`}),` to a judged rule to ask the question only when the pattern matches first.`]}),`
`,(0,n.jsx)(r.h2,{id:`more-examples`,children:`More examples`}),`
`,(0,n.jsxs)(r.p,{children:[`Match code structure instead of text. `,(0,n.jsx)(r.code,{children:`astCondition`}),` takes ast-grep patterns and runs on edit and write calls:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
description: Do not cast to any
astCondition:
  - "$VALUE as any"
scope: "tool:edit(*.ts), tool:write(*.ts)"
---

Keep the real type. Narrow it or model it instead of casting to \`any\`.
`})}),`
`,(0,n.jsx)(r.p,{children:`Remind without interrupting, every turn it happens:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
description: No filler openers
condition: "(?im)^(great question|you're absolutely right)"
scope: text
interruptMode: never
repeatMode: always
---

Start with the answer. Do not open with praise or agreement.
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Apply a rule to the main session only, so subagents are not interrupted. In `,(0,n.jsx)(r.code,{children:`agents`}),`, `,(0,n.jsx)(r.code,{children:`main`}),` is the top-level session; any other name is a subagent, such as `,(0,n.jsx)(r.code,{children:`scout`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-md`,children:`---
description: Do not leave TODO comments in code
condition: "TODO"
scope: "tool:edit, tool:write"
agents: main
---

Finish the work instead of leaving a TODO. If something is out of scope, say so
in your reply.
`})}),`
`,(0,n.jsx)(r.h2,{id:`built-in-rules`,children:`Built-in rules`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum ships a set of rules for common mistakes in Go, Rust, and TypeScript code. Their names start with `,(0,n.jsx)(r.code,{children:`go-`}),`, `,(0,n.jsx)(r.code,{children:`rs-`}),`, and `,(0,n.jsx)(r.code,{children:`ts-`}),`. All of them remind and never interrupt. Run `,(0,n.jsx)(r.code,{children:`continuum ttsr list`}),` to see them.`]}),`
`,(0,n.jsx)(r.p,{children:`Turn one off by name, or turn off the whole set:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum config set ttsr.disabledRules '["ts-no-any"]'
continuum config set ttsr.builtinRules false
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`ttsr.disabledRules`}),` also works for your own rules.`]}),`
`,(0,n.jsx)(r.h2,{id:`rule-frontmatter`,children:`Rule frontmatter`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Field`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`description`})}),(0,n.jsx)(r.td,{children:`A one-line summary, shown when rules are listed.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`condition`})}),(0,n.jsxs)(r.td,{children:[`One regular expression or a list. Any one can trigger. JavaScript syntax; a leading `,(0,n.jsx)(r.code,{children:`(?i)`}),`, `,(0,n.jsx)(r.code,{children:`(?m)`}),`, or `,(0,n.jsx)(r.code,{children:`(?s)`}),` sets flags.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`astCondition`})}),(0,n.jsx)(r.td,{children:`One ast-grep pattern or a list. Runs on edit and write calls for files with a known extension.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`question`})}),(0,n.jsx)(r.td,{children:`A yes-or-no question for the judge model.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`scope`})}),(0,n.jsx)(r.td,{children:`Where the rule watches. See the table above.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`globs`})}),(0,n.jsx)(r.td,{children:`File patterns. The rule applies only when the tool call touches a matching file.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`interruptMode`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`always`}),`, `,(0,n.jsx)(r.code,{children:`prose-only`}),`, `,(0,n.jsx)(r.code,{children:`tool-only`}),`, or `,(0,n.jsx)(r.code,{children:`never`}),`, for this rule.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`repeatMode`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`once`}),`, `,(0,n.jsx)(r.code,{children:`after-gap`}),`, or `,(0,n.jsx)(r.code,{children:`always`}),`, for this rule.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`agents`})}),(0,n.jsx)(r.td,{children:`Agent names or patterns the rule applies to. Leave it out to apply everywhere.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`A rule needs at least one of `,(0,n.jsx)(r.code,{children:`condition`}),`, `,(0,n.jsx)(r.code,{children:`astCondition`}),`, or `,(0,n.jsx)(r.code,{children:`question`}),` to be a stream rule. A rule file with none of them works differently: with `,(0,n.jsx)(r.code,{children:`alwaysApply: true`}),` its body is sent on every request, and with only a `,(0,n.jsx)(r.code,{children:`description`}),` the model sees the name and description and reads the body when it seems relevant.`]}),`
`,(0,n.jsx)(r.h2,{id:`settings`,children:`Settings`}),`
`,(0,n.jsxs)(r.p,{children:[`Find these under `,(0,n.jsx)(r.strong,{children:`Context`}),`, then `,(0,n.jsx)(r.strong,{children:`Rules (TTSR)`}),`, in `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Setting`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.enabled`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Turns stream rules on or off.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.interruptMode`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`always`})}),(0,n.jsxs)(r.td,{children:[`When a match stops the model. A rule's own `,(0,n.jsx)(r.code,{children:`interruptMode`}),` wins.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.contextMode`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`discard`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`discard`}),` throws away the interrupted output before the retry. `,(0,n.jsx)(r.code,{children:`keep`}),` leaves it in the conversation.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.repeatMode`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`once`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`once`}),` or `,(0,n.jsx)(r.code,{children:`after-gap`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.repeatGap`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`10`})}),(0,n.jsxs)(r.td,{children:[`Completed turns before a rule can fire again in `,(0,n.jsx)(r.code,{children:`after-gap`}),` mode.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.judge`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`auto`})}),(0,n.jsxs)(r.td,{children:[`When `,(0,n.jsx)(r.code,{children:`question`}),` rules are judged: `,(0,n.jsx)(r.code,{children:`auto`}),`, `,(0,n.jsx)(r.code,{children:`on`}),`, or `,(0,n.jsx)(r.code,{children:`off`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.builtinRules`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Loads the rules that ship with Continuum.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ttsr.disabledRules`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`[]`})}),(0,n.jsx)(r.td,{children:`Rule names to ignore.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`limits`,children:`Limits`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`A rule reacts; it does not prevent. It cannot help until the pattern appears.`}),`
`,(0,n.jsx)(r.li,{children:`A match cannot undo a tool call that already finished. Rules that must block an action need an interrupting mode and a scope on that tool.`}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`astCondition`}),` sees only the code a call adds, and only when the file extension identifies the language.`]}),`
`,(0,n.jsx)(r.li,{children:`The rule body is sent to the model when the rule fires. Do not put secrets in it.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`For a check that must run code, or must hold no matter what the model writes, use a hook in an `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`extension`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum ttsr list`}),` does not show the rule.`]}),(0,n.jsxs)(r.td,{children:[`Check that the file is in `,(0,n.jsx)(r.code,{children:`.continuum/rules/`}),` of the directory you run from, starts with `,(0,n.jsx)(r.code,{children:`---`}),` on the first line, and has a `,(0,n.jsx)(r.code,{children:`condition`}),`, `,(0,n.jsx)(r.code,{children:`astCondition`}),`, or `,(0,n.jsx)(r.code,{children:`question`}),`. Check that the name is not in `,(0,n.jsx)(r.code,{children:`ttsr.disabledRules`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum ttsr test`}),` does not trigger.`]}),(0,n.jsxs)(r.td,{children:[`Add `,(0,n.jsx)(r.code,{children:`--verbose`}),`. Pass the same `,(0,n.jsx)(r.code,{children:`--source`}),`, `,(0,n.jsx)(r.code,{children:`--tool`}),`, and `,(0,n.jsx)(r.code,{children:`--path`}),` the live call would have. An `,(0,n.jsx)(r.code,{children:`astCondition`}),` needs `,(0,n.jsx)(r.code,{children:`--source tool`}),` and a `,(0,n.jsx)(r.code,{children:`--path`}),` with a file extension.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The test triggers but a live session does not.`}),(0,n.jsxs)(r.td,{children:[`The rule already fired once in this session, or the session started before you saved the file. Run `,(0,n.jsx)(r.code,{children:`/new`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A `,(0,n.jsx)(r.code,{children:`question`}),` rule never fires.`]}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`ttsr.judge`}),` is `,(0,n.jsx)(r.code,{children:`auto`}),` and no judge model is set. Set `,(0,n.jsx)(r.code,{children:`ttsr.judge`}),` to `,(0,n.jsx)(r.code,{children:`on`}),`. `,(0,n.jsx)(r.code,{children:`continuum ttsr test`}),` never calls the judge, so it reports these rules as not triggered.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A rule fires too often.`}),(0,n.jsxs)(r.td,{children:[`Tighten `,(0,n.jsx)(r.code,{children:`condition`}),`, add a tool and file `,(0,n.jsx)(r.code,{children:`scope`}),`, or add `,(0,n.jsx)(r.code,{children:`globs`}),`. Add its name to `,(0,n.jsx)(r.code,{children:`ttsr.disabledRules`}),` while you revise it.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The interrupted text stays in the conversation.`}),(0,n.jsxs)(r.td,{children:[`Set `,(0,n.jsx)(r.code,{children:`ttsr.contextMode`}),` back to `,(0,n.jsx)(r.code,{children:`discard`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A regular expression is ignored.`}),(0,n.jsx)(r.td,{children:`It did not compile. Use JavaScript syntax, and quote the value in YAML with single quotes so backslashes survive.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/context-files`,children:`Context files`}),`: guidance that applies before any mistake is made`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/skills`,children:`Skills`}),`: playbooks loaded for a kind of task`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`: hooks that run code around tool calls`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`: decide which tool calls need your consent`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};