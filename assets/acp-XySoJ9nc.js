import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`acp`,title:`Editors (ACP)`,lede:`Add Continuum to Zed, JetBrains IDEs, or any other ACP editor and work with it in the editor's agent panel.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsxs)(r.p,{children:[`The `,(0,n.jsx)(r.a,{href:`https://agentclientprotocol.com`,children:`Agent Client Protocol (ACP)`}),` lets an editor host a coding agent in its own panel. The editor shows the conversation, the diffs, and the permission prompts. Continuum does the work, with the models, credentials, settings, and skills you already use in the terminal.`]}),`
`,(0,n.jsx)(r.p,{children:`There is nothing to install besides Continuum. The editor starts Continuum for you as a background process each time you open a thread. You do not run a server or open a port.`}),`
`,(0,n.jsxs)(r.p,{children:[`Use this when you want Continuum next to your code in an editor. For Continuum's own interface, run `,(0,n.jsx)(r.code,{children:`continuum`}),` in a terminal. To drive Continuum from your own program, see `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`before-you-start`,children:`Before you start`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/install`,children:`Install Continuum`}),` on the machine where the editor runs your project.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Sign in to a model provider. Run `,(0,n.jsx)(r.code,{children:`continuum`}),` in a terminal, type `,(0,n.jsx)(r.code,{children:`/login`}),`, and finish the sign-in. See `,(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Find the full path to Continuum. Editors launched from the dock or start menu often do not see your shell's `,(0,n.jsx)(r.code,{children:`PATH`}),`.`]}),`
`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`command -v continuum
`})}),`
`,(0,n.jsx)(r.p,{children:`Every editor needs the same two values:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Field`}),(0,n.jsx)(r.th,{children:`Value`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Command`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum`}),`, or the full path from `,(0,n.jsx)(r.code,{children:`command -v continuum`})]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Arguments`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`acp`})})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`add-continuum-to-zed`,children:`Add Continuum to Zed`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Open the command palette and run `,(0,n.jsx)(r.strong,{children:`agent: open settings`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Go to `,(0,n.jsx)(r.strong,{children:`External Agents`}),`, click `,(0,n.jsx)(r.strong,{children:`Add Agent`}),`, and choose `,(0,n.jsx)(r.strong,{children:`Add Custom Agent`}),`. Zed opens your settings file.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Add a `,(0,n.jsx)(r.code,{children:`Continuum`}),` entry under `,(0,n.jsx)(r.code,{children:`agent_servers`}),`:`]}),`
`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "agent_servers": {
    "Continuum": {
      "type": "custom",
      "command": "continuum",
      "args": ["acp"],
      "env": {}
    }
  }
}
`})}),`
`,(0,n.jsxs)(r.ol,{start:`4`,children:[`
`,(0,n.jsxs)(r.li,{children:[`Open the Agent Panel, start a new thread, and choose `,(0,n.jsx)(r.strong,{children:`Continuum`}),`.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`If Zed reports that the command was not found, replace `,(0,n.jsx)(r.code,{children:`"continuum"`}),` with the full path. To pass a provider API key only to Continuum, put it in `,(0,n.jsx)(r.code,{children:`env`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`add-continuum-to-a-jetbrains-ide`,children:`Add Continuum to a JetBrains IDE`}),`
`,(0,n.jsxs)(r.p,{children:[`JetBrains IDEs with AI Assistant read custom agents from `,(0,n.jsx)(r.code,{children:`~/.jetbrains/acp.json`}),`.`]}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Open the `,(0,n.jsx)(r.strong,{children:`AI Chat`}),` tool window.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Click the menu button in its upper-right corner and choose `,(0,n.jsx)(r.strong,{children:`Add Custom Agent`}),`. The IDE creates `,(0,n.jsx)(r.code,{children:`acp.json`}),` and opens it.`]}),`
`,(0,n.jsx)(r.li,{children:`Add Continuum, using the full path to the executable:`}),`
`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "agent_servers": {
    "Continuum": {
      "command": "/full/path/to/continuum",
      "args": ["acp"],
      "env": {}
    }
  }
}
`})}),`
`,(0,n.jsxs)(r.ol,{start:`4`,children:[`
`,(0,n.jsxs)(r.li,{children:[`Pick `,(0,n.jsx)(r.strong,{children:`Continuum`}),` from the agent list in AI Chat.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`JetBrains documents the file's other options in `,(0,n.jsx)(r.a,{href:`https://www.jetbrains.com/help/ai-assistant/acp.html`,children:`Agent Client Protocol (ACP)`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`add-continuum-to-another-editor`,children:`Add Continuum to another editor`}),`
`,(0,n.jsxs)(r.p,{children:[`Any ACP client works the same way: add a custom agent whose command is `,(0,n.jsx)(r.code,{children:`continuum`}),` and whose only argument is `,(0,n.jsx)(r.code,{children:`acp`}),`. The protocol site keeps a `,(0,n.jsx)(r.a,{href:`https://agentclientprotocol.com/get-started/clients`,children:`list of clients`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`When the editor asks how to sign in, Continuum offers two choices:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Use existing local credentials`}),`: use the sign-ins and API keys Continuum already has. Choose this if you followed the steps above.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Set up Continuum in terminal`}),`: open Continuum's own sign-in flow in a terminal. Offered only by editors that can launch one.`]}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`The model keys you configured for the editor's built-in assistant are not shared with Continuum. Continuum uses its own.`}),`
`,(0,n.jsx)(r.h2,{id:`work-in-a-thread`,children:`Work in a thread`}),`
`,(0,n.jsx)(r.p,{children:`Type a request the way you would in the terminal:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`Rename issueToken to mintToken across this project, update every caller, and run the tests for the auth package.
`})}),`
`,(0,n.jsx)(r.p,{children:`Continuum streams its answer into the panel. What happens around it depends on what the editor supports:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`If the editor supports`}),(0,n.jsx)(r.th,{children:`Continuum does this`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`File access`}),(0,n.jsx)(r.td,{children:`Reads files through the editor, so it sees unsaved changes, and writes through the editor, so you see the edits in open buffers.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Terminals`}),(0,n.jsx)(r.td,{children:`Runs shell commands in the editor's terminal.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Images and attached context`}),(0,n.jsx)(r.td,{children:`Accepts images and files you attach to a message.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Session history`}),(0,n.jsx)(r.td,{children:`Lists your earlier threads, and lets you reopen, fork, or close them.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`Without file access, Continuum reads and writes the files on disk, so save your buffers first. Without terminals, Continuum runs commands itself and reports the output.`}),`
`,(0,n.jsxs)(r.p,{children:[`A thread is a normal Continuum session. You can pick it up later in the terminal with `,(0,n.jsx)(r.code,{children:`continuum --resume`}),`. See `,(0,n.jsx)(r.a,{href:`/docs/sessions`,children:`Sessions`}),`.`]}),`
`,(0,n.jsx)(r.h3,{id:`switch-mode-model-and-thinking-level`,children:`Switch mode, model, and thinking level`}),`
`,(0,n.jsx)(r.p,{children:`Continuum gives the editor three controls. Where they appear depends on the editor.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Control`}),(0,n.jsx)(r.th,{children:`Choices`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`Mode`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.strong,{children:`Default`}),`, or `,(0,n.jsx)(r.strong,{children:`Plan`}),` to investigate and write a plan before any file changes.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`Model`})}),(0,n.jsx)(r.td,{children:`Every model Continuum can use with your current sign-ins.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`Thinking`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.strong,{children:`Off`}),`, `,(0,n.jsx)(r.strong,{children:`Auto`}),`, or a level the selected model supports.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Choose `,(0,n.jsx)(r.strong,{children:`Plan`}),` from the mode control to start in plan mode. Continuum shows you the finished plan and waits for your approval before it edits anything. See `,(0,n.jsx)(r.a,{href:`/docs/plan`,children:`Plan mode`}),`.`]}),`
`,(0,n.jsx)(r.h3,{id:`use-slash-commands`,children:`Use slash commands`}),`
`,(0,n.jsxs)(r.p,{children:[`The editor's command menu lists the Continuum slash commands that work without the terminal UI, such as `,(0,n.jsx)(r.code,{children:`/compact`}),` and `,(0,n.jsx)(r.code,{children:`/mcp`}),`, along with your skills and custom commands. Commands that open a terminal screen, such as `,(0,n.jsx)(r.code,{children:`/login`}),` and `,(0,n.jsx)(r.code,{children:`/quit`}),`, are not listed. Sign in from a terminal instead.`]}),`
`,(0,n.jsx)(r.h2,{id:`approve-what-continuum-does`,children:`Approve what Continuum does`}),`
`,(0,n.jsx)(r.p,{children:`In an editor, Continuum asks before it does the things that are hardest to undo:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`running a shell command;`}),`
`,(0,n.jsx)(r.li,{children:`deleting a file;`}),`
`,(0,n.jsx)(r.li,{children:`moving or renaming a file, including inside a larger edit.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`The editor shows the request with four answers: `,(0,n.jsx)(r.strong,{children:`Allow once`}),`, `,(0,n.jsx)(r.strong,{children:`Always allow`}),`, `,(0,n.jsx)(r.strong,{children:`Reject`}),`, and `,(0,n.jsx)(r.strong,{children:`Always reject`}),`. An "always" answer lasts for the current thread only. Ordinary edits to file contents do not ask.`]}),`
`,(0,n.jsx)(r.p,{children:`If you reject a request, close the prompt, or the editor cannot show it, the action does not run.`}),`
`,(0,n.jsxs)(r.p,{children:[`To stop the prompts for a project you trust, opt in explicitly. Either set the approval mode in your `,(0,n.jsx)(r.a,{href:`/docs/settings`,children:`settings`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`tools:
  approvalMode: yolo
`})}),`
`,(0,n.jsx)(r.p,{children:`or add a flag to the editor's launch arguments:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "command": "continuum",
  "args": ["acp", "--approval-mode", "yolo"]
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`A tool you have set to `,(0,n.jsx)(r.code,{children:`prompt`}),` or `,(0,n.jsx)(r.code,{children:`deny`}),` in `,(0,n.jsx)(r.code,{children:`tools.approval`}),` still prompts or is blocked.`]}),`
`,(0,n.jsxs)(r.p,{children:[`To be asked about more than the list above, choose a stricter mode such as `,(0,n.jsx)(r.code,{children:`always-ask`}),`. Those extra questions need an editor that can show Continuum's approval form; in an editor that cannot, the tool call is refused. See `,(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`settings-and-mcp-servers`,children:`Settings and MCP servers`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum reads the same settings in an editor as in the terminal: your global settings, plus the project settings of the folder the thread works in. Any launch flag you add after `,(0,n.jsx)(r.code,{children:`acp`}),` applies to every thread from that editor, for example `,(0,n.jsx)(r.code,{children:`--model`}),` or `,(0,n.jsx)(r.code,{children:`--config extra.yml`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`MCP servers are the exception. In an ACP thread the editor decides which MCP servers Continuum gets, and Continuum does not load the servers from its own MCP configuration. Add the server in the editor's settings and start a new thread. See `,(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP servers`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The editor says the command was not found`}),(0,n.jsxs)(r.td,{children:[`Use the full path printed by `,(0,n.jsx)(r.code,{children:`command -v continuum`}),` as the command. For a remote project, install and sign in to Continuum on the remote machine.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The thread opens but no model answers`}),(0,n.jsxs)(r.td,{children:[`Continuum has no usable sign-in. Run `,(0,n.jsx)(r.code,{children:`continuum`}),` in a terminal, type `,(0,n.jsx)(r.code,{children:`/login`}),`, then start a new thread. API keys set only in your shell profile may not reach an editor started from the dock; put them in the agent's `,(0,n.jsx)(r.code,{children:`env`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`The model you want is missing from `,(0,n.jsx)(r.strong,{children:`Model`})]}),(0,n.jsx)(r.td,{children:`The list contains only models your sign-ins unlock. Sign in to that provider, then start a new thread.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Continuum does not see unsaved changes`}),(0,n.jsx)(r.td,{children:`The editor does not give agents file access. Save the file first.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A permission prompt never appears and the action fails`}),(0,n.jsx)(r.td,{children:`The editor did not answer the request. Update the editor, or set an approval mode as shown above.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`MCP tools are missing`}),(0,n.jsx)(r.td,{children:`Configure the server in the editor, not only in Continuum, then start a new thread.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Running `,(0,n.jsx)(r.code,{children:`continuum acp`}),` in a terminal prints `,(0,n.jsx)(r.code,{children:`continuum acp: ACP server speaking JSON-RPC over stdio.`}),` and waits`]}),(0,n.jsxs)(r.td,{children:[`That is expected. The command is meant to be started by an editor, not by hand. Press `,(0,n.jsx)(r.code,{children:`Ctrl+C`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`You need to see what the editor and Continuum said to each other`}),(0,n.jsxs)(r.td,{children:[`In Zed, run `,(0,n.jsx)(r.strong,{children:`dev: open acp logs`}),`. Continuum writes its own logs under `,(0,n.jsx)(r.code,{children:`~/.continuum/logs/`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`for-people-building-an-acp-client`,children:`For people building an ACP client`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`continuum acp`}),` speaks ACP over stdio: JSON-RPC, one message per line. Keep stdout for the protocol and read diagnostics from stderr. `,(0,n.jsx)(r.code,{children:`continuum --mode acp`}),` is the same thing.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum supports creating, listing, loading, resuming, forking, and closing sessions. It accepts images and embedded context in prompts, and MCP servers over stdio, HTTP, and SSE. It uses the client's file system and terminal capabilities when the client advertises them, and it requests permission through the standard permission request. Message schemas are in the `,(0,n.jsx)(r.a,{href:`https://agentclientprotocol.com`,children:`ACP specification`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`: approval modes and per-tool policies`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/plan`,children:`Plan mode`}),`: what the `,(0,n.jsx)(r.strong,{children:`Plan`}),` mode does`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`: sign in before your first thread`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`: Continuum's own protocol, for hosts that are not editors`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};