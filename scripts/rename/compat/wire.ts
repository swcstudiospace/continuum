// Names that processes, hosts and clients of the other spelling exchange: see each group.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	// An old daemon re-execs into the new CLI.
	{
		path: "packages/coding-agent/src/cli.ts",
		find: "export async function runCli(argv: string[]): Promise<void> {\n",
		replace:
			'export async function runCli(argv: string[]): Promise<void> {\n\t// A daemon of a release before the rename re-execs into this build with its own selector spelling.\n\tif (argv[0]?.startsWith("__omp_worker_")) argv = [argv[0].replace("__omp_worker_", "__continuum_worker_"), ...argv.slice(1)]; // rename:keep\n',
	},
	{
		path: "packages/coding-agent/test/worker-selector.test.ts",
		find: '\tit("leaves normal root flags untouched", async () => {\n',
		replace:
			'\t// An older daemon re-execs into this build with the selector spelling it was built with.\n\tit("dispatches a pre-rename selector as a worker, not as a prompt", async () => {\n\t\tconst stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);\n\n\t\tawait runCli(["__omp_worker_does_not_exist"]); // rename:keep\n\n\t\texpect(process.exitCode).toBe(1);\n\t\texpect(stderr).toHaveBeenCalledWith("Error: unknown worker selector: __continuum_worker_does_not_exist\\n");\n\t});\n\n\tit("leaves normal root flags untouched", async () => {\n',
	},
	// Tern reads this user variable.
	{
		path: "packages/coding-agent/src/utils/title-generator.ts",
		find: 'const TERN_SESSION_FILE_VAR = "omp_session_file";\n',
		replace: 'const TERN_SESSION_FILE_VAR = "omp_session_file"; // rename:keep\n',
	},
	// IPC endpoint and lock names: processes of either spelling must keep meeting on them.
	{
		path: "crates/natives/src/ipc/endpoint.rs",
		find: '\tformat!("/tmp/omp-{euid}")\n',
		replace: '\tformat!("/tmp/omp-{euid}") // rename:keep\n',
	},
	{
		path: "crates/natives/src/ipc/endpoint.rs",
		find: '\tformat!(r"\\\\.\\pipe\\omp-{}-{}", sanitize_stem(name), hash16(dir.to_lowercase().as_bytes()))\n',
		replace:
			'\tformat!(r"\\\\.\\pipe\\omp-{}-{}", sanitize_stem(name), hash16(dir.to_lowercase().as_bytes())) // rename:keep\n',
	},
	{
		path: "crates/natives/src/ipc/endpoint.rs",
		find: '\t\tassert_eq!(relocated, format!("/tmp/omp-501/{}.sock", hash16(&key)));\n',
		replace: '\t\tassert_eq!(relocated, format!("/tmp/omp-501/{}.sock", hash16(&key))); // rename:keep\n',
	},
	{
		path: "crates/natives/src/ipc/endpoint.rs",
		find: '\t\tassert_eq!(name, format!(r"\\\\.\\pipe\\omp-my_sock-{}", hash16(br"c:\\users\\me\\proj")));\n',
		replace:
			'\t\tassert_eq!(name, format!(r"\\\\.\\pipe\\omp-my_sock-{}", hash16(br"c:\\users\\me\\proj"))); // rename:keep\n',
	},
	{
		path: "crates/natives/src/file_lock/mod.rs",
		find: '\tformat!("omp-file-lock-{high:016x}{low:016x}")\n',
		replace: '\tformat!("omp-file-lock-{high:016x}{low:016x}") // rename:keep\n',
	},
	{
		path: "crates/natives/src/ipc/mod.rs",
		find: "/// on macOS/BSD, 108 on Linux, including NUL), `/tmp/omp-<euid>/<hash16>.sock`.\n",
		replace: "/// on macOS/BSD, 108 on Linux, including NUL), `/tmp/omp-<euid>/<hash16>.sock`. // rename:keep\n",
	},
	{
		path: "crates/natives/src/ipc/mod.rs",
		find: "/// Windows: `\\\\.\\pipe\\omp-<stem>-<hash16(lowercase(resolve(dir)))>`.\n",
		replace: "/// Windows: `\\\\.\\pipe\\omp-<stem>-<hash16(lowercase(resolve(dir)))>`. // rename:keep\n",
	},
	{
		path: "packages/natives/native/index.d.ts",
		find: " * on macOS/BSD, 108 on Linux, including NUL), `/tmp/omp-<euid>/<hash16>.sock`.\n",
		replace: " * on macOS/BSD, 108 on Linux, including NUL), `/tmp/omp-<euid>/<hash16>.sock`. // rename:keep\n",
	},
	{
		path: "packages/natives/native/index.d.ts",
		find: " * Windows: `\\\\.\\pipe\\omp-<stem>-<hash16(lowercase(resolve(dir)))>`.\n",
		replace: " * Windows: `\\\\.\\pipe\\omp-<stem>-<hash16(lowercase(resolve(dir)))>`. // rename:keep\n",
	},
	{
		path: "packages/natives/test/ipc.test.ts",
		find: "\t\texpect(endpoint).toMatch(new RegExp(`^/tmp/omp-${process.getuid!()}/[0-9a-f]{16}\\\\.sock$`));\n",
		replace:
			"\t\texpect(endpoint).toMatch(new RegExp(`^/tmp/omp-${process.getuid!()}/[0-9a-f]{16}\\\\.sock$`)); // rename:keep\n",
	},
	{
		path: "packages/coding-agent/src/disasm/supervisor.ts",
		find: "\t\t// `ipcEndpoint` may fall back to `/tmp/omp-<euid>/` when the state dir is too long for `sun_path`.\n",
		replace:
			"\t\t// `ipcEndpoint` may fall back to `/tmp/omp-<euid>/` when the state dir is too long for `sun_path`. // rename:keep\n",
	},
	{
		path: "packages/coding-agent/src/collab/registry.ts",
		find: "\t\t// derives (under the shared `/tmp/omp-<euid>/`, never another socket there).\n",
		replace: "\t\t// derives (under the shared `/tmp/omp-<euid>/`, never another socket there). // rename:keep\n",
	},
	// The module wire methods are renamed, so peers of the other spelling must not share a module.
	{
		path: "packages/coding-agent/src/mcp/host/contract.ts",
		find: "export const MCP_MODULE_VERSION = 1;\n",
		replace: "export const MCP_MODULE_VERSION = 2;\n",
	},
	{
		path: "packages/coding-agent/src/lsp/mux/protocol.ts",
		find: "export const LSP_MODULE_VERSION = 1;\n",
		replace: "export const LSP_MODULE_VERSION = 2;\n",
	},
	// ACP notifications go out under both names.
	{
		path: "packages/coding-agent/src/modes/acp/acp-agent.ts",
		find: "\t#deliverLifetimeNotification(record: ManagedSessionRecord, notification: AcpLifetimeNotification): void {\n\t\tthis.#trackLifetimeDelivery(\n\t\t\trecord,\n\t\t\tnotification.method,\n\t\t\tthis.#connection.extNotification(notification.method, notification.params),\n\t\t);\n\t}\n",
		replace:
			'\t#deliverLifetimeNotification(record: ManagedSessionRecord, notification: AcpLifetimeNotification): void {\n\t\tconst { method, params } = notification;\n\t\t// Sent under both names: a client written for the upstream one would otherwise lose these silently.\n\t\tconst legacy = method.replace("_continuum/", "_omp/"); // rename:keep\n\t\tthis.#trackLifetimeDelivery(record, method, this.#connection.extNotification(method, params));\n\t\tthis.#trackLifetimeDelivery(record, legacy, this.#connection.extNotification(legacy, params));\n\t}\n',
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: "\textNotifications: Array<{ method: string; params: Record<string, unknown> }>;\n",
		replace:
			"\textNotifications: Array<{ method: string; params: Record<string, unknown> }>;\n\t/** The same notifications under their upstream method names. */\n\tlegacyExtNotifications: Array<{ method: string; params: Record<string, unknown> }>;\n",
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: '\tconst extNotifications: AgentHarness["extNotifications"] = [];\n',
		replace:
			'\tconst extNotifications: AgentHarness["extNotifications"] = [];\n\tconst legacyExtNotifications: AgentHarness["legacyExtNotifications"] = [];\n',
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: "\t\t\textNotifications.push({ method, params });\n",
		replace:
			'\t\t\t(method.startsWith("_omp/") ? legacyExtNotifications : extNotifications).push({ method, params }); // rename:keep\n',
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: "\t\textNotifications,\n\t\tabortController,\n",
		replace: "\t\textNotifications,\n\t\tlegacyExtNotifications,\n\t\tabortController,\n",
	},
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: '\t\t\t\tparams: expect.objectContaining({ sessionId, action: "context-full", aborted: false, willRetry: true }),\n\t\t\t},\n\t\t]);\n',
		replace:
			'\t\t\t\tparams: expect.objectContaining({ sessionId, action: "context-full", aborted: false, willRetry: true }),\n\t\t\t},\n\t\t]);\n\t\texpect(harness.legacyExtNotifications).toEqual(\n\t\t\tharness.extNotifications.map(n => ({ ...n, method: n.method.replace("_continuum/", "_omp/") })), // rename:keep\n\t\t);\n',
	},
	// OAuth callback registrations left by pre-rename builds stay recoverable.
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: 'const APP_PREFIX: &str = "omp OAuth Callback ";\n',
		replace:
			'const APP_PREFIX: &str = "omp OAuth Callback ";\n/// Identity of the callback applications that pre-rename builds registered.\nconst LEGACY_BUNDLE_PREFIX: &str = "dev.omp.oauth-callback."; // rename:keep\nconst LEGACY_APP_PREFIX: &str = "omp OAuth Callback "; // rename:keep\n',
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: 'fn expected_bundle_id(context: &Context) -> String {\n\tformat!("{BUNDLE_PREFIX}{}", context.id)\n}\n',
		replace:
			'fn expected_bundle_id(context: &Context) -> String {\n\tformat!("{BUNDLE_PREFIX}{}", context.id)\n}\n\n/// Whether `bundle_id` names a callback application of this or a pre-rename build.\nfn is_callback_bundle(bundle_id: &str) -> bool {\n\tbundle_id.starts_with(BUNDLE_PREFIX) || bundle_id.starts_with(LEGACY_BUNDLE_PREFIX)\n}\n\n/// Whether `snapshot` carries the application identity this or a pre-rename build gives the\n/// transaction.\nfn owns_identity(context: &Context, snapshot: &Snapshot) -> bool {\n\t(snapshot.app_path == expected_app_path(context)\n\t\t&& snapshot.bundle_id == expected_bundle_id(context))\n\t\t|| (snapshot.bundle_id == format!("{LEGACY_BUNDLE_PREFIX}{}", context.id)\n\t\t\t&& snapshot.app_path\n\t\t\t\t== context\n\t\t\t\t\t.home\n\t\t\t\t\t.join("Applications")\n\t\t\t\t\t.join(format!("{LEGACY_APP_PREFIX}{}.app", context.id)))\n}\n',
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "\t\t|| snapshot.app_path != expected_app_path(context)\n\t\t|| snapshot.bundle_id != expected_bundle_id(context)\n",
		replace: "\t\t|| !owns_identity(context, snapshot)\n",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "&& !bundle_id.starts_with(BUNDLE_PREFIX)\n",
		replace: "&& !is_callback_bundle(bundle_id)\n",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: '&& file_name.starts_with(APP_PREFIX)\n\t\t&& file_name.len() > APP_PREFIX.len() + ".app".len()\n',
		replace:
			'&& [APP_PREFIX, LEGACY_APP_PREFIX].iter().any(|prefix| {\n\t\t\tfile_name\n\t\t\t\t.strip_prefix(prefix)\n\t\t\t\t.is_some_and(|rest| rest.len() > ".app".len())\n\t\t})\n',
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "&& record.bundle_id.starts_with(BUNDLE_PREFIX)\n\t\t&& record.bundle_id.len() > BUNDLE_PREFIX.len()\n",
		replace:
			"&& [BUNDLE_PREFIX, LEGACY_BUNDLE_PREFIX].iter().any(|prefix| {\n\t\t\trecord\n\t\t\t\t.bundle_id\n\t\t\t\t.strip_prefix(prefix)\n\t\t\t\t.is_some_and(|rest| !rest.is_empty())\n\t\t})\n",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "!record.previous_handler.starts_with(BUNDLE_PREFIX)",
		replace: "!is_callback_bundle(&record.previous_handler)",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "ApplicationState::Found { bundle_id, .. } if bundle_id.starts_with(BUNDLE_PREFIX) => {",
		replace: "ApplicationState::Found { bundle_id, .. } if is_callback_bundle(bundle_id) => {",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: "} = &previous\n\t\t\t&& bundle_id.starts_with(BUNDLE_PREFIX)\n",
		replace: "} = &previous\n\t\t\t&& is_callback_bundle(bundle_id)\n",
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: '\t\t\t.join("home/Applications/omp OAuth Callback abandoned.app");\n',
		replace: '\t\t\t.join("home/Applications/omp OAuth Callback abandoned.app"); // rename:keep\n',
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: '\t\tlet legacy_bundle = "dev.omp.oauth-callback.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";\n',
		replace: '\t\tlet legacy_bundle = "dev.omp.oauth-callback.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // rename:keep\n',
	},
	{
		path: "crates/natives/src/oauth_callback/linux.rs",
		find: 'const DESKTOP_ID_PREFIX: &str = "dev.omp.oauth-callback.";\n',
		replace:
			'const DESKTOP_ID_PREFIX: &str = "dev.omp.oauth-callback.";\n/// Journals left by pre-rename builds carry this prefix and the old entry name.\nconst LEGACY_DESKTOP_ID_PREFIX: &str = "dev.omp.oauth-callback."; // rename:keep\n',
	},
	{
		path: "crates/natives/src/oauth_callback/linux.rs",
		find: '\t\t"Name=omp OAuth Callback".to_owned(),\n',
		replace:
			'\t\tif snapshot.desktop_id.starts_with(LEGACY_DESKTOP_ID_PREFIX) {\n\t\t\t"Name=omp OAuth Callback" // rename:keep\n\t\t} else {\n\t\t\t"Name=omp OAuth Callback"\n\t\t}\n\t\t.to_owned(),\n',
	},
	{
		path: "crates/natives/src/oauth_callback/linux.rs",
		find: "fn validate_snapshot(context: &Context, snapshot: &Snapshot) -> anyhow::Result<()> {\n\tlet expected = expected_paths(context)?;\n",
		replace:
			'fn validate_snapshot(context: &Context, snapshot: &Snapshot) -> anyhow::Result<()> {\n\tlet mut expected = expected_paths(context)?;\n\tif snapshot.desktop_id.starts_with(LEGACY_DESKTOP_ID_PREFIX) {\n\t\texpected.desktop_id = format!("{LEGACY_DESKTOP_ID_PREFIX}{}.desktop", context.id);\n\t\texpected.desktop_path = expected.applications_directory.join(&expected.desktop_id);\n\t}\n',
	},
	// ovnfs is an external daemon that knows this client as `omp`.
	{
		path: "packages/coding-agent/src/ovnfs/client.ts",
		find: '\t\tthis.#conn.on("connect", () => this.#conn.write(frame({ hello: { client: "omp" } })));\n',
		replace:
			'\t\tthis.#conn.on("connect", () => this.#conn.write(frame({ hello: { client: "omp" } }))); // rename:keep\n',
	},
];

export const newFiles: { path: string; content: string }[] = [];
