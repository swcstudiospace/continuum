// External identifiers and wire protocols around the rename: names other programs and services read.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	// TSP: Tern styles by the upstream program name, so frames carry it. Translated where every frame is encoded.
	{
		path: "packages/tui/src/native/apc.ts",
		find: "/**\n * Encode one message, chunked to `limit` body bytes.",
		replace:
			'/** A role, builtin image or program name under its JSON key. Quotes inside user text are escaped, so it never matches there. */\nconst WIRE_NAMES = /"(role":"|builtin":"|app":")continuum(?=[."])/g;\n\n/** A role selector inside a stylesheet frame, where CSS quotes are JSON-escaped or single. */\nconst WIRE_SELECTORS = /(data-role[~^|$*]?=(?:\\\\"|\'))continuum(?=[.\'\\\\])/g;\n\n/**\n * Encode one message, chunked to `limit` body bytes.',
	},
	{
		path: "packages/tui/src/native/apc.ts",
		find: "\t// Every UTF-16 unit is at most 3 UTF-8 bytes: short bodies skip the byte count.\n",
		replace:
			'\t// Tern is not ours and knows these names as upstream spells them. `replace` returns `body` itself when nothing matches.\n\tif (verb === "o" || verb === "f" || verb === "q") body = body.replace(WIRE_NAMES, \'"$1omp\'); // rename:keep\n\telse if (verb === "s") body = body.replace(WIRE_SELECTORS, "$1omp"); // rename:keep\n\t// Every UTF-16 unit is at most 3 UTF-8 bytes: short bodies skip the byte count.\n',
	},
	{
		path: "packages/tui/test/native/apc.test.ts",
		find: '\t\t\tapp: "omp",\n',
		replace: '\t\t\tapp: "omp", // rename:keep\n',
	},
	{
		path: "packages/tui/test/native/fake-tern.ts",
		find: "\t#receive(message: Received): void {\n",
		replace:
			'\t#receive(wire: Received): void {\n\t\t// Frames carry the names Tern knows; tests read the program\'s own.\n\t\tconst message = { ...wire, body: wire.body.replace(/"(role":"|builtin":"|app":")omp(?=[."])/g, \'"$1continuum\').replace(/(data-role[~^|$*]?=(?:\\\\"|\'))omp(?=[.\'\\\\])/g, "$1continuum") }; // rename:keep\n',
	},
	// ACP: extension methods are `_continuum/`; clients written for `_omp/` keep working.
	{
		path: "packages/coding-agent/src/modes/acp/acp-agent.ts",
		find: "\tasync extMethod(method: string, params: { [key: string]: unknown }): Promise<{ [key: string]: unknown }> {\n",
		replace:
			'\tasync extMethod(method: string, params: { [key: string]: unknown }): Promise<{ [key: string]: unknown }> {\n\t\tif (method.startsWith("_omp/")) method = `_continuum/${method.slice("_omp/".length)}`; // rename:keep\n',
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: '\t\texpect(typeof result.total).toBe("number");\n\t\tawait expect(harness.agent.extMethod("omp/sessions/listAll"',
		replace:
			'\t\texpect(typeof result.total).toBe("number");\n\t\tconst legacy = await harness.agent.extMethod("_omp/sessions/listAll", { limit: 2 }); // rename:keep\n\t\texpect(legacy.total).toBe(result.total);\n\t\tawait expect(harness.agent.extMethod("omp/sessions/listAll"',
	},
	// User-Agent: `continuum/<version>` everywhere except Google plan and Stencil requests.
	{
		path: "packages/utils/src/dirs.ts",
		find: "export const USER_AGENT = `omp/${VERSION}`;\n",
		replace:
			"export const USER_AGENT = `omp/${VERSION}`;\n\n/** Google attributes plan traffic, and Stencil its requests, by upstream's name. */\nexport const PARTNER_USER_AGENT = `omp/${VERSION}`; // rename:keep\n",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: '/**\n * omp\'s identity with its platform in release-asset naming, `omp/<version> (<os>-<arch>)`\n * (e.g. "omp/17.2.12 (darwin-arm64)", "omp/17.2.12 (windows-x64)").\n */\nexport const CLIENT_IDENTITY = `${USER_AGENT}',
		replace:
			"/**\n * The client Stencil sees: {@link PARTNER_USER_AGENT} with its platform in release-asset naming,\n * `<name>/<version> (<os>-<arch>)`.\n */\nexport const CLIENT_IDENTITY = `${PARTNER_USER_AGENT}",
	},
	{
		path: "packages/ai/src/providers/google-interactions.ts",
		find: '\tUSER_AGENT,\n} from "@oh-my-pi/pi-utils";',
		replace: '\tPARTNER_USER_AGENT,\n} from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/ai/src/providers/google-interactions.ts",
		find: '"User-Agent": USER_AGENT,',
		replace: '"User-Agent": PARTNER_USER_AGENT,',
	},
	{
		path: "packages/ai/test/google-interactions.test.ts",
		find: '\t\texpect(captured.headers[0]!.get("user-agent")).toMatch(/^omp\\//);\n',
		replace: '\t\texpect(captured.headers[0]!.get("user-agent")).toMatch(/^omp\\//); // rename:keep\n',
	},
	{
		path: "packages/ai/test/google-interactions.test.ts",
		find: '\t\texpect(captured.headers[0]!.get("user-agent")).toMatch(/^omp\\/\\d/);\n',
		replace: '\t\texpect(captured.headers[0]!.get("user-agent")).toMatch(/^omp\\/\\d/); // rename:keep\n',
	},
	{
		path: "packages/coding-agent/src/web/search/providers/gemini.ts",
		find: "readSseJsonOrText, USER_AGENT, wrapFetchForExtraCa",
		replace: "readSseJsonOrText, PARTNER_USER_AGENT, wrapFetchForExtraCa",
	},
	{
		path: "packages/coding-agent/src/web/search/providers/gemini.ts",
		find: '"User-Agent": USER_AGENT,',
		replace: '"User-Agent": PARTNER_USER_AGENT,',
	},
	{
		path: "packages/coding-agent/test/tools/web-search-gemini.test.ts",
		find: 'import { USER_AGENT } from "@oh-my-pi/pi-utils";',
		replace: 'import { PARTNER_USER_AGENT } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/test/tools/web-search-gemini.test.ts",
		find: 'expect(headers.get("user-agent")).toBe(USER_AGENT);',
		replace: 'expect(headers.get("user-agent")).toBe(PARTNER_USER_AGENT);',
	},
	{
		path: "packages/ai/src/providers/inference-headers.ts",
		find: "import { APP_TITLE, APP_URL, CLIENT_IDENTITY, USER_AGENT }",
		replace: "import { APP_TITLE, APP_URL, CLIENT_IDENTITY, PARTNER_USER_AGENT, USER_AGENT }",
	},
	{
		path: "packages/ai/src/providers/inference-headers.ts",
		find: "\t\tsetHeaderIfAbsent(headers, STENCIL_CLIENT_HEADER, CLIENT_IDENTITY);\n",
		replace:
			'\t\tsetHeaderIfAbsent(headers, STENCIL_CLIENT_HEADER, CLIENT_IDENTITY);\n\t\tsetHeaderIfAbsent(headers, "User-Agent", PARTNER_USER_AGENT);\n',
	},
	{
		path: "packages/ai/src/usage/stencil.ts",
		find: 'import { CLIENT_IDENTITY } from "@oh-my-pi/pi-utils";',
		replace: 'import { CLIENT_IDENTITY, PARTNER_USER_AGENT } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/ai/src/usage/stencil.ts",
		find: "\t\t\t\t[STENCIL_CLIENT_HEADER]: CLIENT_IDENTITY,\n",
		replace: '\t\t\t\t"User-Agent": PARTNER_USER_AGENT,\n\t\t\t\t[STENCIL_CLIENT_HEADER]: CLIENT_IDENTITY,\n',
	},
	{
		path: "packages/ai/src/usage/stencil-reset.ts",
		find: 'import { CLIENT_IDENTITY } from "@oh-my-pi/pi-utils";',
		replace: 'import { CLIENT_IDENTITY, PARTNER_USER_AGENT } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/ai/src/usage/stencil-reset.ts",
		find: "\t\t[STENCIL_CLIENT_HEADER]: CLIENT_IDENTITY,\n",
		replace: '\t\t"User-Agent": PARTNER_USER_AGENT,\n\t\t[STENCIL_CLIENT_HEADER]: CLIENT_IDENTITY,\n',
	},
	{
		path: "packages/ai/src/auth-gateway/routes/spotlight.ts",
		find: "import { CLIENT_IDENTITY, logger, USER_AGENT }",
		replace: "import { CLIENT_IDENTITY, logger, PARTNER_USER_AGENT }",
	},
	{
		path: "packages/ai/src/auth-gateway/routes/spotlight.ts",
		find: '"user-agent": USER_AGENT,',
		replace: '"user-agent": PARTNER_USER_AGENT,',
	},
	{
		path: "packages/coding-agent/src/spotlight/client.ts",
		find: "import { CLIENT_IDENTITY, isRecord, logger, USER_AGENT,",
		replace: "import { CLIENT_IDENTITY, isRecord, logger, PARTNER_USER_AGENT,",
	},
	{
		path: "packages/coding-agent/src/spotlight/client.ts",
		find: '"user-agent": USER_AGENT,',
		replace: '"user-agent": PARTNER_USER_AGENT,',
	},
	{
		path: "packages/coding-agent/src/live/transport.ts",
		find: "import { $env, CLIENT_IDENTITY, isRecord, logger, toError, USER_AGENT }",
		replace: "import { $env, CLIENT_IDENTITY, isRecord, logger, toError, PARTNER_USER_AGENT }",
	},
	{
		path: "packages/coding-agent/src/live/transport.ts",
		find: '\t\t"User-Agent": USER_AGENT,\n\t\t[STENCIL_CLIENT_HEADER]',
		replace: '\t\t"User-Agent": PARTNER_USER_AGENT,\n\t\t[STENCIL_CLIENT_HEADER]',
	},
	{
		path: "packages/coding-agent/src/web/search/providers/parallel.ts",
		find: "import { CLIENT_IDENTITY, errorMessage, isRecord, logger, USER_AGENT }",
		replace: "import { CLIENT_IDENTITY, PARTNER_USER_AGENT, errorMessage, isRecord, logger, USER_AGENT }",
	},
	{
		path: "packages/coding-agent/src/web/search/providers/parallel.ts",
		find: '\t\t\t"User-Agent": USER_AGENT,\n\t\t\t[STENCIL_CLIENT_HEADER]',
		replace: '\t\t\t"User-Agent": PARTNER_USER_AGENT,\n\t\t\t[STENCIL_CLIENT_HEADER]',
	},
	{
		path: "packages/ai/src/images/shared.ts",
		find: "parseImageMetadata, USER_AGENT }",
		replace: "parseImageMetadata, PARTNER_USER_AGENT, USER_AGENT }",
	},
	{
		path: "packages/ai/src/images/shared.ts",
		find: '\t\t\t\t\t"Content-Type": "application/json",\n\t\t\t\t\t"User-Agent": USER_AGENT,\n',
		replace:
			'\t\t\t\t\t"Content-Type": "application/json",\n\t\t\t\t\t"User-Agent": options.model.provider === STENCIL_PROVIDER ? PARTNER_USER_AGENT : USER_AGENT,\n',
	},
	{
		path: "packages/ai/src/images/shared.ts",
		find: 'Authorization: `Bearer ${key}`,\n\t\t\t\t\t"User-Agent": USER_AGENT,\n',
		replace:
			'Authorization: `Bearer ${key}`,\n\t\t\t\t\t"User-Agent": options.model.provider === STENCIL_PROVIDER ? PARTNER_USER_AGENT : USER_AGENT,\n',
	},
	{
		path: "packages/ai/src/judgment/native.ts",
		find: "parseImageMetadata, tryParseJson }",
		replace: "parseImageMetadata, PARTNER_USER_AGENT, tryParseJson }",
	},
	{
		path: "packages/ai/src/judgment/native.ts",
		find: "import { withInferenceUserAgent }",
		replace: "import { setHeaderIfAbsent, withInferenceUserAgent }",
	},
	{
		path: "packages/ai/src/judgment/native.ts",
		find: '\t\tif (this.provider === "github-copilot") applyCopilotIdentity(headers, requestHeaders);\n',
		replace:
			'\t\tif (this.provider === "github-copilot") applyCopilotIdentity(headers, requestHeaders);\n\t\tif (this.provider === "stencil") setHeaderIfAbsent(headers, "User-Agent", PARTNER_USER_AGENT);\n',
	},
	{
		path: "packages/ai/src/registry/engine/common.ts",
		find: 'import { $env, isRecord } from "@oh-my-pi/pi-utils";',
		replace: 'import { $env, isRecord, PARTNER_USER_AGENT } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/ai/src/registry/engine/common.ts",
		find: "/** Far-future epoch ms: credentials that never expire",
		replace:
			'/** Sign-in and refresh requests to Stencil carry the name it knows. */\nfunction providerHeaders(provider: string): Record<string, string> | undefined {\n\treturn provider === "stencil" ? { "User-Agent": PARTNER_USER_AGENT } : undefined;\n}\n\n/** Far-future epoch ms: credentials that never expire',
	},
	{
		path: "packages/ai/src/registry/engine/common.ts",
		find: "\t\t...context.headers,\n\t\t...templateMap(request.headers, vars),\n",
		replace:
			"\t\t...providerHeaders(context.provider),\n\t\t...context.headers,\n\t\t...templateMap(request.headers, vars),\n",
	},
	{
		path: "packages/ai/src/registry/engine/common.ts",
		find: "headers: { ...context.headers, Authorization: `Bearer ${credentials.access}` },",
		replace:
			"headers: { ...providerHeaders(context.provider), ...context.headers, Authorization: `Bearer ${credentials.access}` },",
	},
	{
		path: "packages/catalog/src/provider-models/stencil.ts",
		find: 'import { normalizeStencilCloudOrigin, STENCIL_PROVIDER, stencilModelBaseUrl } from "../wire/stencil-cloud";',
		replace:
			'import { PARTNER_USER_AGENT } from "@oh-my-pi/pi-utils";\nimport { normalizeStencilCloudOrigin, STENCIL_PROVIDER, stencilModelBaseUrl } from "../wire/stencil-cloud";',
	},
	{
		path: "packages/catalog/src/provider-models/stencil.ts",
		find: "\t\t\t\tapiKey: config?.apiKey,\n\t\t\t\tfetch: config?.fetch,\n",
		replace:
			'\t\t\t\tapiKey: config?.apiKey,\n\t\t\t\tfetch: config?.fetch,\n\t\t\t\theaders: { "User-Agent": PARTNER_USER_AGENT },\n',
	},
	// Generated rules.json is one line and cannot carry a keep marker: escape Stencil's client id (JSON reads it unchanged).
	{
		path: "packages/catalog/src/compat/rules.json",
		find: '"clientId":{"value":"omp","env":["STENCIL_CLIENT_ID"]}',
		replace: '"clientId":{"value":"\\u006fmp","env":["STENCIL_CLIENT_ID"]}',
	},
	// Error texts name the Stencil build product.
	{
		path: "packages/coding-agent/test/cli/build-service.test.ts",
		find: '\t\t).rejects.toThrow("No omp stable build for macos-arm64 is published");\n',
		replace: '\t\t).rejects.toThrow("No omp stable build for macos-arm64 is published"); // rename:keep\n',
	},
	{
		path: "packages/coding-agent/test/cli/build-service.test.ts",
		find: '\t\t).rejects.toThrow("Refusing omp 99.99.99");\n',
		replace: '\t\t).rejects.toThrow("Refusing omp 99.99.99"); // rename:keep\n',
	},
	{
		path: "packages/coding-agent/test/cli/build-service.test.ts",
		find: '\t\t\t"not omp",\n',
		replace: '\t\t\t"not omp", // rename:keep\n',
	},
	// Release binaries keep their `omp-<platform>` names, which a renamed `omp-*` glob would miss. The directory holds only them.
	{
		path: ".github/workflows/ci.yml",
		find: "packages/coding-agent/binaries/omp-* \\\n",
		replace: "packages/coding-agent/binaries/* \\\n",
	},
	{
		path: ".github/workflows/ci.yml",
		find: "files: |\n                 packages/coding-agent/binaries/omp-*\n",
		replace: "files: |\n                 packages/coding-agent/binaries/*\n",
	},
	{
		path: ".github/workflows/ci.yml",
		find: 'release-tag }}" packages/coding-agent/binaries/omp-*\n',
		replace: 'release-tag }}" packages/coding-agent/binaries/*\n',
	},
	// Upstream or pre-rename programs stay recognized beside ours: the rules would otherwise name ours twice.
	{
		path: "crates/shell/src/host/urls.rs",
		find: "/// Whether `argv` runs `continuum` (or upstream `omp`): as the program, or as\n/// the command a wrapper (`nice continuum …`, `npx omp …`) is given ahead of\n",
		replace:
			"/// Whether `argv` runs `continuum` (or the upstream program): as the program, or\n/// as the command a wrapper (`nice continuum …`, `npx continuum …`) is given ahead of\n",
	},
	{
		path: "crates/shell/src/host/urls.rs",
		find: "/// Whether `word` names the `continuum` or `omp` program, by any path.\n",
		replace: "/// Whether `word` names the `continuum` or upstream program, by any path.\n",
	},
	{
		path: "crates/shell/src/host/urls.rs",
		find: '\t\t|| name == b"omp"\n\t\t|| (cfg!(windows)\n\t\t\t&& (name.eq_ignore_ascii_case(b"continuum.exe") || name.eq_ignore_ascii_case(b"omp.exe")))',
		replace:
			'\t\t|| name == b"omp" // rename:keep\n\t\t|| (cfg!(windows)\n\t\t\t&& (name.eq_ignore_ascii_case(b"continuum.exe") || name.eq_ignore_ascii_case(b"omp.exe"))) // rename:keep',
	},
	{
		path: "crates/shell/tests/vfs.rs",
		find: "/// `continuum` (like upstream `omp`) resolves",
		replace: "/// `continuum` (like the upstream program) resolves",
	},
	{
		path: "crates/shell/tests/vfs.rs",
		find: '\tomp_shell::testkit::program::write(&bin.path().join("omp"), program, 0o755);\n',
		replace:
			'\tlet upstream = bin.path().join("omp"); // rename:keep\n\tomp_shell::testkit::program::write(&upstream, program, 0o755);\n',
	},
	{
		path: "crates/shell/tests/vfs.rs",
		find: '@virtual://docs/a.txt; omp read virtual://docs",\n\t\tbin = bin.path().display(),\n',
		replace:
			'@virtual://docs/a.txt; {upstream} read virtual://docs",\n\t\tbin = bin.path().display(),\n\t\tupstream = "omp", // rename:keep\n',
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: "/** `omp` images are kept so an upstream or pre-rename dashboard is still recognized. */\n",
		replace:
			"/** `omp` images are kept so an upstream or pre-rename dashboard is still recognized. */ // rename:keep\n",
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: '\tomp: true,\n\t"omp-stats": true,\n',
		replace: '\tomp: true, // rename:keep\n\t"omp-stats": true, // rename:keep\n',
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: '\t\tnormalizedImage === "omp-stats" ||\n',
		replace: '\t\tnormalizedImage === "omp-stats" || // rename:keep\n',
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: "\t\t/(?:^|[/\"'\\s])(?:continuum|omp)-stats(?:\\.exe)?(?:[\"'\\s]|$)/.test(normalizedCommand) ||\n",
		replace:
			"\t\t/(?:^|[/\"'\\s])(?:continuum|omp)-stats(?:\\.exe)?(?:[\"'\\s]|$)/.test(normalizedCommand) || // rename:keep\n",
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: '\t\t((normalizedImage === "continuum" || normalizedImage === "omp") &&\n',
		replace: '\t\t((normalizedImage === "continuum" || normalizedImage === "omp") && // rename:keep\n',
	},
	{
		path: "packages/stats/src/port-conflict.ts",
		find: "\t\t/(?:^|\\/)(?:continuum|omp)(?:\\.exe)?[\"'\\s]+stats(?:[\"'\\s]|$)/.test(normalizedCommand);\n",
		replace:
			"\t\t/(?:^|\\/)(?:continuum|omp)(?:\\.exe)?[\"'\\s]+stats(?:[\"'\\s]|$)/.test(normalizedCommand); // rename:keep\n",
	},
];

