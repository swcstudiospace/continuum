import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`headless`,title:`Headless & CI`,lede:`Run Continuum from a script or pipeline, get its answer on stdout, and control what it may do when nobody is watching.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsxs)(r.p,{children:[`Continuum runs without its terminal UI when you pass `,(0,n.jsx)(r.code,{children:`-p`}),`. It takes a prompt, works until the task is done, prints the answer, and exits. Use this for shell scripts, cron jobs, git hooks, and CI.`]}),`
`,(0,n.jsxs)(r.p,{children:[`A headless run is one prompt in, one answer out. If your program needs to hold a session open and send several prompts, cancel work, or answer approval requests, use `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`. If your program is a Bun application, the `,(0,n.jsx)(r.a,{href:`/docs/sdk`,children:`SDK`}),` runs Continuum in the same process.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p "Summarize the last commit in two sentences"
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The answer goes to stdout. Progress and diagnostics go to stderr, starting with `,(0,n.jsx)(r.code,{children:`Working...`}),`. Nothing else is written to stdout, so you can pipe or capture it directly:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`summary=$(continuum -p "Summarize the last commit in two sentences")
`})}),`
`,(0,n.jsx)(r.h2,{id:`choose-a-way-to-run-continuum-without-the-ui`,children:`Choose a way to run Continuum without the UI`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`You want to`}),(0,n.jsx)(r.th,{children:`Use`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Get one answer as plain text`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum -p "prompt"`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Log progress, tool calls, and token usage`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum --mode json "prompt"`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Keep one session open and drive it from your program`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum --mode rpc`}),`; see `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Call Continuum from a Bun application`}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.a,{href:`/docs/sdk`,children:`SDK`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Use Continuum inside an editor`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum acp`}),`; see `,(0,n.jsx)(r.a,{href:`/docs/acp`,children:`Editors (ACP)`})]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum is headless when any of these is true: you passed `,(0,n.jsx)(r.code,{children:`-p`}),` (`,(0,n.jsx)(r.code,{children:`--print`}),`), you passed `,(0,n.jsx)(r.code,{children:`--mode`}),`, or stdin is not a terminal. A bare `,(0,n.jsx)(r.code,{children:`continuum "prompt"`}),` in a terminal still opens the interactive UI.`]}),`
`,(0,n.jsx)(r.h2,{id:`give-continuum-its-input`,children:`Give Continuum its input`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`A prompt argument.`}),` Quote it so the shell passes it as one argument.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p "List every TODO under src with its file and line"
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Piped text.`}),` Continuum reads stdin to the end, then puts your prompt after it. Piping alone is enough to make the run headless, but pass `,(0,n.jsx)(r.code,{children:`-p`}),` anyway so the script reads clearly.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`git diff main...HEAD | continuum -p "Review this diff for bugs. Be specific."
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Files.`}),` Prefix a path with `,(0,n.jsx)(r.code,{children:`@`}),` to attach it. Text files are added to the prompt and images are sent as images.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p @error.log @screenshot.png "Why does the upload fail?"
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Several prompts.`}),` Extra arguments run one after another in the same session, so later prompts see earlier answers. Only the last answer is printed in text mode.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p "Find the slowest test in tests/api" "Now explain why it is slow"
`})}),`
`,(0,n.jsxs)(r.p,{children:[`A prompt argument that is `,(0,n.jsx)(r.code,{children:`/compact`}),`, `,(0,n.jsx)(r.code,{children:`/handoff`}),`, `,(0,n.jsx)(r.code,{children:`/retry`}),`, or `,(0,n.jsx)(r.code,{children:`/mcp reauth <name>`}),` runs as that command instead of going to the model, and `,(0,n.jsx)(r.code,{children:`/skill:<name>`}),` at the start of a prompt argument runs that skill. Text that arrives on stdin or through `,(0,n.jsx)(r.code,{children:`@file`}),` is never treated as a command, and the first prompt argument that follows it always goes to the model.`]}),`
`,(0,n.jsx)(r.h2,{id:`choose-an-output-mode`,children:`Choose an output mode`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:(0,n.jsx)(r.code,{children:`--mode`})}),(0,n.jsx)(r.th,{children:`What stdout contains`}),(0,n.jsx)(r.th,{children:`Use it for`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`text`})}),(0,n.jsxs)(r.td,{children:[`The final answer as plain text. This is what `,(0,n.jsx)(r.code,{children:`-p`}),` gives you.`]}),(0,n.jsx)(r.td,{children:`Scripts that want the answer`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`json`})}),(0,n.jsx)(r.td,{children:`One JSON object per line: the session header, then every event`}),(0,n.jsx)(r.td,{children:`Logs, dashboards, extracting tool calls or usage`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`rpc`}),`, `,(0,n.jsx)(r.code,{children:`rpc-ui`})]}),(0,n.jsx)(r.td,{children:`A two-way protocol, not a one-shot run`}),(0,n.jsxs)(r.td,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`acp`})}),(0,n.jsx)(r.td,{children:`The Agent Client Protocol`}),(0,n.jsxs)(r.td,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/acp`,children:`Editors (ACP)`})]})]})]})]}),`
`,(0,n.jsx)(r.h3,{id:`text`,children:`Text`}),`
`,(0,n.jsxs)(r.p,{children:[`Text mode prints only the text of the final assistant message. Tool calls, intermediate messages, and thinking are left out. Add `,(0,n.jsx)(r.code,{children:`--print-thoughts`}),` to include thinking blocks.`]}),`
`,(0,n.jsx)(r.p,{children:`stderr carries what a person watching the job would want to know:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`Working...`}),` when the first turn starts.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`Retrying (1/3): <reason>`}),` when a provider request fails and Continuum retries.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`Warning: ...`}),` lines, for example when an MCP server did not connect.`]}),`
`,(0,n.jsx)(r.li,{children:`The error message, when the run fails. In that case stdout stays empty.`}),`
`]}),`
`,(0,n.jsx)(r.h3,{id:`json-event-stream`,children:`JSON event stream`}),`
`,(0,n.jsxs)(r.p,{children:[`JSON mode prints every event as it happens. Redirect it to a file and read it with `,(0,n.jsx)(r.code,{children:`jq`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --mode json "Find every TODO under src" > run.jsonl
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The stream looks like this. Messages are trimmed to their main fields here, and the `,(0,n.jsx)(r.code,{children:`messages`}),` array of `,(0,n.jsx)(r.code,{children:`agent_end`}),` is left empty.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{"type":"session","version":3,"id":"019c625b-b900-7000-8000-000000000001","timestamp":"2026-11-18T10:12:03.000Z","cwd":"/home/me/api"}
{"type":"agent_start"}
{"type":"turn_start"}
{"type":"message_end","message":{"role":"assistant","content":[{"type":"toolCall","id":"toolu_01","name":"grep","arguments":{"pattern":"TODO","path":"src"}}],"stopReason":"toolUse"}}
{"type":"tool_execution_start","toolCallId":"toolu_01","toolName":"grep","args":{"pattern":"TODO","path":"src"}}
{"type":"tool_execution_end","toolCallId":"toolu_01","toolName":"grep","result":{"content":[{"type":"text","text":"src/app.ts:14: // TODO retry"}]}}
{"type":"turn_start"}
{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"There is one TODO"}}
{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"There is one TODO: src/app.ts:14."}],"stopReason":"stop"}}
{"type":"agent_end","messages":[],"isTerminal":true,"yielded":true}
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.th,{children:[`Line `,(0,n.jsx)(r.code,{children:`type`})]}),(0,n.jsx)(r.th,{children:`What it tells you`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session`})}),(0,n.jsxs)(r.td,{children:[`The first line. The session's `,(0,n.jsx)(r.code,{children:`id`}),`, `,(0,n.jsx)(r.code,{children:`cwd`}),`, and format `,(0,n.jsx)(r.code,{children:`version`}),`. Use the `,(0,n.jsx)(r.code,{children:`id`}),` with `,(0,n.jsx)(r.code,{children:`--resume`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`agent_start`}),`, `,(0,n.jsx)(r.code,{children:`agent_end`})]}),(0,n.jsxs)(r.td,{children:[`A run started or stopped. `,(0,n.jsx)(r.code,{children:`agent_end`}),` with `,(0,n.jsx)(r.code,{children:`isTerminal: false`}),` means the run continues, for example after a retry or when a background job reports back. The last `,(0,n.jsx)(r.code,{children:`agent_end`}),` has `,(0,n.jsx)(r.code,{children:`isTerminal: true`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`turn_start`}),`, `,(0,n.jsx)(r.code,{children:`turn_end`})]}),(0,n.jsx)(r.td,{children:`One model response and the tool results that followed it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`message_start`}),`, `,(0,n.jsx)(r.code,{children:`message_end`})]}),(0,n.jsxs)(r.td,{children:[`A complete user, assistant, or tool-result message. `,(0,n.jsx)(r.code,{children:`message_end`}),` on an assistant message carries `,(0,n.jsx)(r.code,{children:`usage`}),` and `,(0,n.jsx)(r.code,{children:`stopReason`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`message_update`})}),(0,n.jsxs)(r.td,{children:[`A streaming delta only: `,(0,n.jsx)(r.code,{children:`text_delta`}),`, `,(0,n.jsx)(r.code,{children:`thinking_delta`}),`, or a `,(0,n.jsx)(r.code,{children:`toolcall_start`}),` / `,(0,n.jsx)(r.code,{children:`toolcall_delta`}),` / `,(0,n.jsx)(r.code,{children:`toolcall_end`}),` step. The full message arrives in `,(0,n.jsx)(r.code,{children:`message_end`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`tool_execution_start`}),`, `,(0,n.jsx)(r.code,{children:`tool_execution_update`}),`, `,(0,n.jsx)(r.code,{children:`tool_execution_end`})]}),(0,n.jsxs)(r.td,{children:[`A tool call started, reported progress, or finished. The end event has the `,(0,n.jsx)(r.code,{children:`result`}),` and `,(0,n.jsx)(r.code,{children:`isError`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`auto_retry_start`}),`, `,(0,n.jsx)(r.code,{children:`auto_retry_end`})]}),(0,n.jsxs)(r.td,{children:[`Continuum is retrying a failed provider request. An assistant `,(0,n.jsx)(r.code,{children:`message_end`}),` with `,(0,n.jsx)(r.code,{children:`stopReason: "error"`}),` and no tool call right before `,(0,n.jsx)(r.code,{children:`auto_retry_start`}),` was discarded: drop the deltas you streamed from it.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`auto_compaction_start`}),`, `,(0,n.jsx)(r.code,{children:`auto_compaction_end`})]}),(0,n.jsx)(r.td,{children:`Continuum is shrinking the context to keep going.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`notice`})}),(0,n.jsxs)(r.td,{children:[`An informational, warning, or error message with `,(0,n.jsx)(r.code,{children:`level`}),` and `,(0,n.jsx)(r.code,{children:`message`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`New event types appear over time. Ignore the ones you do not handle.`}),`
`,(0,n.jsxs)(r.p,{children:[`Two `,(0,n.jsx)(r.code,{children:`jq`}),` recipes cover most scripts:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`# The final answer
jq -rs '[.[] | select(.type == "message_end" and .message.role == "assistant")]
        | last | .message.content[] | select(.type == "text") | .text' run.jsonl

# Every tool call, in order
jq -r 'select(.type == "tool_execution_start") | "\\(.toolName) \\(.args | tojson)"' run.jsonl
`})}),`
`,(0,n.jsx)(r.h2,{id:`check-the-exit-code`,children:`Check the exit code`}),`
`,(0,n.jsx)(r.p,{children:`The exit code is the same in text and JSON mode.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Code`}),(0,n.jsx)(r.th,{children:`Meaning`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`0`})}),(0,n.jsx)(r.td,{children:`The run finished and the answer was printed.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`1`})}),(0,n.jsxs)(r.td,{children:[`The run failed: the model request ended in an error, the run was aborted, `,(0,n.jsx)(r.code,{children:`--max-time`}),` ran out, no model or credential was available, or the session could not be saved.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`2`})}),(0,n.jsx)(r.td,{children:`Usage error: an unknown flag, an invalid flag value, or no prompt and no terminal.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`3`})}),(0,n.jsxs)(r.td,{children:[`The run stopped at the `,(0,n.jsx)(r.code,{children:`--max-cost`}),` limit.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`129`}),`, `,(0,n.jsx)(r.code,{children:`130`}),`, `,(0,n.jsx)(r.code,{children:`143`})]}),(0,n.jsx)(r.td,{children:`The process received SIGHUP, SIGINT, or SIGTERM.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`decide-what-continuum-may-do-unattended`,children:`Decide what Continuum may do unattended`}),`
`,(0,n.jsx)(r.p,{children:`In the terminal UI, Continuum can stop and ask before a tool runs. A headless run has nobody to ask, so a tool call that needs approval is refused. The model sees the refusal and carries on without that tool.`}),`
`,(0,n.jsxs)(r.p,{children:[`The default approval mode is `,(0,n.jsx)(r.code,{children:`yolo`}),`, which approves everything. That means a plain `,(0,n.jsx)(r.code,{children:`continuum -p`}),` can edit files and run shell commands. Narrow it for jobs that should not:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`The job should`}),(0,n.jsx)(r.th,{children:`Run it with`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Only read the repository`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--no-tools --tools read,grep,glob`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Read and edit files, but not run commands`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--approval-mode write`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Do anything, including shell commands`}),(0,n.jsxs)(r.td,{children:[`The default, or `,(0,n.jsx)(r.code,{children:`--auto-approve`}),` to override a stricter setting`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`--no-tools`}),` restricts the run to the built-in tools you name in `,(0,n.jsx)(r.code,{children:`--tools`}),`. It also skips MCP servers, extensions, language servers, and memory, so the job cannot reach anything you did not list.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`--approval-mode`}),` takes `,(0,n.jsx)(r.code,{children:`always-ask`}),`, `,(0,n.jsx)(r.code,{children:`always-ask-cached`}),`, `,(0,n.jsx)(r.code,{children:`write`}),`, or `,(0,n.jsx)(r.code,{children:`yolo`}),`. In a headless run, "ask" means "refuse". For rules about a single tool or a single shell command, put them in a config file and load it with `,(0,n.jsx)(r.code,{children:`--config`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`# ci.yml
tools:
  approvalMode: write
  approval:
    bash: deny
`})}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p --config ci.yml "Update the changelog for the commits since the last tag"
`})}),`
`,(0,n.jsxs)(r.p,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),` for the modes and per-tool policies.`]}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` Approval modes decide which tool calls run. They are not a sandbox. A job that may run shell commands can do whatever the job's user account can do, so run untrusted prompts in a container or a throwaway runner.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`limit-time-and-cost`,children:`Limit time and cost`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Flag`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--max-time <duration>`})}),(0,n.jsxs)(r.td,{children:[`Stops the run after this long, for example `,(0,n.jsx)(r.code,{children:`600`}),`, `,(0,n.jsx)(r.code,{children:`10m`}),`, or `,(0,n.jsx)(r.code,{children:`1h`}),`. The run exits `,(0,n.jsx)(r.code,{children:`1`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--max-cost <usd>`})}),(0,n.jsxs)(r.td,{children:[`Stops sending model requests once the session has spent this many US dollars. The run exits `,(0,n.jsx)(r.code,{children:`3`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--warn-cost <usd>`})}),(0,n.jsx)(r.td,{children:`Prints one warning to stderr when spend reaches this amount.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`If the run starts background jobs or subagents, Continuum waits for them before it exits and gives each result back to the model. Set `,(0,n.jsx)(r.code,{children:`async.printWake`}),` to `,(0,n.jsx)(r.code,{children:`false`}),` to exit after the last prompt instead; `,(0,n.jsx)(r.code,{children:`--wait-async`}),` forces the wait for one run. With `,(0,n.jsx)(r.code,{children:`--max-time`}),`, the wait ends at the deadline and running jobs are cancelled.`]}),`
`,(0,n.jsx)(r.h2,{id:`continue-or-discard-the-session`,children:`Continue or discard the session`}),`
`,(0,n.jsx)(r.p,{children:`A headless run is saved as a normal session. You can pick it up later, in a script or in the terminal UI.`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p "Find the flaky test in tests/api and explain the cause"
continuum -p -c "Now fix it and run that test"
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Flag`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`-c`}),`, `,(0,n.jsx)(r.code,{children:`--continue`})]}),(0,n.jsx)(r.td,{children:`Continue the most recent session for this directory.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--resume <id>`})}),(0,n.jsx)(r.td,{children:`Resume a specific session by ID prefix or file path.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--no-session`})}),(0,n.jsx)(r.td,{children:`Do not save this run.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--session-dir <dir>`})}),(0,n.jsx)(r.td,{children:`Store and look up sessions in this directory instead of the default.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`In CI, use `,(0,n.jsx)(r.code,{children:`--no-session`}),` unless a later step needs the conversation. See `,(0,n.jsx)(r.a,{href:`/docs/sessions`,children:`Sessions`}),` for everything else you can do with a saved session.`]}),`
`,(0,n.jsx)(r.h2,{id:`pin-the-model-and-settings`,children:`Pin the model and settings`}),`
`,(0,n.jsx)(r.p,{children:`A script should not depend on whatever model you last picked in the UI. Name it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum -p --model anthropic/claude-sonnet-4-5 --thinking low "Write a commit message for the staged changes"
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Flag`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--model <name>`})}),(0,n.jsxs)(r.td,{children:[`The model to use. A bare name is matched loosely; `,(0,n.jsx)(r.code,{children:`provider/id`}),` is exact.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--thinking <level>`})}),(0,n.jsx)(r.td,{children:`The thinking level for this run.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--config <file>`})}),(0,n.jsx)(r.td,{children:`Load an extra settings file on top of your normal settings. Repeatable.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--append-system-prompt <text>`})}),(0,n.jsx)(r.td,{children:`Add standing instructions for this run.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--cwd <dir>`})}),(0,n.jsx)(r.td,{children:`Work in this directory instead of the current one.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`--no-context-files`}),`, `,(0,n.jsx)(r.code,{children:`--no-skills`}),`, `,(0,n.jsx)(r.code,{children:`--no-rules`}),`, `,(0,n.jsx)(r.code,{children:`--no-extensions`})]}),(0,n.jsx)(r.td,{children:`Skip that kind of project or user customization.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`The `,(0,n.jsx)(r.a,{href:`/docs/cli`,children:`CLI reference`}),` lists every flag.`]}),`
`,(0,n.jsx)(r.h2,{id:`provide-credentials-in-ci`,children:`Provide credentials in CI`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum never opens a login prompt in a headless run. Without a usable credential it prints `,(0,n.jsx)(r.code,{children:`No models available.`}),` and exits `,(0,n.jsx)(r.code,{children:`1`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`API keys.`}),` Set the provider's environment variable from a secret: `,(0,n.jsx)(r.code,{children:`ANTHROPIC_API_KEY`}),`, `,(0,n.jsx)(r.code,{children:`OPENAI_API_KEY`}),`, `,(0,n.jsx)(r.code,{children:`GEMINI_API_KEY`}),`, and so on. `,(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),` lists the variable for each provider. Set it on the step that runs Continuum, not on the whole job, so other steps cannot read it.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Subscription sign-ins.`}),` A sign-in you made with `,(0,n.jsx)(r.code,{children:`/login`}),` lives in Continuum's credential store on your machine. To use it on a runner, export it once and import it in the job:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`# On your machine. The output contains live credentials.
continuum auth export > credentials.json

# In the job, with the file's contents stored as a secret
printf '%s' "$CONTINUUM_CREDENTIALS" | continuum auth import -
`})}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` The export contains every credential Continuum has stored. Keep it in your secret manager, never in the repository, and give the job only the provider it needs when you can use an API key instead.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`See `,(0,n.jsx)(r.a,{href:`/docs/secrets`,children:`Credentials & secrets`}),` for how Continuum stores and resolves credentials.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`MCP servers.`}),` If a configured MCP server is not ready when the first prompt runs, Continuum prints a warning and continues without its tools. Set `,(0,n.jsx)(r.code,{children:`CONTINUUM_MCP_REQUIRE_READY=1`}),` to fail the run with exit code `,(0,n.jsx)(r.code,{children:`1`}),` instead.`]}),`
`,(0,n.jsx)(r.h2,{id:`example-review-pull-requests-in-github-actions`,children:`Example: review pull requests in GitHub Actions`}),`
`,(0,n.jsx)(r.p,{children:`This workflow reviews each pull request and posts the result as a comment. The Continuum step can only read the repository, has a time and cost limit, and is the only step that sees the API key.`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`name: continuum review

on:
  pull_request:
    types: [opened, synchronize]

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    runs-on: ubuntu-latest
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: oven-sh/setup-bun@v2

      - name: Install Continuum
        run: |
          git clone --depth 1 https://github.com/swcstudiospace/continuum "$RUNNER_TEMP/continuum"
          cd "$RUNNER_TEMP/continuum"
          bun setup
          bun pm -g bin >> "$GITHUB_PATH"

      - name: Review the diff
        env:
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
          BASE_REF: \${{ github.base_ref }}
        run: |
          git diff "origin/$BASE_REF...HEAD" | continuum -p \\
            --model anthropic/claude-sonnet-4-5 \\
            --no-tools --tools read,grep,glob \\
            --no-session \\
            --max-time 10m \\
            --max-cost 2 \\
            "Review this pull request diff. Read surrounding code when you need context. Report only real bugs and risky changes, each with file and line. If you find none, say so in one line." \\
            > review.md

      - name: Post the review
        env:
          GH_TOKEN: \${{ github.token }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
        run: gh pr comment "$PR_NUMBER" --body-file review.md
`})}),`
`,(0,n.jsx)(r.p,{children:`A few choices in this workflow are worth copying:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`The diff is piped in as data. Pull request content is untrusted, and piped text is never run as a Continuum command.`}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`--no-tools --tools read,grep,glob`}),` means a prompt injected through the diff cannot make Continuum edit files or run commands.`]}),`
`,(0,n.jsx)(r.li,{children:`The step fails when Continuum exits non-zero, so a provider outage or the cost limit shows up as a failed check instead of an empty comment.`}),`
`,(0,n.jsxs)(r.li,{children:[`Workflows triggered by `,(0,n.jsx)(r.code,{children:`pull_request`}),` from a fork do not receive secrets. Run reviews for forks only after a maintainer approves them.`]}),`
`,(0,n.jsxs)(r.li,{children:[`The review step runs the `,(0,n.jsx)(r.code,{children:`continuum`}),` launcher that `,(0,n.jsx)(r.code,{children:`bun setup`}),` installs, which ignores a `,(0,n.jsx)(r.code,{children:`bunfig.toml`}),` in the checked-out repository.`]}),`
`,(0,n.jsxs)(r.li,{children:[`For repeatable runs, pin the Continuum version: clone without `,(0,n.jsx)(r.code,{children:`--depth 1`}),` and run `,(0,n.jsx)(r.code,{children:`git checkout <commit>`}),` before `,(0,n.jsx)(r.code,{children:`bun setup`}),`.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`To let Continuum change code in CI, drop `,(0,n.jsx)(r.code,{children:`--no-tools --tools ...`}),`, give the job `,(0,n.jsx)(r.code,{children:`contents: write`}),`, and commit in a later step that you control. See `,(0,n.jsx)(r.a,{href:`/docs/github`,children:`GitHub & GitLab`}),` for working with pull requests from inside a session.`]}),`
`,(0,n.jsx)(r.h2,{id:`what-headless-runs-do-not-do`,children:`What headless runs do not do`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`They do not ask questions. Tool approvals, plan reviews, and login prompts have nowhere to appear.`}),`
`,(0,n.jsxs)(r.li,{children:[`They do not start in plan mode. `,(0,n.jsx)(r.code,{children:`plan.defaultOnStartup`}),` is ignored; use `,(0,n.jsx)(r.code,{children:`--plan-yolo`}),` to plan first and then implement in one run. See `,(0,n.jsx)(r.a,{href:`/docs/plan`,children:`Plan mode`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`They do not run goals. `,(0,n.jsx)(r.code,{children:`--goal`}),` needs the terminal UI.`]}),`
`,(0,n.jsxs)(r.li,{children:[`They do not take new input after the run starts. To steer or cancel a run from your program, use `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`Error: interactive mode requires a terminal, but stdin is not a TTY.`})}),(0,n.jsxs)(r.td,{children:[`Continuum was started without a terminal and without a prompt. Pass the prompt with `,(0,n.jsx)(r.code,{children:`-p "..."`}),` or pipe it on stdin.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The run prints nothing and never starts`}),(0,n.jsxs)(r.td,{children:[`Continuum is still reading stdin. Make sure the command feeding the pipe exits, or redirect stdin from `,(0,n.jsx)(r.code,{children:`/dev/null`}),` when you pass the prompt as an argument.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`No models available.`})}),(0,n.jsx)(r.td,{children:`No credential reached the process. Set the provider's API key variable on the step that runs Continuum, or import a credential export.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`Tool "bash" requires approval but no interactive UI available.`})}),(0,n.jsxs)(r.td,{children:[`The approval mode or a per-tool policy asked for confirmation. Allow the tool for this job with `,(0,n.jsx)(r.code,{children:`--approval-mode`}),`, a `,(0,n.jsx)(r.code,{children:`tools.approval.<tool>: allow`}),` entry, or `,(0,n.jsx)(r.code,{children:`--auto-approve`}),`, or leave it refused.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`Could not restore model <provider/id>`}),` with `,(0,n.jsx)(r.code,{children:`-c`}),` or `,(0,n.jsx)(r.code,{children:`--resume`})]}),(0,n.jsxs)(r.td,{children:[`The saved session's model is not available on this machine. Pass `,(0,n.jsx)(r.code,{children:`--model`}),` to choose one.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`Error: --max-time reached before the run ended; any running jobs were cancelled.`})}),(0,n.jsxs)(r.td,{children:[`The deadline passed while background jobs were still running. Raise `,(0,n.jsx)(r.code,{children:`--max-time`}),` or give the job less to do.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`Note: plan.defaultOnStartup is ignored in print mode ...`})}),(0,n.jsxs)(r.td,{children:[`Informational. Use `,(0,n.jsx)(r.code,{children:`--plan-yolo`}),` if you want a planning step.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`--goal requires an interactive terminal (not --print or --mode).`})}),(0,n.jsx)(r.td,{children:`Goals need the terminal UI. Put the objective in the prompt instead.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`stdout is empty and the exit code is `,(0,n.jsx)(r.code,{children:`1`})]}),(0,n.jsxs)(r.td,{children:[`The run failed. The reason is on stderr; capture it with `,(0,n.jsx)(r.code,{children:`2> continuum.log`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/cli`,children:`CLI reference`}),`: every launch flag and subcommand`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`: approval modes and per-tool policies`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`: a long-lived session you drive with JSON lines`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/session-format`,children:`Session format`}),`: the fields in the session header and saved messages`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};