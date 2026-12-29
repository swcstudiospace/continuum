import{t as e}from"./jsx-runtime-BHwPObl3.js";import{n as t}from"./lib-RSm_LT27.js";var n=e(),r={group:`Build & integrate`,slug:`mcp-authoring`,title:`Authoring MCP servers`,lede:`Build an MCP server, connect it to Continuum, and shape its tools, results, and errors so Continuum uses them well.`};function i(e){let r={a:`a`,blockquote:`blockquote`,code:`code`,h2:`h2`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...t(),...e.components};return(0,n.jsxs)(n.Fragment,{children:[(0,n.jsxs)(r.p,{children:[`An MCP server exposes tools over the Model Context Protocol. Build one when the integration should run outside Continuum's process, be written in any language, or be shared by a team as a hosted service. For a tool that only Continuum needs and that fits in a TypeScript file, an `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`extension`}),` is smaller.`]}),`
`,(0,n.jsxs)(r.p,{children:[`This page covers what Continuum expects from a server. For connecting servers as a user, see `,(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP servers`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`build-a-minimal-server`,children:`Build a minimal server`}),`
`,(0,n.jsx)(r.p,{children:`The official SDK handles the protocol. Install it in your project:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-sh`,children:`npm install @modelcontextprotocol/server zod
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Save this as `,(0,n.jsx)(r.code,{children:`mcp/hello.mjs`}),`:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-js`,children:`import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

function createServer() {
  const server = new McpServer({ name: "hello", version: "1.0.0" });

  server.registerTool(
    "greet",
    {
      description: "Greet one person by name.",
      inputSchema: z.object({ name: z.string().min(1).describe("The person's name") }),
    },
    async ({ name }) => ({ content: [{ type: "text", text: \`Hello, \${name}!\` }] }),
  );

  return server;
}

void serveStdio(createServer);
console.error("hello server running");
`})}),`
`,(0,n.jsx)(r.p,{children:`Connect it from a session in the same project, then test it:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/mcp add hello --scope project -- node ./mcp/hello.mjs
/mcp test hello
`})}),`
`,(0,n.jsxs)(r.p,{children:[(0,n.jsx)(r.code,{children:`/mcp test`}),` connects and lists the server's tools. It does not call one. To run your handler, ask for the work:`]}),`
`,(0,n.jsxs)(r.blockquote,{children:[`
`,(0,n.jsx)(r.p,{children:`Greet Ada with the hello server.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`After you change the server's code, run `,(0,n.jsx)(r.code,{children:`/mcp reconnect hello`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`how-continuum-presents-your-tools`,children:`How Continuum presents your tools`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`What you define`}),(0,n.jsx)(r.th,{children:`What Continuum does with it`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Tool name`}),(0,n.jsxs)(r.td,{children:[`Becomes `,(0,n.jsx)(r.code,{children:`mcp__<server>_<tool>`}),`, lowercased, with every character outside `,(0,n.jsx)(r.code,{children:`a-z`}),`, `,(0,n.jsx)(r.code,{children:`0-9`}),`, and `,(0,n.jsx)(r.code,{children:`_`}),` turned into `,(0,n.jsx)(r.code,{children:`_`}),`. A leading `,(0,n.jsx)(r.code,{children:`<server>_`}),` in the tool name is dropped once. Names over 64 characters are cut and given a hash suffix.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Tool description`}),(0,n.jsx)(r.td,{children:`Shown to the model. The model often sees only the first line until it looks the tool up, so make that line say what the tool does.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Input schema`}),(0,n.jsx)(r.td,{children:`Used to validate arguments before the call reaches you.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Server instructions`}),(0,n.jsx)(r.td,{children:`Added to the system prompt, up to 4,000 characters per server. Users can turn them off per server.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Annotations such as `,(0,n.jsx)(r.code,{children:`readOnlyHint`})]}),(0,n.jsxs)(r.td,{children:[`Recorded with the tool. They do not change approvals: every MCP tool is treated as a write. See `,(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`.`]})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Two tools whose names normalize to the same string collide, and Continuum keeps one. Use short, distinct, lowercase names such as `,(0,n.jsx)(r.code,{children:`search_issues`}),` and `,(0,n.jsx)(r.code,{children:`create_invoice`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`write-schemas-that-survive-the-trip`,children:`Write schemas that survive the trip`}),`
`,(0,n.jsx)(r.p,{children:`Continuum cleans up arguments before it sends them:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`An optional field with an empty string or an empty object is left out. Required fields, `,(0,n.jsx)(r.code,{children:`0`}),`, `,(0,n.jsx)(r.code,{children:`false`}),`, `,(0,n.jsx)(r.code,{children:`null`}),`, and arrays are sent as they are.`]}),`
`,(0,n.jsxs)(r.li,{children:[`A `,(0,n.jsx)(r.code,{children:`null`}),` on an optional field is dropped unless your schema allows `,(0,n.jsx)(r.code,{children:`null`}),` there.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Continuum's own file addresses, such as `,(0,n.jsx)(r.code,{children:`local://`}),` paths, are replaced with real filesystem paths.`]}),`
`]}),`
`,(0,n.jsx)(r.p,{children:`So validate what arrives, and do not expect placeholder values for fields the model left blank.`}),`
`,(0,n.jsx)(r.p,{children:`Good schemas also help the model call you correctly:`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`Describe every property, and use enums and bounds where they apply.`}),`
`,(0,n.jsxs)(r.li,{children:[`Mark a field `,(0,n.jsx)(r.code,{children:`required`}),` only when the call cannot work without it.`]}),`
`,(0,n.jsx)(r.li,{children:`Check permissions in the handler. A schema is not authorization.`}),`
`,(0,n.jsx)(r.li,{children:`Keep names stable once people depend on them.`}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`return-results-and-errors`,children:`Return results and errors`}),`
`,(0,n.jsxs)(r.p,{children:[`Return `,(0,n.jsx)(r.code,{children:`content`}),` from every call. Text is the most portable:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-js`,children:`return { content: [{ type: "text", text: "Created invoice INV-1042." }] };
`})}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`You return`}),(0,n.jsx)(r.th,{children:`Continuum does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Text content`}),(0,n.jsx)(r.td,{children:`Passes it to the model. Rendered as Markdown in the transcript.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Image content`}),(0,n.jsx)(r.td,{children:`Passes the image to the model.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Embedded resource content`}),(0,n.jsx)(r.td,{children:`Combines it with the text.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`structuredContent`})}),(0,n.jsx)(r.td,{children:`Keeps it, and adds it to the result as a JSON block unless your text already contains the same JSON.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:(0,n.jsx)(r.code,{children:`isError: true`})}),(0,n.jsx)(r.td,{children:`Marks the call as failed and shows your text to the model.`})]})]})]}),`
`,(0,n.jsxs)(r.p,{children:[`Use `,(0,n.jsx)(r.code,{children:`isError: true`}),` for failures the model can act on:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-js`,children:`return { content: [{ type: "text", text: "Customer C-17 does not exist." }], isError: true };
`})}),`
`,(0,n.jsx)(r.p,{children:`Keep protocol errors for real faults: an unavailable dependency or a bug. Do not put secrets or stack traces in either kind of error.`}),`
`,(0,n.jsx)(r.h2,{id:`handle-long-calls`,children:`Handle long calls`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Situation`}),(0,n.jsx)(r.th,{children:`What Continuum does`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A tool call runs long`}),(0,n.jsxs)(r.td,{children:[`Waits up to 10 minutes by default. Users can change this per server with `,(0,n.jsx)(r.code,{children:`timeout`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`You send progress notifications`}),(0,n.jsx)(r.td,{children:`Shows them as live updates on the tool call. Each one restarts the deadline, up to one hour in total.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`The user presses `,(0,n.jsx)(r.code,{children:`Esc`})]}),(0,n.jsxs)(r.td,{children:[`Sends `,(0,n.jsx)(r.code,{children:`notifications/cancelled`}),`. Stop the work.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Other requests, such as listing tools`}),(0,n.jsx)(r.td,{children:`Time out after 30 seconds.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`Send progress for anything that takes more than a few seconds.`}),`
`,(0,n.jsx)(r.h2,{id:`support-stateless-requests`,children:`Support stateless requests`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum speaks MCP revision `,(0,n.jsx)(r.code,{children:`2026-07-28`}),` and falls back to the `,(0,n.jsx)(r.code,{children:`initialize`}),` handshake of `,(0,n.jsx)(r.code,{children:`2025-11-25`}),` and earlier. It detects which one your server speaks and remembers it.`]}),`
`,(0,n.jsx)(r.p,{children:`The difference matters to your users:`}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Your server`}),(0,n.jsx)(r.th,{children:`How Continuum runs it`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Stateless, `,(0,n.jsx)(r.code,{children:`2026-07-28`})]}),(0,n.jsx)(r.td,{children:`One process, or one remote endpoint, serves every Continuum session with matching configuration. It starts on first use and stops when idle.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[`Needs the `,(0,n.jsx)(r.code,{children:`initialize`}),` handshake`]}),(0,n.jsx)(r.td,{children:`One process per Continuum session, for as long as that session runs.`})]})]})]}),`
`,(0,n.jsx)(r.p,{children:`A current SDK gives you the stateless revision. Do not keep per-connection state in memory if you can avoid it. A shared server can be stopped when idle and started again for the next call.`}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum caches your tool, prompt, and resource lists, so it can show them without starting your server. If the lists change, declare `,(0,n.jsx)(r.code,{children:`listChanged`}),` and send the matching `,(0,n.jsx)(r.code,{children:`notifications/tools/list_changed`}),`, `,(0,n.jsx)(r.code,{children:`notifications/prompts/list_changed`}),`, or `,(0,n.jsx)(r.code,{children:`notifications/resources/list_changed`}),`. Continuum then refreshes without a restart.`]}),`
`,(0,n.jsx)(r.h2,{id:`ask-the-user-for-input`,children:`Ask the user for input`}),`
`,(0,n.jsxs)(r.p,{children:[`A server on the `,(0,n.jsx)(r.code,{children:`2026-07-28`}),` revision can ask the user a question in the middle of a tool call, a prompt, or a resource read. Continuum shows your requested schema as a form. The user can submit it, decline it, or cancel it.`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsx)(r.li,{children:`Continuum supports form requests only. It does not support URL requests.`}),`
`,(0,n.jsx)(r.li,{children:`Continuum declares the capability only when a person is there to answer. In print mode and other headless runs, it does not. Check the request's capabilities before you ask, and have a fallback.`}),`
`,(0,n.jsx)(r.li,{children:`Use plain fields: strings, numbers, booleans, and choices. Give every required field a definition.`}),`
`]}),`
`,(0,n.jsxs)(r.p,{children:[`Continuum also answers `,(0,n.jsx)(r.code,{children:`roots/list`}),` with the session's project directory.`]}),`
`,(0,n.jsx)(r.h2,{id:`offer-prompts-and-resources`,children:`Offer prompts and resources`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Prompts`}),` become slash commands named `,(0,n.jsx)(r.code,{children:`/<server>:<prompt>`}),`. Declared arguments are filled from what the user types after the command.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.strong,{children:`Resources`}),` are listed in `,(0,n.jsx)(r.code,{children:`/mcp resources`}),`. When the user turns on `,(0,n.jsx)(r.code,{children:`mcp.notifications`}),`, Continuum subscribes to resource updates and adds them to the conversation.`]}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`run-over-http`,children:`Run over HTTP`}),`
`,(0,n.jsxs)(r.p,{children:[`A local stdio server suits one machine. For a hosted or shared service, serve Streamable HTTP and have users add it with `,(0,n.jsx)(r.code,{children:`"type": "http"`}),` and your URL.`]}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Authenticate every request. For OAuth, answer `,(0,n.jsx)(r.code,{children:`401`}),` with a standard `,(0,n.jsx)(r.code,{children:`WWW-Authenticate`}),` challenge so Continuum can find your authorization server. Users sign in with `,(0,n.jsx)(r.code,{children:`/mcp reauth <name>`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`If a tool needs more permission than the session has, return an error result with `,(0,n.jsx)(r.code,{children:`_meta["mcp/www_authenticate"]`}),`. Continuum reauthorizes and retries the call once.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Continuum sets its own `,(0,n.jsx)(r.code,{children:`MCP-Protocol-Version`}),` header. On the `,(0,n.jsx)(r.code,{children:`2026-07-28`}),` revision it also sends `,(0,n.jsx)(r.code,{children:`Mcp-Method`}),` and `,(0,n.jsx)(r.code,{children:`Mcp-Name`}),`.`]}),`
`,(0,n.jsx)(r.li,{children:`New servers should not use the older HTTP+SSE transport. Continuum supports it only for existing servers.`}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`local-server-details`,children:`Local server details`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Continuum starts a stdio server in the project directory unless the user sets `,(0,n.jsx)(r.code,{children:`cwd`}),`. Relative paths in your arguments resolve from there.`]}),`
`,(0,n.jsx)(r.li,{children:`Write one JSON-RPC message per line on stdout. Send logs to stderr.`}),`
`,(0,n.jsx)(r.li,{children:`When your process exits or fails to start, Continuum shows the last part of stderr in the error. Print a clear message there before you exit.`}),`
`,(0,n.jsxs)(r.li,{children:[`On shutdown, Continuum closes stdin, then sends `,(0,n.jsx)(r.code,{children:`SIGTERM`}),`, then `,(0,n.jsx)(r.code,{children:`SIGKILL`}),`. Exit when stdin closes.`]}),`
`,(0,n.jsx)(r.li,{children:`Accept both numeric and string request IDs. Continuum sends numbers by default.`}),`
`]}),`
`,(0,n.jsx)(r.h2,{id:`ship-it`,children:`Ship it`}),`
`,(0,n.jsx)(r.p,{children:`Give users one command to run:`}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-text`,children:`/mcp add hello -- npx -y @you/hello-mcp
`})}),`
`,(0,n.jsxs)(r.p,{children:[`Or commit the definition to the repository as `,(0,n.jsx)(r.code,{children:`.continuum/mcp.json`}),`, so everyone on the project gets the server:`]}),`
`,(0,n.jsx)(r.pre,{children:(0,n.jsx)(r.code,{className:`language-json`,children:`{
  "mcpServers": {
    "hello": {
      "command": "npx",
      "args": ["-y", "@you/hello-mcp"]
    }
  }
}
`})}),`
`,(0,n.jsxs)(r.p,{children:[`To bundle the server with skills and commands, put a `,(0,n.jsx)(r.code,{children:`.mcp.json`}),` in a `,(0,n.jsx)(r.a,{href:`/docs/extension-authoring#package-an-extension-as-a-plugin`,children:`plugin`}),`.`]}),`
`,(0,n.jsx)(r.h2,{id:`debug-a-server`,children:`Debug a server`}),`
`,(0,n.jsxs)(r.ol,{children:[`
`,(0,n.jsxs)(r.li,{children:[`Run it without Continuum. The MCP Inspector lists and calls your tools: `,(0,n.jsx)(r.code,{children:`npx @modelcontextprotocol/inspector node ./mcp/hello.mjs`}),`.`]}),`
`,(0,n.jsxs)(r.li,{children:[`Run `,(0,n.jsx)(r.code,{children:`/mcp test hello`}),` to check that Continuum can connect and list tools.`]}),`
`,(0,n.jsx)(r.li,{children:`Ask Continuum to do the work, and read the tool result in the transcript.`}),`
`,(0,n.jsxs)(r.li,{children:[`Run `,(0,n.jsx)(r.code,{children:`/mcp reconnect hello`}),` after each code change, and `,(0,n.jsx)(r.code,{children:`/mcp reload`}),` after a config change.`]}),`
`]}),`
`,(0,n.jsxs)(r.table,{children:[(0,n.jsx)(r.thead,{children:(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.th,{children:`Symptom`}),(0,n.jsx)(r.th,{children:`Check`})]})}),(0,n.jsxs)(r.tbody,{children:[(0,n.jsxs)(r.tr,{children:[(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`ENOENT`}),`, or the command is not found`]}),(0,n.jsxs)(r.td,{children:[`The `,(0,n.jsx)(r.code,{children:`command`}),`, the path in `,(0,n.jsx)(r.code,{children:`args`}),`, and `,(0,n.jsx)(r.code,{children:`cwd`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The test hangs or times out`}),(0,n.jsx)(r.td,{children:`The server must answer the first request. Look at what it prints to stderr.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The server disconnects at once`}),(0,n.jsx)(r.td,{children:`It crashed on start. The error includes its last stderr output.`})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The test passes but a real call fails`}),(0,n.jsxs)(r.td,{children:[(0,n.jsx)(r.code,{children:`/mcp test`}),` does not call tools. Reproduce the call in the Inspector.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`A tool is missing`}),(0,n.jsxs)(r.td,{children:[`Two names normalize to the same string, or another server definition with the same name wins. Run `,(0,n.jsx)(r.code,{children:`/mcp list`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`New tools do not appear`}),(0,n.jsxs)(r.td,{children:[`Run `,(0,n.jsx)(r.code,{children:`/mcp reconnect <name>`}),`, or send `,(0,n.jsx)(r.code,{children:`notifications/tools/list_changed`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`The server returns 401 or 403`}),(0,n.jsxs)(r.td,{children:[`Check the token or run `,(0,n.jsx)(r.code,{children:`/mcp reauth <name>`}),`.`]})]}),(0,n.jsxs)(r.tr,{children:[(0,n.jsx)(r.td,{children:`Your question never reaches the user`}),(0,n.jsx)(r.td,{children:`The session has no form UI, or the server is on an older revision.`})]})]})]}),`
`,(0,n.jsx)(r.h2,{id:`related`,children:`Related`}),`
`,(0,n.jsxs)(r.ul,{children:[`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/mcp`,children:`MCP servers`}),`: how users add, authenticate, and manage your server.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/extension-authoring`,children:`Authoring extensions`}),`: write an in-process tool instead, or package your server in a plugin.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`/docs/approvals`,children:`Tool approvals`}),`: how users control when your tools run.`]}),`
`,(0,n.jsxs)(r.li,{children:[(0,n.jsx)(r.a,{href:`https://modelcontextprotocol.io/specification/2026-07-28`,children:`MCP specification`}),`: the protocol your server implements.`]}),`
`]})]})}function a(e={}){let{wrapper:r}={...t(),...e.components};return r?(0,n.jsx)(r,{...e,children:(0,n.jsx)(i,{...e})}):i(e)}export{a as default,r as meta};