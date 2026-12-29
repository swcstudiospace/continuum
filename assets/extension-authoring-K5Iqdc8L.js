import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`extension-authoring`,title:`Authoring extensions`,lede:`Write a TypeScript extension that hooks into the session, adds tools and commands, draws its own UI, and ships as a plugin.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,h3:`h3`,li:`li`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`An extension is a TypeScript or JavaScript module that runs inside Continuum. One module can react to session events (hooks), add tools the model can call, add slash commands, and draw custom UI.`}),`
`,(0,n.jsxs)(r.p,{children:[`Write an extension when configuration is not enough. For reusable instructions, write a `,(0,n.jsx)(r.a,{href:`/docs/skills`,children:`skill`}),`. To expose an existing service, connect an `,(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP server`}),`. An extension is for behavior: blocking a command, adding a tool that needs your code, or changing what the session does at a given moment.`]}),`
`,(0,n.jsx)(r.h2,{id:`write-your-first-extension`,children:`Write your first extension`}),`
`,(0,n.jsxs)(r.p,{children:[`Save this as `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/extensions/hello.ts`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import type { ExtensionAPI } from "@swcstudio/continuum-coding-agent";

export default function (pi: ExtensionAPI) {
	const z = pi.zod;

	// Hook: block a dangerous shell command before it runs.
	pi.on("tool_call", async event => {
		const command = event.input.command;
		if (event.toolName === "bash" && typeof command === "string" && command.includes("rm -rf")) {
			return { block: true, reason: "Blocked by extension policy" };
		}
	});

	// Tool: the model can call this.
	pi.registerTool({
		name: "word_count",
		label: "Word Count",
		description: "Count the words in a string",
		parameters: z.object({ text: z.string().describe("Text to count") }),
		async execute(_toolCallId, params) {
			const count = params.text.split(/\\s+/).filter(Boolean).length;
			return { content: [{ type: "text", text: String(count) }], details: { count } };
		},
	});

	// Command: you can type /hello.
	pi.registerCommand("hello", {
		description: "Show a greeting",
		handler: async (args, ctx) => {
			ctx.ui.notify(\`Hello, \${args.trim() || "world"}!\`, "info");
		},
	});
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Restart Continuum. Type `,(0,n.jsx)(r.code,{children:`/hello`}),`, then ask Continuum to count the words in a sentence.`]}),`
`,(0,n.jsxs)(r.p,{children:[`The module's default export is a factory. Continuum calls it once with the extension API, here named `,(0,n.jsx)(r.code,{children:`pi`}),`. The factory can be `,(0,n.jsx)(r.code,{children:`async`}),`. Register everything in the factory, and do the work later, inside handlers.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`@swcstudio/continuum-coding-agent`}),` resolves to the copy of Continuum that is running. You do not install it.`]}),`
`,(0,n.jsx)(r.h2,{id:`where-continuum-loads-extensions-from`,children:`Where Continuum loads extensions from`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Source`}),(0,n.jsx)(r.th,{children:`Location`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Your user folder`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`~/.continuum/agent/extensions/`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The project`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`.continuum/extensions/`}),` in the directory you start Continuum from`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A setting`}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.code,{children:`extensions`}),` list in `,(0,n.jsx)(r.code,{children:`config.yml`}),`: files or package folders`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The command line`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`continuum --extension ./my-ext.ts`}),` or `,(0,n.jsx)(r.code,{children:`-e ./my-ext.ts`}),`, repeatable`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Installed plugins`}),(0,n.jsxs)(r.td,{children:[`The entries a plugin declares in its `,(0,n.jsx)(r.code,{children:`package.json`})]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`In an extensions folder, Continuum loads each `,(0,n.jsx)(r.code,{children:`.ts`}),` or `,(0,n.jsx)(r.code,{children:`.js`}),` file and each subfolder with an `,(0,n.jsx)(r.code,{children:`index.ts`}),`, an `,(0,n.jsx)(r.code,{children:`index.js`}),`, or a `,(0,n.jsx)(r.code,{children:`package.json`}),` manifest.`]}),`
`,(0,n.jsx)(r.p,{children:`While you develop, load one file and nothing else:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum --no-extensions -e ./my-ext.ts
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`--no-extensions`}),` skips every discovered extension but still loads the paths you pass. To turn one extension off without deleting it, add it to `,(0,n.jsx)(r.code,{children:`disabledExtensions`}),` or switch it off in `,(0,n.jsx)(r.code,{children:`/extensions`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-yaml`,children:`disabledExtensions:
  - extension-module:hello
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The name after the colon is the file name without its extension, or the folder name for an `,(0,n.jsx)(r.code,{children:`index.ts`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`Restart Continuum to pick up changes to extension code.`}),`
`,(0,n.jsx)(r.h2,{id:`react-to-events`,children:`React to events`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`pi.on(event, handler)`}),` registers a hook. The handler receives the event and a context object, `,(0,n.jsx)(r.code,{children:`ctx`}),`. Some events let the handler change what happens by returning a value.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Event`}),(0,n.jsx)(r.th,{children:`When it runs`}),(0,n.jsx)(r.th,{children:`A handler can return`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session_start`})}),(0,n.jsx)(r.td,{children:`A session opens.`}),(0,n.jsx)(r.td,{children:`Nothing.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`input`})}),(0,n.jsx)(r.td,{children:`You submit a prompt, before commands and templates expand.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ text }`}),` or `,(0,n.jsx)(r.code,{children:`{ images }`}),` to rewrite it, `,(0,n.jsx)(r.code,{children:`{ handled: true }`}),` to consume it.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`before_agent_start`})}),(0,n.jsx)(r.td,{children:`Before the model sees a prompt.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ systemPrompt }`}),` to replace the system prompt, `,(0,n.jsx)(r.code,{children:`{ message }`}),` to add a message.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`context`})}),(0,n.jsx)(r.td,{children:`Before each request.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ messages }`}),` to change what the model sees. Saved history is untouched.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool_call`})}),(0,n.jsx)(r.td,{children:`Before a tool runs.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ block: true, reason }`}),`, a revised `,(0,n.jsx)(r.code,{children:`{ input }`}),`, or `,(0,n.jsx)(r.code,{children:`{ additionalContext }`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tool_result`})}),(0,n.jsx)(r.td,{children:`After a tool runs.`}),(0,n.jsxs)(r.td,{children:[`Replacement `,(0,n.jsx)(r.code,{children:`content`}),`, `,(0,n.jsx)(r.code,{children:`details`}),`, or `,(0,n.jsx)(r.code,{children:`isError`}),`, or `,(0,n.jsx)(r.code,{children:`{ additionalContext }`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`assistant_message`})}),(0,n.jsx)(r.td,{children:`An assistant message is final.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ content }`}),` with edited text blocks.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`turn_start`}),`, `,(0,n.jsx)(r.code,{children:`turn_end`})]}),(0,n.jsx)(r.td,{children:`Around each model turn.`}),(0,n.jsx)(r.td,{children:`Nothing.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`agent_start`}),`, `,(0,n.jsx)(r.code,{children:`agent_end`})]}),(0,n.jsx)(r.td,{children:`Around a whole run.`}),(0,n.jsx)(r.td,{children:`Nothing.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session_stop`})}),(0,n.jsx)(r.td,{children:`The main session is about to finish its run.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ continue: true, additionalContext }`}),` or `,(0,n.jsx)(r.code,{children:`{ decision: "block", reason }`}),` to keep it working.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session_before_compact`})}),(0,n.jsx)(r.td,{children:`Before compaction.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ cancel: true }`}),` or your own `,(0,n.jsx)(r.code,{children:`compaction`}),` result.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`session_before_switch`}),`, `,(0,n.jsx)(r.code,{children:`session_before_branch`}),`, `,(0,n.jsx)(r.code,{children:`session_before_tree`})]}),(0,n.jsx)(r.td,{children:`Before a session change.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ cancel: true }`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session_before_shutdown`})}),(0,n.jsx)(r.td,{children:`You try to quit.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ cancel: true }`}),` to stay open.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`before_subagent_spawn`})}),(0,n.jsx)(r.td,{children:`Before a subagent starts.`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ model }`}),` to reroute it, `,(0,n.jsx)(r.code,{children:`{ block: true, reason }`}),` to refuse.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session_shutdown`})}),(0,n.jsx)(r.td,{children:`The session closes.`}),(0,n.jsx)(r.td,{children:`Nothing. Clean up here.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`There are more events for retries, compaction, plan review, mode changes, MCP notifications, and user `,(0,n.jsx)(r.code,{children:`!`}),` commands. The `,(0,n.jsx)(r.code,{children:`ExtensionEvent`}),` type lists them all.`]}),`
`,(0,n.jsx)(r.h3,{id:`rewrite-a-tool-result`,children:`Rewrite a tool result`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`tool_result`}),` handlers run in load order, and each sees the changes made by the one before it:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.on("tool_result", async event => {
	if (event.toolName !== "bash" || event.isError) return;
	const content = event.content.map(part =>
		part.type === "text" ? { ...part, text: part.text.replaceAll(process.env.HOME ?? "", "~") } : part,
	);
	return { content };
});
`})}),`
`,(0,n.jsx)(r.h3,{id:`add-standing-instructions`,children:`Add standing instructions`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.on("before_agent_start", async event => {
	if (event.reason !== "prompt") return;
	return { systemPrompt: [...event.systemPrompt, "Always run the linter before you finish."] };
});
`})}),`
`,(0,n.jsx)(r.h3,{id:`rules-for-handlers`,children:`Rules for handlers`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`A `,(0,n.jsx)(r.code,{children:`tool_call`}),` handler that throws or times out blocks the tool. The limit is `,(0,n.jsx)(r.code,{children:`extensionHandlers.toolCallTimeoutMs`}),`, 30 seconds by default.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Other handlers get 30 seconds. `,(0,n.jsx)(r.code,{children:`session_shutdown`}),` handlers get 2 seconds.`]}),`
`,(0,n.jsx)(r.li,{children:`Time the user spends in a dialog you opened does not count.`}),`
`,(0,n.jsx)(r.li,{children:`A handler can run more than once for the same prompt. Do not assume side effects happen exactly once.`}),`
`,(0,n.jsxs)(r.li,{children:[`Extensions also load inside subagents. Check `,(0,n.jsx)(r.code,{children:`ctx.agent.kind === "sub"`}),` to act only in subagents, or `,(0,n.jsx)(r.code,{children:`"main"`}),` to skip them.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`add-a-tool`,children:`Add a tool`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`pi.registerTool`}),` adds a tool the model can call.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.registerTool({
	name: "repo_stats",
	label: "Repo Stats",
	description: "Count tracked files that match a glob",
	approval: "read",
	parameters: pi.zod.object({
		glob: pi.zod.string().optional().describe("Glob, default **/*.ts"),
	}),
	async execute(_toolCallId, params, signal, onUpdate, ctx) {
		onUpdate?.({ content: [{ type: "text", text: "Scanning..." }], details: { count: 0 } });
		const result = await pi.exec("git", ["ls-files", params.glob ?? "**/*.ts"], { signal, cwd: ctx.cwd });
		if (result.code !== 0) throw new Error(result.stderr || "git ls-files failed");
		const count = result.stdout.split("\\n").filter(Boolean).length;
		return { content: [{ type: "text", text: \`Found \${count} files\` }], details: { count } };
	},
});
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Field`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`name`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsxs)(r.td,{children:[`The name the model calls. Use `,(0,n.jsx)(r.code,{children:`snake_case`}),`. It must be unique.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`label`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsx)(r.td,{children:`The name shown in the UI.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`description`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsx)(r.td,{children:`Tells the model when to use the tool.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`parameters`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsxs)(r.td,{children:[`The input schema. Build it with `,(0,n.jsx)(r.code,{children:`pi.zod`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`execute`})}),(0,n.jsx)(r.td,{children:`required`}),(0,n.jsxs)(r.td,{children:[`Runs the tool. Arguments: `,(0,n.jsx)(r.code,{children:`toolCallId`}),`, `,(0,n.jsx)(r.code,{children:`params`}),`, `,(0,n.jsx)(r.code,{children:`signal`}),`, `,(0,n.jsx)(r.code,{children:`onUpdate`}),`, `,(0,n.jsx)(r.code,{children:`ctx`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`approval`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`exec`})}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`approval`}),` tier: `,(0,n.jsx)(r.code,{children:`read`}),`, `,(0,n.jsx)(r.code,{children:`write`}),`, or `,(0,n.jsx)(r.code,{children:`exec`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`loadMode`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`discoverable`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`essential`}),` keeps the tool in the model's top-level tool list.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`hidden`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Leave the tool out unless it is named in `,(0,n.jsx)(r.code,{children:`--tools`}),` or a subagent's `,(0,n.jsx)(r.code,{children:`tools`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`defaultInactive`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Register the tool but leave it off until you call `,(0,n.jsx)(r.code,{children:`pi.setActiveTools()`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`renderCall`}),`, `,(0,n.jsx)(r.code,{children:`renderResult`})]}),(0,n.jsx)(r.td,{children:`none`}),(0,n.jsxs)(r.td,{children:[`Draw the call and the result. See `,(0,n.jsx)(r.a,{href:`#draw-custom-ui`,children:`Draw custom UI`}),`.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Rules for `,(0,n.jsx)(r.code,{children:`execute`}),`:`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Return `,(0,n.jsx)(r.code,{children:`{ content, details }`}),`. `,(0,n.jsx)(r.code,{children:`content`}),` goes to the model. `,(0,n.jsx)(r.code,{children:`details`}),` is structured data for your renderer and for rebuilding state.`]}),`
`,(0,n.jsx)(r.li,{children:`Throw to report failure. Continuum turns the error into a failed tool result.`}),`
`,(0,n.jsxs)(r.li,{children:[`Call `,(0,n.jsx)(r.code,{children:`onUpdate`}),` to stream partial results.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Pass `,(0,n.jsx)(r.code,{children:`signal`}),` to anything long-running so `,(0,n.jsx)(r.code,{children:`Esc`}),` cancels it.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Call `,(0,n.jsx)(r.code,{children:`ctx.addAdditionalContext?.("...")`}),` to give the model an instruction alongside the result.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`To wrap a built-in tool, register a tool with the same name and call the original through `,(0,n.jsx)(r.code,{children:`ctx.invokeTool`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`add-a-command`,children:`Add a command`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.registerCommand("checkpoint", {
	description: "Start a fresh session after the current run",
	handler: async (args, ctx) => {
		await ctx.waitForIdle();
		if (await ctx.ui.confirm("New session?", "The current one stays in history.")) {
			await ctx.newSession();
		}
	},
});
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`args`}),` is everything typed after the command name. Command handlers get extra session controls on `,(0,n.jsx)(r.code,{children:`ctx`}),`: `,(0,n.jsx)(r.code,{children:`waitForIdle()`}),`, `,(0,n.jsx)(r.code,{children:`newSession()`}),`, `,(0,n.jsx)(r.code,{children:`switchSession()`}),`, `,(0,n.jsx)(r.code,{children:`branch()`}),`, `,(0,n.jsx)(r.code,{children:`navigateTree()`}),`, and `,(0,n.jsx)(r.code,{children:`reload()`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`A command whose name matches a built-in command is skipped.`}),`
`,(0,n.jsx)(r.p,{children:`You can also register a keyboard shortcut and a command-line flag:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.registerShortcut("ctrl+alt+h", {
	description: "Say hello",
	handler: ctx => ctx.ui.notify("Hello", "info"),
});

pi.registerFlag("strict", { description: "Enable strict policy", type: "boolean", default: false });
// later, in a handler: pi.getFlag("strict")
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum keeps some chords for itself, such as `,(0,n.jsx)(r.code,{children:`ctrl+c`}),`, `,(0,n.jsx)(r.code,{children:`escape`}),`, and `,(0,n.jsx)(r.code,{children:`enter`}),`. A shortcut on a reserved chord is never bound. Call `,(0,n.jsx)(r.code,{children:`pi.getShortcutConflict(chord)`}),` from a handler to check.`]}),`
`,(0,n.jsx)(r.h2,{id:`talk-to-the-user`,children:`Talk to the user`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`ctx.ui`}),` works in every handler:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Method`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`notify(message, type)`})}),(0,n.jsxs)(r.td,{children:[`Show a notice. `,(0,n.jsx)(r.code,{children:`type`}),` is `,(0,n.jsx)(r.code,{children:`info`}),`, `,(0,n.jsx)(r.code,{children:`warning`}),`, or `,(0,n.jsx)(r.code,{children:`error`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`confirm(title, message)`})}),(0,n.jsx)(r.td,{children:`Ask yes or no. Resolves to a boolean.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`select(title, options)`})}),(0,n.jsxs)(r.td,{children:[`Pick one option. Resolves to its label, or `,(0,n.jsx)(r.code,{children:`undefined`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`input(title, placeholder)`})}),(0,n.jsx)(r.td,{children:`Ask for one line of text.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`editor(...)`})}),(0,n.jsx)(r.td,{children:`Ask for longer text.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`setStatus(key, text)`})}),(0,n.jsxs)(r.td,{children:[`Show a short status in the status line. Pass `,(0,n.jsx)(r.code,{children:`undefined`}),` to clear it.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`setWidget(key, content, options)`})}),(0,n.jsx)(r.td,{children:`Show lines above or below the prompt.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`setEditorText(text)`})}),(0,n.jsx)(r.td,{children:`Put text in the prompt.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`custom(factory, options)`})}),(0,n.jsxs)(r.td,{children:[`Show your own view with keyboard focus until it calls `,(0,n.jsx)(r.code,{children:`done`}),`.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Not every mode has a screen. `,(0,n.jsx)(r.code,{children:`ctx.mode`}),` is `,(0,n.jsx)(r.code,{children:`tui`}),`, `,(0,n.jsx)(r.code,{children:`rpc`}),`, `,(0,n.jsx)(r.code,{children:`json`}),`, or `,(0,n.jsx)(r.code,{children:`print`}),`. When `,(0,n.jsx)(r.code,{children:`ctx.hasUI`}),` is `,(0,n.jsx)(r.code,{children:`false`}),`, dialogs return defaults and the rest do nothing. In RPC mode, dialogs are forwarded to the client and `,(0,n.jsx)(r.code,{children:`custom`}),` is unavailable. Guard anything that needs a terminal:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`if (ctx.mode !== "tui") return;
`})}),`
`,(0,n.jsx)(r.h2,{id:`send-messages-and-keep-state`,children:`Send messages and keep state`}),`
`,(0,n.jsx)(r.p,{children:`Call these from handlers, not from the factory. They throw while extensions are still loading.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Call`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.sendUserMessage(text, { deliverAs })`})}),(0,n.jsx)(r.td,{children:`Submit a prompt as if the user typed it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.sendMessage(message, options)`})}),(0,n.jsxs)(r.td,{children:[`Add a custom message. `,(0,n.jsx)(r.code,{children:`{ triggerTurn: true }`}),` starts a turn when Continuum is idle.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.appendEntry(customType, data)`})}),(0,n.jsx)(r.td,{children:`Save data in the session that the model never sees.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.exec(command, args, options)`})}),(0,n.jsxs)(r.td,{children:[`Run a program. Resolves to `,(0,n.jsx)(r.code,{children:`stdout`}),`, `,(0,n.jsx)(r.code,{children:`stderr`}),`, `,(0,n.jsx)(r.code,{children:`code`}),`, and `,(0,n.jsx)(r.code,{children:`killed`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.setActiveTools(names)`})}),(0,n.jsx)(r.td,{children:`Change which tools are on.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`pi.setModel(...)`}),`, `,(0,n.jsx)(r.code,{children:`pi.setThinkingLevel(...)`})]}),(0,n.jsx)(r.td,{children:`Change the model or thinking level.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`deliverAs`}),` controls timing while a turn is running: `,(0,n.jsx)(r.code,{children:`steer`}),` delivers into the current run, `,(0,n.jsx)(r.code,{children:`followUp`}),` waits for it to finish, and `,(0,n.jsx)(r.code,{children:`nextTurn`}),` waits for the next turn.`]}),`
`,(0,n.jsxs)(r.p,{children:[`To keep state across restarts, save it with `,(0,n.jsx)(r.code,{children:`appendEntry`}),` and rebuild it when the session starts or changes branch:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`const KEY = "com.example.hello.state";

pi.on("session_start", async (_event, ctx) => {
	let latest: unknown;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type === "custom" && entry.customType === KEY) latest = entry.data;
	}
	// restore from \`latest\`
});
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Use a name qualified by your package for `,(0,n.jsx)(r.code,{children:`customType`}),`. Module-level variables are shared with subagent sessions, so keep per-session state inside the factory.`]}),`
`,(0,n.jsxs)(r.p,{children:[`For background work, use `,(0,n.jsx)(r.code,{children:`ctx.setInterval`}),` and `,(0,n.jsx)(r.code,{children:`ctx.setTimeout`}),`. They catch errors and stop when the session closes. An error thrown from a plain `,(0,n.jsx)(r.code,{children:`setInterval`}),` callback crashes the session.`]}),`
`,(0,n.jsx)(r.h2,{id:`draw-custom-ui`,children:`Draw custom UI`}),`
`,(0,n.jsx)(r.p,{children:`Renderers decide how your tool calls, tool results, and custom messages look. A renderer returns one of three things:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Return value`}),(0,n.jsx)(r.th,{children:`What Continuum draws`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Nodes`}),(0,n.jsxs)(r.td,{children:[`UI elements from `,(0,n.jsx)(r.code,{children:`@swcstudio/continuum-tui`}),`, written as JSX. They draw in any terminal and natively in `,(0,n.jsx)(r.a,{href:`/docs/tern`,children:`Tern`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A rows object, `,(0,n.jsx)(r.code,{children:`{ render(width): string[] }`})]}),(0,n.jsxs)(r.td,{children:[`The strings you return, one per row. Rows wider than `,(0,n.jsx)(r.code,{children:`width`}),` are cut.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`undefined`})}),(0,n.jsx)(r.td,{children:`Nothing, or Continuum's default where one exists.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`A renderer that throws is reported, and Continuum falls back to its generic card.`}),`
`,(0,n.jsx)(r.p,{children:`A rows object needs no imports:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`pi.registerTool({
	// name, label, description, parameters, execute as above
	renderResult: (result, { expanded }, theme) => ({
		render: width => {
			const lines = result.content.map(part => (part.type === "text" ? part.text : ""));
			return expanded ? lines : [theme.fg("muted", \`\${lines.length} lines\`)];
		},
	}),
});
`})}),`
`,(0,n.jsxs)(r.p,{children:[`For nodes, put the renderer in a `,(0,n.jsx)(r.code,{children:`.tsx`}),` file that starts with the JSX pragma, and import it from your extension:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-tsx`,children:`/** @jsxImportSource @swcstudio/continuum-tui */
import type { ExtensionAPI } from "@swcstudio/continuum-coding-agent";

export function registerSearch(pi: ExtensionAPI) {
	pi.registerTool({
		name: "search_notes",
		label: "Search Notes",
		description: "Search project notes",
		parameters: pi.zod.object({ query: pi.zod.string() }),
		async execute(_id, params) {
			return { content: [{ type: "text", text: \`No notes match \${params.query}\` }], details: {} };
		},
		renderCall: args => <text spans={[{ t: "search ", s: "toolTitle strong" }, { t: args.query }]} />,
		renderResult: (result, { expanded }) => (
			<md text={expanded ? result.content.map(part => ("text" in part ? part.text : "")).join("\\n") : "done"} />
		),
	});
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Lowercase tags are node kinds, such as `,(0,n.jsx)(r.code,{children:`col`}),`, `,(0,n.jsx)(r.code,{children:`row`}),`, `,(0,n.jsx)(r.code,{children:`text`}),`, `,(0,n.jsx)(r.code,{children:`md`}),`, `,(0,n.jsx)(r.code,{children:`code`}),`, `,(0,n.jsx)(r.code,{children:`card`}),`, and `,(0,n.jsx)(r.code,{children:`spinner`}),`. A `,(0,n.jsx)(r.code,{children:`text`}),` node takes `,(0,n.jsx)(r.code,{children:`spans`}),`: pieces of text with theme style tokens. Nodes repaint when a `,(0,n.jsx)(r.code,{children:`signal`}),` they read changes.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Every renderer receives the active theme: `,(0,n.jsx)(r.code,{children:`theme.fg(color, text)`}),`, `,(0,n.jsx)(r.code,{children:`theme.bg(color, text)`}),`, `,(0,n.jsx)(r.code,{children:`theme.style(tokens, text)`}),`, `,(0,n.jsx)(r.code,{children:`theme.symbols`}),`, and `,(0,n.jsx)(r.code,{children:`bold`}),`, `,(0,n.jsx)(r.code,{children:`italic`}),`, `,(0,n.jsx)(r.code,{children:`underline`}),`, `,(0,n.jsx)(r.code,{children:`strikethrough`}),`, and `,(0,n.jsx)(r.code,{children:`inverse`}),`. Use theme colors, not fixed ones, so your UI follows the user's `,(0,n.jsx)(r.a,{href:`/docs/themes`,children:`theme`}),`.`]}),`
`,(0,n.jsx)(r.p,{children:`Other places you can draw:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`API`}),(0,n.jsx)(r.th,{children:`Draws`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.registerMessageRenderer(customType, renderer)`})}),(0,n.jsxs)(r.td,{children:[`Messages you sent with `,(0,n.jsx)(r.code,{children:`pi.sendMessage`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ctx.ui.setWidget(key, factory)`})}),(0,n.jsx)(r.td,{children:`A widget above or below the prompt.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ctx.ui.custom(factory, options)`})}),(0,n.jsxs)(r.td,{children:[`A focused view. `,(0,n.jsx)(r.code,{children:`{ overlay: true }`}),` draws over the transcript, `,(0,n.jsx)(r.code,{children:`{ fullscreen: true }`}),` takes the screen.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ctx.ui.composer`})}),(0,n.jsxs)(r.td,{children:[`Hooks on the prompt: `,(0,n.jsx)(r.code,{children:`addKeyHandler`}),`, `,(0,n.jsx)(r.code,{children:`addDecorator`}),`, `,(0,n.jsx)(r.code,{children:`setSubmitTransform`}),`, `,(0,n.jsx)(r.code,{children:`setShape`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.registerComposerShape(shape)`})}),(0,n.jsxs)(r.td,{children:[`A new layout under `,(0,n.jsx)(r.strong,{children:`Composer Shape`}),` in `,(0,n.jsx)(r.code,{children:`/settings`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.registerAssistantThinkingRenderer(renderer)`})}),(0,n.jsx)(r.td,{children:`Extra UI under each thinking block.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.registerAssistantTextRenderer(renderer)`})}),(0,n.jsxs)(r.td,{children:[`A display-only rewrite of assistant text. The user must turn on `,(0,n.jsx)(r.code,{children:`extensionRenderers.assistantText`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`pi.registerTranscriptPresenter(presenter)`})}),(0,n.jsxs)(r.td,{children:[`Show a transcript block as `,(0,n.jsx)(r.code,{children:`full`}),`, `,(0,n.jsx)(r.code,{children:`compact`}),`, or `,(0,n.jsx)(r.code,{children:`hidden`}),`. The user must turn on `,(0,n.jsx)(r.code,{children:`extensionRenderers.transcriptPresenters`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h3,{id:`migrate-an-older-extension`,children:`Migrate an older extension`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum replaced its component-based UI library with the node-based `,(0,n.jsx)(r.code,{children:`@swcstudio/continuum-tui`}),`. An extension that imports `,(0,n.jsx)(r.code,{children:`@mariozechner/pi-tui`}),`, `,(0,n.jsx)(r.code,{children:`@earendil-works/pi-tui`}),`, or a removed part of the old API does not load. The error names the import.`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Before`}),(0,n.jsx)(r.th,{children:`Now`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`Text`}),`, `,(0,n.jsx)(r.code,{children:`Container`}),`, `,(0,n.jsx)(r.code,{children:`Box`}),`, `,(0,n.jsx)(r.code,{children:`Spacer`}),`, `,(0,n.jsx)(r.code,{children:`Markdown`}),` components`]}),(0,n.jsxs)(r.td,{children:[`JSX nodes such as `,(0,n.jsx)(r.code,{children:`<text>`}),`, `,(0,n.jsx)(r.code,{children:`<col>`}),`, `,(0,n.jsx)(r.code,{children:`<row>`}),`, `,(0,n.jsx)(r.code,{children:`<md>`}),`, or a rows object.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A `,(0,n.jsx)(r.code,{children:`Component`}),` class with `,(0,n.jsx)(r.code,{children:`render(width)`}),` and `,(0,n.jsx)(r.code,{children:`handleInput(data)`})]}),(0,n.jsxs)(r.td,{children:[`Keep it as a rows object. Remove `,(0,n.jsx)(r.code,{children:`implements Component`}),` and the import.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`tui.requestRender()`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`ui.requestRender()`}),` for rows objects. Nodes repaint from signals.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`tui.terminal.columns`}),` and `,(0,n.jsx)(r.code,{children:`rows`})]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ui.size()`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`tui.stop()`}),` and `,(0,n.jsx)(r.code,{children:`tui.start()`}),` around an external program`]}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`await ui.suspend(() => run())`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ctx.ui.custom(..., { overlayOptions })`})}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`{ overlay: true }`}),` and `,(0,n.jsx)(r.code,{children:`{ fullscreen: true }`}),`. Positioning options are gone.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`ctx.ui.setEditorComponent(factory)`})}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.code,{children:`ctx.ui.composer`}),` hooks.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`describeCall`}),`, `,(0,n.jsx)(r.code,{children:`describeResult`}),` on a tool`]}),(0,n.jsxs)(r.td,{children:[`Return nodes from `,(0,n.jsx)(r.code,{children:`renderCall`}),` and `,(0,n.jsx)(r.code,{children:`renderResult`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`matchesKey(data, "ctrl+c")`})}),(0,n.jsxs)(r.td,{children:[`Compare key IDs: `,(0,n.jsx)(r.code,{children:`key.id === "ctrl+c"`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`truncateToWidth`}),`, `,(0,n.jsx)(r.code,{children:`wrapTextWithAnsi`})]}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`truncate`}),` and `,(0,n.jsx)(r.code,{children:`wrap`}),` from `,(0,n.jsx)(r.code,{children:`@swcstudio/continuum-tui/text/width`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A global `,(0,n.jsx)(r.code,{children:`theme`}),` import`]}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.code,{children:`theme`}),` argument, or `,(0,n.jsx)(r.code,{children:`ctx.ui.theme`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`standalone-hook-and-tool-files`,children:`Standalone hook and tool files`}),`
`,(0,n.jsx)(r.p,{children:`Two older layouts still load. Use them for a single small file, and use an extension for anything larger.`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Hook files.`}),` Put a module in `,(0,n.jsx)(r.code,{children:`.continuum/hooks/pre/`}),` or `,(0,n.jsx)(r.code,{children:`.continuum/hooks/post/`}),` in the project, or `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/hooks/pre/`}),` or `,(0,n.jsx)(r.code,{children:`post/`}),` for every project. It is loaded as an extension and receives the same API. A file placed directly in `,(0,n.jsx)(r.code,{children:`hooks/`}),` is not found. The folder name does not register anything, so the module still calls `,(0,n.jsx)(r.code,{children:`pi.on(...)`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Tool files.`}),` Put a module in `,(0,n.jsx)(r.code,{children:`.continuum/tools/`}),` or `,(0,n.jsx)(r.code,{children:`~/.continuum/agent/tools/`}),`. It exports a factory that returns one tool or an array of tools:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import type { CustomToolFactory } from "@swcstudio/continuum-coding-agent";

const factory: CustomToolFactory = pi => ({
	name: "today",
	label: "Today",
	description: "Return today's date",
	parameters: pi.zod.object({}),
	async execute(_toolCallId, _params, _onUpdate, _ctx, _signal) {
		return { content: [{ type: "text", text: new Date().toDateString() }], details: {} };
	},
});

export default factory;
`})}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.strong,{children:`Warning:`}),` The argument order differs. A tool file's `,(0,n.jsx)(r.code,{children:`execute`}),` takes `,(0,n.jsx)(r.code,{children:`(toolCallId, params, onUpdate, ctx, signal)`}),`. A tool registered with `,(0,n.jsx)(r.code,{children:`pi.registerTool`}),` takes `,(0,n.jsx)(r.code,{children:`(toolCallId, params, signal, onUpdate, ctx)`}),`.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`package-an-extension-as-a-plugin`,children:`Package an extension as a plugin`}),`
`,(0,n.jsxs)(r.p,{children:[`A plugin is a folder with a `,(0,n.jsx)(r.code,{children:`package.json`}),` that names its extension entry points:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "name": "my-continuum-plugin",
  "version": "1.0.0",
  "continuum": {
    "extensions": ["./src/main.ts"]
  }
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The same folder can ship other content next to the code. Continuum picks up `,(0,n.jsx)(r.code,{children:`skills/`}),`, `,(0,n.jsx)(r.code,{children:`commands/`}),`, `,(0,n.jsx)(r.code,{children:`agents/`}),`, `,(0,n.jsx)(r.code,{children:`rules/`}),`, `,(0,n.jsx)(r.code,{children:`prompts/`}),`, `,(0,n.jsx)(r.code,{children:`tools/`}),`, `,(0,n.jsx)(r.code,{children:`hooks/pre/`}),` and `,(0,n.jsx)(r.code,{children:`hooks/post/`}),`, and a `,(0,n.jsx)(r.code,{children:`.mcp.json`}),` with MCP servers.`]}),`
`,(0,n.jsx)(r.p,{children:`Test the package the way a user would install it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`continuum plugin link ./my-continuum-plugin
continuum plugin list
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`link`}),` installs the folder as a symlink, so your edits are live on the next restart.`]}),`
`,(0,n.jsx)(r.h2,{id:`publish-it`,children:`Publish it`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Channel`}),(0,n.jsx)(r.th,{children:`What users run`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`npm`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum plugin install my-continuum-plugin`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A Git repository`}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`continuum plugin install github:you/my-continuum-plugin`})})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A marketplace`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`/marketplace add you/my-marketplace`}),`, then `,(0,n.jsx)(r.code,{children:`/marketplace install my-continuum-plugin@my-marketplace`})]})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`A marketplace is a Git repository with a catalog file and, usually, the plugins themselves:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`my-marketplace/
  .continuum-plugin/
    marketplace.json
  plugins/
    my-continuum-plugin/
      package.json
      src/main.ts
`})}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "name": "my-marketplace",
  "owner": { "name": "Your Name" },
  "plugins": [
    {
      "name": "my-continuum-plugin",
      "description": "What this plugin adds",
      "version": "1.0.0",
      "source": "./plugins/my-continuum-plugin"
    }
  ]
}
`})}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`name`}),`, `,(0,n.jsx)(r.code,{children:`owner.name`}),`, and `,(0,n.jsx)(r.code,{children:`plugins`}),` are required. Each plugin needs `,(0,n.jsx)(r.code,{children:`name`}),` and `,(0,n.jsx)(r.code,{children:`source`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Names use letters, digits, `,(0,n.jsx)(r.code,{children:`-`}),`, and `,(0,n.jsx)(r.code,{children:`.`}),`, start and end with a letter or digit, and are at most 64 characters.`]}),`
`,(0,n.jsxs)(r.li,{children:[`A `,(0,n.jsx)(r.code,{children:`source`}),` string starts with `,(0,n.jsx)(r.code,{children:`./`}),` and stays inside the repository.`]}),`
`,(0,n.jsxs)(r.li,{children:[`To point at another repository, use an object: `,(0,n.jsx)(r.code,{children:`{ "source": "github", "repo": "org/repo", "ref": "v1.0.0", "sha": "..." }`}),`. `,(0,n.jsx)(r.code,{children:`url`}),` and `,(0,n.jsx)(r.code,{children:`git-subdir`}),` sources work the same way. Pin `,(0,n.jsx)(r.code,{children:`sha`}),` so installs are reproducible.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Set `,(0,n.jsx)(r.code,{children:`version`}),`. `,(0,n.jsx)(r.code,{children:`/marketplace upgrade`}),` compares it to decide whether a plugin is outdated.`]}),`
`,(0,n.jsxs)(r.li,{children:[`To serve Claude Code users from the same repository, put the catalog at `,(0,n.jsx)(r.code,{children:`.claude-plugin/marketplace.json`}),`. Continuum reads it when `,(0,n.jsx)(r.code,{children:`.continuum-plugin/marketplace.json`}),` is absent.`]}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`Test the catalog locally before you push:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/marketplace add ./my-marketplace
/marketplace discover my-marketplace
/marketplace install --scope project my-continuum-plugin@my-marketplace
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Then push the repository and share its `,(0,n.jsx)(r.code,{children:`owner/repo`}),` name.`]}),`
`,(0,n.jsx)(r.h2,{id:`limits`,children:`Limits`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`Extensions run in the Continuum process with your permissions. There is no sandbox.`}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`continuum --no-tools`}),` does not load extensions at all, and it cannot be combined with `,(0,n.jsx)(r.code,{children:`-e`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.code,{children:`ctx.ui.setHeader`}),` and `,(0,n.jsx)(r.code,{children:`ctx.ui.setFooter`}),` do nothing in the terminal UI.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`troubleshooting`,children:`Troubleshooting`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Fix`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The extension does not load`}),(0,n.jsxs)(r.td,{children:[`Read the log in `,(0,n.jsx)(r.code,{children:`~/.continuum/logs/`}),`. Failed loads are recorded with the path and the error.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`The error says an import of `,(0,n.jsx)(r.code,{children:`pi-tui`}),` is no longer provided`]}),(0,n.jsxs)(r.td,{children:[`Port the UI code. See `,(0,n.jsx)(r.a,{href:`#migrate-an-older-extension`,children:`Migrate an older extension`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.strong,{children:`ExtensionRuntimeNotInitializedError`})}),(0,n.jsxs)(r.td,{children:[`You called an action such as `,(0,n.jsx)(r.code,{children:`pi.sendMessage()`}),` in the factory. Move it into a handler.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A command does not appear`}),(0,n.jsx)(r.td,{children:`Its name matches a built-in command. Rename it.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A shortcut does nothing`}),(0,n.jsxs)(r.td,{children:[`The chord is reserved or taken. Check it with `,(0,n.jsx)(r.code,{children:`pi.getShortcutConflict(chord)`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Every tool call is blocked`}),(0,n.jsxs)(r.td,{children:[`A `,(0,n.jsx)(r.code,{children:`tool_call`}),` handler throws or times out. Check the log.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`It works in the terminal but not in `,(0,n.jsx)(r.code,{children:`continuum -p`}),` or RPC`]}),(0,n.jsxs)(r.td,{children:[`Check `,(0,n.jsx)(r.code,{children:`ctx.hasUI`}),` and `,(0,n.jsx)(r.code,{children:`ctx.mode`}),` before you use dialogs or custom views.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`A hook file placed in `,(0,n.jsx)(r.code,{children:`hooks/`}),` never runs`]}),(0,n.jsxs)(r.td,{children:[`Move the file into `,(0,n.jsx)(r.code,{children:`hooks/pre/`}),` or `,(0,n.jsx)(r.code,{children:`hooks/post/`}),`.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extend`,children:`Ways to extend Continuum`}),`: check that an extension is the right tool.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/plugins`,children:`Plugins & marketplaces`}),`: how users install what you publish.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/sdk`,children:`SDK`}),`: embed Continuum in your own program instead of extending it.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`: how the `,(0,n.jsx)(r.code,{children:`approval`}),` tier of your tool is enforced.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};