export const newFiles: { path: string; content: string }[] = [
	{
		path: "packages/tui/test/native/tsp-wire-names.test.ts",
		content:
			'// Tern is not ours: it styles by the upstream program name, which only the wire carries.\nimport { describe, expect, it } from "bun:test";\nimport { encodeHelloQuery, encodeTsp, parseTspApc } from "@swcstudio/continuum-tui/native/apc";\n\ndescribe("TSP wire names", () => {\n\tit("sends the names Tern knows for roles, the builtin image and the app, leaving user text alone", () => {\n\t\tconst text = \'see continuum.md, "role":"continuum.x"\';\n\t\tconst body = JSON.stringify({ role: "continuum.session", builtin: "continuum", text });\n\t\texpect(JSON.parse(parseTspApc(encodeTsp("f", body))!.body)).toEqual({ role: "omp.session", builtin: "omp", text });\n\t\texpect(JSON.parse(parseTspApc(encodeHelloQuery())!.body).app).toBe("omp");\n\t});\n\n\tit("sends stylesheet role selectors under the names Tern styles, leaving other CSS text alone", () => {\n\t\tconst css = `[data-role="continuum.a"] > [data-role^=\'continuum.b\'] { content: "continuum.md" }`;\n\t\tconst sent = parseTspApc(encodeTsp("s", JSON.stringify({ css })))!.body;\n\t\texpect(JSON.parse(sent).css).toBe(`[data-role="omp.a"] > [data-role^=\'omp.b\'] { content: "continuum.md" }`);\n\t});\n});\n',
	},
];
