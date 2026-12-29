import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`sdk`,title:`SDK`,lede:`Run Continuum sessions inside your own Bun application, stream their events, and give the agent tools that call your code.`};function i(e){let r={a:`a`,code:`code`,h2:`h2`,li:`li`,p:`p`,pre:`pre`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsx)(r.p,{children:`The SDK is the Continuum agent as a library. Your application creates a session, sends prompts, and receives events, all in one process. It is the same agent the CLI runs, with the same tools, settings, and credentials.`}),`
`,(0,n.jsxs)(r.p,{children:[`Use the SDK when your host is TypeScript or JavaScript running on Bun. For any other language, or when you want Continuum in a separate process, use `,(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`. For a single prompt from a shell script, use `,(0,n.jsx)(r.a,{href:`/docs/headless`,children:`headless mode`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`install`,children:`Install`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum does not publish to npm. To embed Continuum, `,(0,n.jsx)(r.a,{href:`/docs/quickstart`,children:`install it from source`}),`, then link the checkout into your application:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`bun link @swcstudio/continuum-coding-agent
`})}),`
`,(0,n.jsx)(r.p,{children:`The package needs Bun 1.4.4 or newer. It does not run on Node.js.`}),`
`,(0,n.jsxs)(r.p,{children:[`A session uses the credentials Continuum already has. Before your first prompt, sign in once with `,(0,n.jsx)(r.code,{children:`continuum`}),` and `,(0,n.jsx)(r.code,{children:`/login`}),`, or set a provider API key such as `,(0,n.jsx)(r.code,{children:`ANTHROPIC_API_KEY`}),`. See `,(0,n.jsx)(r.a,{href:`/docs/providers`,children:`Providers`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`run-one-prompt`,children:`Run one prompt`}),`
`,(0,n.jsxs)(r.p,{children:[`Create `,(0,n.jsx)(r.code,{children:`embed.ts`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import { createAgentSession } from "@swcstudio/continuum-coding-agent";

const { session, modelFallbackMessage } = await createAgentSession({
  cwd: process.cwd(),
});

if (modelFallbackMessage) {
  console.error(modelFallbackMessage);
}

const unsubscribe = session.subscribe((event) => {
  if (
    event.type === "message_update" &&
    event.assistantMessageEvent.type === "text_delta"
  ) {
    process.stdout.write(event.assistantMessageEvent.delta);
  }
});

try {
  await session.prompt("Summarize this repository in three bullets.");
  process.stdout.write("\\n");
} finally {
  unsubscribe();
  await session.dispose();
}
`})}),`
`,(0,n.jsx)(r.p,{children:`Run it from the project Continuum should work on:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`bun run embed.ts
`})}),`
`,(0,n.jsxs)(r.p,{children:[`The answer streams to your terminal as it is written. `,(0,n.jsx)(r.code,{children:`prompt()`}),` resolves when the agent has finished its turn, including every tool call it made along the way.`]}),`
`,(0,n.jsx)(r.h2,{id:`what-a-session-picks-up-on-its-own`,children:`What a session picks up on its own`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`createAgentSession()`}),` works with no options. Whatever you leave out, it discovers the way the CLI does:`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`your credentials and the models they unlock;`}),`
`,(0,n.jsxs)(r.li,{children:[`your `,(0,n.jsx)(r.a,{href:`/docs/settings`,children:`settings`}),`, global and project;`]}),`
`,(0,n.jsxs)(r.li,{children:[`the project's `,(0,n.jsx)(r.a,{href:`/docs/context-files`,children:`context files`}),`, `,(0,n.jsx)(r.a,{href:`/docs/skills`,children:`skills`}),`, rules, prompt templates, and slash commands;`]}),`
`,(0,n.jsxs)(r.li,{children:[`extensions, `,(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP servers`}),`, and language servers;`]}),`
`,(0,n.jsx)(r.li,{children:`the built-in tools enabled in settings;`}),`
`,(0,n.jsx)(r.li,{children:`a saved session file in Continuum's normal session store.`}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`So a session created in a project you already use with Continuum behaves like Continuum does there. Pass an option only for the parts your application needs to own.`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Option`}),(0,n.jsx)(r.th,{children:`Default`}),(0,n.jsx)(r.th,{children:`Pass it to`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`cwd`})}),(0,n.jsx)(r.td,{children:`The process working directory`}),(0,n.jsx)(r.td,{children:`Work on a different project.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`additionalDirectories`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Add more workspace directories.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`sessionManager`})}),(0,n.jsxs)(r.td,{children:[`A saved session for `,(0,n.jsx)(r.code,{children:`cwd`})]}),(0,n.jsx)(r.td,{children:`Keep the session in memory, or resume a saved one.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`model`})}),(0,n.jsx)(r.td,{children:`Chosen from the session, then settings`}),(0,n.jsx)(r.td,{children:`Use one specific model object.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`modelPattern`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsxs)(r.td,{children:[`Choose a model by name the way `,(0,n.jsx)(r.code,{children:`--model`}),` does, such as `,(0,n.jsx)(r.code,{children:`"opus"`}),` or `,(0,n.jsx)(r.code,{children:`"openai/gpt-5.2"`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`thinkingLevel`})}),(0,n.jsx)(r.td,{children:`From settings`}),(0,n.jsxs)(r.td,{children:[`Set the thinking level, such as `,(0,n.jsx)(r.code,{children:`"low"`}),` or `,(0,n.jsx)(r.code,{children:`"high"`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`settings`})}),(0,n.jsx)(r.td,{children:`Your settings files`}),(0,n.jsx)(r.td,{children:`Use settings you build in code.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`systemPrompt`})}),(0,n.jsx)(r.td,{children:`Continuum's system prompt`}),(0,n.jsx)(r.td,{children:`Replace the prompt, or pass a function that edits the default.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`appendSystemPrompt`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Add standing instructions to the default prompt.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`toolNames`})}),(0,n.jsx)(r.td,{children:`The tools enabled in settings`}),(0,n.jsx)(r.td,{children:`Ask for specific built-in tools by name.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`restrictToolNames`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Make `,(0,n.jsx)(r.code,{children:`toolNames`}),` the complete list of tools.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`customTools`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Give the agent tools implemented by your application.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`extensions`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Load extensions defined in your code.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`additionalExtensionPaths`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Load extra extension files.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`disableExtensionDiscovery`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsx)(r.td,{children:`Skip the user's and project's extensions.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`enableMCP`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Turn MCP server discovery off.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`enableLsp`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`true`})}),(0,n.jsx)(r.td,{children:`Turn language servers off.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`autoApprove`})}),(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`false`})}),(0,n.jsxs)(r.td,{children:[`Approve every tool call, like `,(0,n.jsx)(r.code,{children:`--auto-approve`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`deadline`})}),(0,n.jsx)(r.td,{children:`None`}),(0,n.jsx)(r.td,{children:`Stop the session at a wall-clock time, in Unix milliseconds.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`createAgentSession()`}),` returns more than the session. The fields most hosts use are `,(0,n.jsx)(r.code,{children:`session`}),`, `,(0,n.jsx)(r.code,{children:`modelFallbackMessage`}),` (set when Continuum could not use the model that was asked for, with the reason), and `,(0,n.jsx)(r.code,{children:`mcpManager`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`keep-a-session-in-memory-or-on-disk`,children:`Keep a session in memory or on disk`}),`
`,(0,n.jsxs)(r.p,{children:[`By default the conversation is saved, and you can later open it in the terminal UI with `,(0,n.jsx)(r.code,{children:`continuum --resume`}),`. For request-scoped work that should leave nothing behind, keep it in memory:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import { createAgentSession, SessionManager } from "@swcstudio/continuum-coding-agent";

const { session } = await createAgentSession({
  sessionManager: SessionManager.inMemory(),
});
`})}),`
`,(0,n.jsx)(r.p,{children:`To continue earlier work, hand the session a manager that points at it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`// The most recent session for this project
const recent = await SessionManager.continueRecent(process.cwd());

// Or pick one from the list
const sessions = await SessionManager.list(process.cwd());
const chosen = await SessionManager.open(sessions[0].path);

const { session } = await createAgentSession({ sessionManager: chosen });
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`session.sessionFile`}),` is the path of the saved file, or `,(0,n.jsx)(r.code,{children:`undefined`}),` for an in-memory session. See `,(0,n.jsx)(r.a,{href:`/docs/sessions`,children:`Sessions`}),` for what a saved session contains and `,(0,n.jsx)(r.a,{href:`/docs/session-format`,children:`Session format`}),` for the file layout.`]}),`
`,(0,n.jsx)(r.h2,{id:`choose-the-model-and-settings-in-code`,children:`Choose the model and settings in code`}),`
`,(0,n.jsx)(r.p,{children:`Let Continuum discover credentials, then pick the model and settings yourself:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import {
  createAgentSession,
  discoverAuthStorage,
  ModelRegistry,
  SessionManager,
  Settings,
} from "@swcstudio/continuum-coding-agent";

const authStorage = await discoverAuthStorage();
const modelRegistry = new ModelRegistry(authStorage);
await modelRegistry.refresh();

const model = modelRegistry.getAvailable()[0];
if (!model) {
  throw new Error("No model is available. Sign in with Continuum first.");
}

const settings = Settings.isolated({
  "compaction.enabled": true,
  "retry.enabled": true,
});

const { session } = await createAgentSession({
  authStorage,
  modelRegistry,
  model,
  thinkingLevel: "medium",
  settings,
  sessionManager: SessionManager.inMemory(),
  enableMCP: false,
});
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`Settings.isolated()`}),` builds settings from the keys you pass and nothing else, so the user's settings files do not leak into your application. `,(0,n.jsx)(r.code,{children:`getAvailable()`}),` returns only models that have a working credential.`]}),`
`,(0,n.jsxs)(r.p,{children:[`If you pass both `,(0,n.jsx)(r.code,{children:`authStorage`}),` and `,(0,n.jsx)(r.code,{children:`modelRegistry`}),`, build the registry from that same `,(0,n.jsx)(r.code,{children:`authStorage`}),` object. Session creation rejects a mismatched pair.`]}),`
`,(0,n.jsx)(r.h2,{id:`react-to-events`,children:`React to events`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`session.subscribe(listener)`}),` returns a function that removes the listener. These are the events most hosts handle:`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Event`}),(0,n.jsx)(r.th,{children:`Use it to`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`message_update`})}),(0,n.jsxs)(r.td,{children:[`Stream output. `,(0,n.jsx)(r.code,{children:`assistantMessageEvent.type`}),` is `,(0,n.jsx)(r.code,{children:`text_delta`}),`, `,(0,n.jsx)(r.code,{children:`thinking_delta`}),`, a `,(0,n.jsx)(r.code,{children:`toolcall_start`}),` / `,(0,n.jsx)(r.code,{children:`toolcall_delta`}),` / `,(0,n.jsx)(r.code,{children:`toolcall_end`}),` step, `,(0,n.jsx)(r.code,{children:`done`}),`, or `,(0,n.jsx)(r.code,{children:`error`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`message_start`}),`, `,(0,n.jsx)(r.code,{children:`message_end`})]}),(0,n.jsx)(r.td,{children:`Get each complete user, assistant, and tool-result message.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`tool_execution_start`}),`, `,(0,n.jsx)(r.code,{children:`tool_execution_update`}),`, `,(0,n.jsx)(r.code,{children:`tool_execution_end`})]}),(0,n.jsxs)(r.td,{children:[`Show tool progress. The end event carries `,(0,n.jsx)(r.code,{children:`result`}),` and `,(0,n.jsx)(r.code,{children:`isError`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`turn_start`}),`, `,(0,n.jsx)(r.code,{children:`turn_end`})]}),(0,n.jsx)(r.td,{children:`Mark one model response and its tool results.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`agent_start`}),`, `,(0,n.jsx)(r.code,{children:`agent_end`})]}),(0,n.jsxs)(r.td,{children:[`Mark a run. `,(0,n.jsx)(r.code,{children:`agent_end`}),` fires once, when nothing can continue the run.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`agent_pause`})}),(0,n.jsx)(r.td,{children:`Know the model stopped but the run is still open, for example while a background job or subagent is working.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`auto_compaction_start`}),`, `,(0,n.jsx)(r.code,{children:`auto_compaction_end`})]}),(0,n.jsx)(r.td,{children:`Show that Continuum is shrinking the context.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`auto_retry_start`}),`, `,(0,n.jsx)(r.code,{children:`auto_retry_end`})]}),(0,n.jsx)(r.td,{children:`Show that Continuum is retrying a failed provider request.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`queue_update`})}),(0,n.jsx)(r.td,{children:`Show the messages waiting to be delivered.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`notice`})}),(0,n.jsx)(r.td,{children:`Surface an informational, warning, or error message from the session.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`The session does not wait for your listener. If a listener does slow or asynchronous work and order matters, queue that work yourself.`}),`
`,(0,n.jsx)(r.h2,{id:`send-more-input-while-the-agent-works`,children:`Send more input while the agent works`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Call`}),(0,n.jsx)(r.th,{children:`What it does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session.prompt(text, options?)`})}),(0,n.jsxs)(r.td,{children:[`Sends a prompt. Pass `,(0,n.jsx)(r.code,{children:`{ images }`}),` to attach images.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session.steer(text)`})}),(0,n.jsx)(r.td,{children:`Delivers a message to the running turn at its next safe point.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session.followUp(text)`})}),(0,n.jsx)(r.td,{children:`Queues a message for when the agent would otherwise stop.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`session.abort()`})}),(0,n.jsx)(r.td,{children:`Cancels the running turn and waits until the agent is idle.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Calling `,(0,n.jsx)(r.code,{children:`prompt()`}),` while a turn is running needs `,(0,n.jsx)(r.code,{children:`streamingBehavior: "steer"`}),` or `,(0,n.jsx)(r.code,{children:`"followUp"`}),` in its options. Calling `,(0,n.jsx)(r.code,{children:`steer()`}),` or `,(0,n.jsx)(r.code,{children:`followUp()`}),` directly says the same thing more plainly.`]}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`prompt()`}),` returns `,(0,n.jsx)(r.code,{children:`false`}),` when a slash command from an extension handled the text without calling the model, and `,(0,n.jsx)(r.code,{children:`true`}),` otherwise.`]}),`
`,(0,n.jsx)(r.h2,{id:`wait-for-background-work`,children:`Wait for background work`}),`
`,(0,n.jsx)(r.p,{children:`An agent can start background jobs and subagents that outlive its turn. Their results wake the session and start another turn. Before you read a final answer or dispose the session, wait for the whole run:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`await session.prompt("Run the test suite in the background and fix what fails.");
await session.waitForRunEnd();

console.log(session.getLastAssistantText());
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`session.isRunActive`}),` tells you whether a run is still open without waiting.`]}),`
`,(0,n.jsx)(r.h2,{id:`give-the-agent-a-tool-from-your-application`,children:`Give the agent a tool from your application`}),`
`,(0,n.jsxs)(r.p,{children:[`A custom tool is an object with a name, a description, a parameter schema, and an `,(0,n.jsx)(r.code,{children:`execute`}),` function. Build the schema with the `,(0,n.jsx)(r.code,{children:`z`}),` export from the package.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import {
  createAgentSession,
  type CustomTool,
  z,
} from "@swcstudio/continuum-coding-agent";

const lookupTicket: CustomTool = {
  name: "lookup_ticket",
  label: "Lookup ticket",
  description: "Fetch a support ticket by its public ticket ID.",
  parameters: z.object({ ticketId: z.string() }),

  async execute(_toolCallId, { ticketId }, _onUpdate, _context, signal) {
    const response = await fetch(
      \`https://support.example.test/tickets/\${encodeURIComponent(ticketId)}\`,
      { signal },
    );

    if (!response.ok) {
      return {
        content: [{ type: "text", text: \`Ticket lookup failed (\${response.status}).\` }],
        isError: true,
      };
    }

    return {
      content: [{ type: "text", text: JSON.stringify(await response.json()) }],
    };
  },
};

const { session } = await createAgentSession({
  customTools: [lookupTicket],
});
`})}),`
`,(0,n.jsx)(r.p,{children:`Three things keep a tool well behaved:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Pass `,(0,n.jsx)(r.code,{children:`signal`}),` to anything that can be cancelled. `,(0,n.jsx)(r.code,{children:`session.abort()`}),` reaches your code through it.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Return `,(0,n.jsx)(r.code,{children:`isError: true`}),` for a failure the model can react to, such as "not found". Throw only for cancellation or a bug.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Check permissions inside `,(0,n.jsx)(r.code,{children:`execute`}),`. The schema validates the shape of the arguments, not whether this user may read that ticket.`]}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`To package tools, hooks, and commands for reuse outside your application, write an extension instead. See `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`limit-what-the-agent-can-do`,children:`Limit what the agent can do`}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`toolNames`}),` asks for tools; on its own it does not remove the others. To make it the whole list, add `,(0,n.jsx)(r.code,{children:`restrictToolNames: true`}),`. A restricted session also leaves out MCP servers, extensions, custom commands, and language servers unless you ask for them.`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`const { session } = await createAgentSession({
  toolNames: ["read", "grep", "glob"],
  restrictToolNames: true,
});
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Your own `,(0,n.jsx)(r.code,{children:`customTools`}),` are excluded from a restricted session unless you list their names in `,(0,n.jsx)(r.code,{children:`toolNames`}),` and set `,(0,n.jsx)(r.code,{children:`allowRestrictedCustomTools: true`}),`.`]}),`
`,(0,n.jsxs)(r.p,{children:[`Tool approvals follow the user's `,(0,n.jsx)(r.code,{children:`tools.approvalMode`}),` setting, which defaults to approving everything. If that setting, or a per-tool policy, asks for confirmation and your host has no way to show a prompt, the call is refused and the model is told why. Pass `,(0,n.jsx)(r.code,{children:`autoApprove: true`}),` to approve every call, or use `,(0,n.jsx)(r.code,{children:`Settings.isolated({ "tools.approvalMode": "write" })`}),` to set a mode in code. See `,(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`compact-the-context-or-hand-off`,children:`Compact the context or hand off`}),`
`,(0,n.jsx)(r.p,{children:`Long sessions compact on their own. To do it at a moment you choose:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`// Summarize older history in place
await session.compact("Keep the decisions about the importer.");

// Write a handoff document and continue from it
await session.compact("Focus on what is left to do.", { mode: "handoff" });
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Call `,(0,n.jsx)(r.code,{children:`session.abortCompaction()`}),` to cancel either one. See `,(0,n.jsx)(r.a,{href:`/docs/context`,children:`Context & compaction`}),` for what each method keeps.`]}),`
`,(0,n.jsx)(r.h2,{id:`run-several-sessions-in-one-process`,children:`Run several sessions in one process`}),`
`,(0,n.jsxs)(r.p,{children:[`Each top-level session registers itself under the name `,(0,n.jsx)(r.code,{children:`Main`}),`, and one registry allows only one `,(0,n.jsx)(r.code,{children:`Main`}),`. To run independent sessions side by side, give each its own registry:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`import { AgentRegistry, createAgentSession } from "@swcstudio/continuum-coding-agent";

const { session } = await createAgentSession({
  agentRegistry: new AgentRegistry(),
});
`})}),`
`,(0,n.jsx)(r.h2,{id:`clean-up`,children:`Clean up`}),`
`,(0,n.jsxs)(r.p,{children:[`Always dispose a session, even after an error. `,(0,n.jsx)(r.code,{children:`dispose()`}),` stops running work, shuts down the session's background jobs, browser tabs, and MCP connections, and closes the session file. Calling it twice is safe.`]}),`
`,(0,n.jsxs)(r.p,{children:[`If your host has its own asynchronous shutdown steps, call `,(0,n.jsx)(r.code,{children:`session.beginDispose()`}),` first. It closes the session to new work immediately, so nothing starts while you are shutting down:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-ts`,children:`session.beginDispose();
await closeMyOwnResources();
await session.dispose();
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Importing the SDK installs no signal handlers. Your application decides what happens on `,(0,n.jsx)(r.code,{children:`SIGINT`}),` and `,(0,n.jsx)(r.code,{children:`SIGTERM`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`handle-failures`,children:`Handle failures`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`What fails`}),(0,n.jsx)(r.th,{children:`How you see it`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Session creation: bad options or a mismatched `,(0,n.jsx)(r.code,{children:`authStorage`}),` and `,(0,n.jsx)(r.code,{children:`modelRegistry`})]}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`createAgentSession()`}),` rejects.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A resumed session whose saved model is no longer available`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`createAgentSession()`}),` rejects with `,(0,n.jsx)(r.code,{children:`Could not restore model <provider/id>`}),`. Pass `,(0,n.jsx)(r.code,{children:`model`}),` to choose one.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`No model or credential`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`session.prompt()`}),` rejects. Sign in with `,(0,n.jsx)(r.code,{children:`continuum`}),`, set an API key variable, or pass your own `,(0,n.jsx)(r.code,{children:`authStorage`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A second prompt while your earlier prompt is still running`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`session.prompt()`}),` rejects unless you pass `,(0,n.jsx)(r.code,{children:`streamingBehavior`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The provider request`}),(0,n.jsxs)(r.td,{children:[`A `,(0,n.jsx)(r.code,{children:`message_update`}),` event whose `,(0,n.jsx)(r.code,{children:`assistantMessageEvent.type`}),` is `,(0,n.jsx)(r.code,{children:`"error"`}),`, and a final assistant message with `,(0,n.jsx)(r.code,{children:`stopReason: "error"`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A tool call`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`tool_execution_end`}),` with `,(0,n.jsx)(r.code,{children:`isError: true`}),`. The model sees the error and usually tries something else.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The requested model was not found`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`modelFallbackMessage`}),` is set and explains what Continuum did instead. Show it to your user.`]})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`choose-between-the-sdk-and-rpc`,children:`Choose between the SDK and RPC`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{}),(0,n.jsx)(r.th,{children:`SDK`}),(0,n.jsx)(r.th,{children:`RPC`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Host language`}),(0,n.jsx)(r.td,{children:`TypeScript or JavaScript on Bun`}),(0,n.jsx)(r.td,{children:`Anything that can start a process and parse JSON`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Where Continuum runs`}),(0,n.jsx)(r.td,{children:`Inside your process`}),(0,n.jsx)(r.td,{children:`In a child process`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Your tools`}),(0,n.jsx)(r.td,{children:`Functions called directly`}),(0,n.jsx)(r.td,{children:`Requests your host answers over stdio`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`If Continuum crashes`}),(0,n.jsx)(r.td,{children:`Your process is affected`}),(0,n.jsx)(r.td,{children:`Only the child process exits`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`The package also exports `,(0,n.jsx)(r.code,{children:`RpcClient`}),`, a TypeScript client for the RPC protocol, for when you want Continuum in a child process but your host is still Bun. See `,(0,n.jsx)(r.a,{href:`/docs/rpc#use-a-client-library`,children:`RPC`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/rpc`,children:`RPC`}),`: drive Continuum from any language over JSON lines`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`: package tools, hooks, and commands for reuse`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/headless`,children:`Headless & CI`}),`: one prompt from a script, no code`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/settings`,children:`Settings`}),`: the keys you can pass to `,(0,n.jsx)(r.code,{children:`Settings.isolated()`})]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};