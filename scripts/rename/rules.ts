/**
 * Line rules, exclusions and path renames of the omp → Continuum codemod (engine: `rename.ts`).
 * Old names that an outside party or existing user data depends on are protected here; anything that
 * needs both forms is a compat edit (`compat/*.ts`), which runs before these rules.
 */

// Relative import: this directory is not rewritten by the rename, so a package specifier would go stale.
import { type Break, BREAK, unfold } from "../../packages/continuum/src/unfold";

export interface LineRule {
	name: string;
	apply(line: string, path: string): string;
}

/** Files whose content is never rewritten. Unless also in `PINNED_PATHS`, they still move with their directory. */
const EXCLUDED = new RegExp(
	[
		// Legal texts and history.
		"(?:^|/)(?:LICENSE[^/]*|[^/]*NOTICE[^/]*|CHANGELOG\\.md)$",
		"^(?:\\.planning|\\.swarm|crates/vendor|scripts/rename)/",
		// The Omp-absent verification environment names the legacy paths it checks stay untouched.
		"^docs/continuum/w1-verification-environment\\.md$",
		// Fork tooling keeps its upstream references, except the loop baseline (keyed by file paths, which
		// follow the renamed files) and the Rust codemod, which writes the kernel crate's name.
		"^scripts/continuum/(?!loop-baseline\\.json$|rust-codemod/)",
		// Test data and tokenizer data. Code among the test data is run by the tests, so it is renamed.
		"(?:^|/)(?:fixtures|testdata)/(?!.*(?<!\\.min)\\.(?:[cm]?[jt]sx?|py)$)",
		"\\.jsonl$",
		"^crates/natives/tools/cache/",
		"\\.(?:tiktoken|tiktoken\\.model|tokenizer\\.json)$",
		// Installs and drives a pinned upstream omp binary, which only understands the old names.
		"^\\.github/workflows/muse-review\\.yml$",
	].join("|"),
);

export function isExcluded(path: string): boolean {
	return EXCLUDED.test(path);
}

/** Paths that never move: trees not owned by this project's naming, and `.omp/robo`, which an external bot reads. */
const PINNED_PATHS = /^(?:\.planning|\.swarm|crates\/vendor|scripts\/continuum|scripts\/rename|\.omp\/robo)\//;

/** Spans left exactly as they are. One capture group around everything, so `split` yields them at odd indices. */
const PROTECTED = new RegExp(
	`(${[
		// Integrity hashes, keys and other base64 blobs.
		"sha(?:1|256|384|512)-[A-Za-z0-9+/=]+",
		"AAAA[A-Za-z0-9+/]{30,}={0,2}",
		"(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{80,}={0,2}",
		"^\\s*[A-Za-z0-9+/]{40,}={0,2}\\s*$",
		// Third-party scopes whose package basenames must not change.
		"@(?:mariozechner|earendil-works)/[\\w.*/-]*",
		// OpenMP.
		"\\bOMP_(?:NUM_THREADS|THREAD_LIMIT|DYNAMIC|NESTED|SCHEDULE|PROC_BIND|PLACES|STACKSIZE|WAIT_POLICY|MAX_ACTIVE_LEVELS|MAX_TASK_PRIORITY|DEFAULT_DEVICE|TARGET_OFFLOAD|CANCELLATION|DISPLAY_ENV|DISPLAY_AFFINITY|AFFINITY_FORMAT|NUM_TEAMS|TEAMS_THREAD_LIMIT|TOOL|TOOL_LIBRARIES|TOOL_VERBOSE_INIT|ALLOCATOR)\\b",
		"\\b(?:lib(?:omp|gomp|iomp5?)|omp\\.h)\\b",
		"(?<![A-Za-z0-9_])omp_(?:get|set)_\\w+",
		"#pragma\\s+omp\\b",
		// Stored data. The credential key derivation, default session table and Redis prefix, security scan
		// schema ids, Claude device id domains, and on-disk markers of earlier installs.
		"\\bomp credential v1\\b",
		"\\bomp_session_files\\b",
		"(?<![A-Za-z0-9_])omp:sessions:",
		"(?<![A-Za-z0-9_])omp-security(?=[./-])",
		"(?<=[\"'`])omp-native(?=[\"'`])",
		"\\bomp-claude-device-id-v[12]\\b",
		"\\.omp-gc-compress-",
		"\\.omp-(?:ready|mlx-lm)\\b",
		// Browser storage keys.
		"omp-export(?=-theme|:sidebar-width)",
		"omp-(?=(?:collab|stats)-theme)",
		"(?<=[\"'`])omp(?=\\.collab\\.name)",
		// HTTP headers and the WebSocket subprotocol spoken between versions, and the tool-schema path annotation.
		"[Xx]-[Oo]mp-(?:version|install-id|hostname|app|slot|path|[Ss]tats-(?:dashboard|hostname|[Aa]ction))(?![A-Za-z0-9_])",
		"[Xx]-[Oo]mp-(?![A-Za-z])",
		"OMP-Auth-Broker-[A-Za-z]+",
		"omp-tunnel\\.v1",
		// Browser relay wire: an installed extension and a running relay keep working.
		"sh\\.omp\\.browser",
		"/omp/(?:extensions/recheck|relay/restart)",
		"(?<![A-Za-z0-9_])OMP\\.(?=(?:claimTarget|takeHiddenFrames|setCursorAppearance|navigateTab|armDownloads|allowDownloads|download|downloadSeen|debuggerDetached|foreignFramesHidden)\\b)",
		"omp(?:Relay(?:Version|Instance|CdpClients|DiscardedTabsProtocol)|Extension(?:Version|DiscardedTabsProtocol))\\b",
		"OMP_INSTALL_(?:VERSION|BUILD)\\b",
		// Also the relay install registry and the skills.omp.sh publish field.
		"(?<![A-Za-z0-9_])omp(?:Version|Build)\\b",
		// Identifiers registered with DeepInfra and sent to qa.omp.sh.
		"sort_by=omp(?![\\w-])",
		'(?<=\\bagent: \\{ name: )"omp"',
		// Hosted services run upstream: `omp.sh` and its subdomains, also regex-escaped.
		"omp\\\\*\\.sh(?![A-Za-z0-9_])",
		// Stencil: OAuth client, plan name, key prefix, build product, routes and release file names.
		'client-id\\s+"omp"',
		"\\b[Oo][Mm][Pp][ -]pass\\b",
		"sk-omp-",
		"stencil-omp",
		"[Pp][Rr][Oo][Dd][Uu][Cc][Tt]\\b[\"'\\]]*\\s*(?:===|!==|-cne|-ne|[:=])?\\s*[\"']?omp[\"']?(?![\\w-])",
		"\\bPRODUCT\\s*=\\s*[\"']omp[\"']",
		"products/omp(?=/)",
		"/web/omp/",
		"/assets/omp/",
		"omp-build-manifest",
		"omp-(?:darwin|linux|windows)(?![a-z])",
		"omp-\\$\\{(?:host\\.asset|PLATFORM|platform)[^}]*\\}",
		'Dir\\["omp-\\*"\\]',
		// Google attributes plan traffic by this exact User-Agent.
		"exact `omp/<semver>`",
		// OpenAI Codex originator.
		"[Oo][Rr][Ii][Gg][Ii][Nn][Aa][Tt][Oo][Rr]\\w*[^\\n]{0,20}?[\"']omp[\"']",
		// Formats and names shared with hosted services or other projects.
		"[Rr]obo-?(?:omp|OMP)",
		// User data: plugin lock file and provider id, and the keychain entry of the credential vault.
		"omp-plugins\\.lock\\.json",
		"(?<=[\"'`])omp-plugins(?=[\"'`])",
		"omp-plugins(?= +priority)",
		"sh\\.omp\\.agent",
		// Read by the external roboomp bot.
		"\\.omp/robo(?![\\w-])",
		// Assets, branches and examples in repositories this project does not publish to.
		"cdn\\.stencil\\.so/omp/",
		"tree/omp-cpu-render",
		"examples/oh-my-pi/robomp\\.toml",
		// Upstream history and credit.
		"github\\.com/can1357/oh-my-pi/(?:issues|pull)/\\d+",
		"(?:can1357/)?oh-my-pi#\\d+",
		"oh-my-pi issue #\\d+",
		"can1357/oh-my-pi/releases/download",
		"[Uu]pstream(?:'s)? `?(?:can1357/)?oh-my-pi",
		"[Uu]pstream(?:'s)? Oh My Pi",
		"\\[Oh My Pi[^\\]]*\\]\\(https://github\\.com/can1357/oh-my-pi[^)]*\\)",
		'href="https://github\\.com/can1357/oh-my-pi"(?:[^>]*>Oh My Pi)?',
		"(?<=install )Oh My Pi(?=, not Continuum)",
		"by oh-my-pi; see",
		"^\\s*Oh My Pi\\s*$",
		"the Oh My Pi agent harness",
		"Oh My Pi author",
		"上游 ?Oh My Pi",
		"^Oh My Pi, whose",
		"\\. Oh My Pi$",
		"also linked `omp`",
		"PI_GREP_WORKERS",
	].join("|")})`,
);

/** `omp` provider aliases of the Stencil plan, only in the files that resolve them. */
const STENCIL_ALIAS_PATHS = /(?:^|\/)reset-usage(?:-target\.test)?\.ts$|^docs\/settings\.md$/;
const STENCIL_ALIAS = /((?<=case )"omp"|"omp"(?=, "PASS")|`omp`(?= and `pass`))/;
/** Stencil build client: product id and the User-Agent its service counts. */
const STENCIL_BUILD_PATHS = /(?:^|\/)build-service(?:\.test)?\.ts$/;
const STENCIL_BUILD = /((?<=\bid: )"omp"|omp\/(?=\$\{VERSION\}|<version>|\d))/;

/** `chrome.storage` keys and alarm names of the relay extension; elsewhere `omp.*` names are renamed. */
const EXTENSION_PATHS = /^packages\/browser-relay\/extension\//;
const EXTENSION_STORAGE =
	/((?<=["'`])omp(?=\.(?:shortcuts|suggestions|settings|recentDirs|panel\.conversations|theme|overlayMounted|tabActivity|dismissedGroups|rpcSessions)["'`]|-shortcut(?:-result)?:))/;

/** Cheap rejection of the lines no transform can touch. */
const CANDIDATE = /omp|oh.?my.?pi|PI_|pi[-_]natives|can1357/i;

/** Referer and title sent to OpenRouter and Vercel: the one place where an `omp.sh` URL becomes ours. */
const ATTRIBUTION_PATHS =
	/^packages\/utils\/src\/dirs\.ts$|(?:^|\/)(?:rewrite-system-prompt\.ts|[^/]*(?:attribution|openrouter|optional-embeddings)[^/]*\.test\.ts)$/;
const ATTRIBUTION_URL = "https://swcstudiospace.github.io/continuum/";

function attribution(line: string, path: string): string {
	if (path === "packages/utils/src/dirs.ts" && !line.includes("APP_URL") && !line.includes("APP_TITLE")) return line;
	return line
		.replace(/(["'`])https:\/\/omp\.sh\/?\1/g, `$1${ATTRIBUTION_URL}$1`)
		.replace(/(["'`])omp\1/g, "$1Continuum$1");
}

const PACKAGE_NAMES: Record<string, string> = {
	"pi-continuum": "continuum-kernel",
	"omp-stats": "continuum-stats",
	omptype: "continuum-schema",
	"pi-": "continuum-",
	"": "continuum-",
};

/** `@oh-my-pi/X` with any separator spelling (`/`, `\/`, `%2f`, `+`, `", "`). */
const SCOPED =
	/@oh-my-pi(?:(\\*\/|%2[fF]|\\+|\+|["'], ?["'])(pi-continuum(?![\w-])|omp-stats(?![\w-])|omptype(?![\w-])|pi-|(?=[a-z*$])))?/g;
/** `npm pack` tarball and mise directory names: `oh-my-pi-pi-utils-1.0.0.tgz`. */
const TARBALL =
	/oh-my-pi-(pi-continuum(?![A-Za-z_]|-[A-Za-z])|omp-stats|omptype|pi-|(?=snapcompact|collab-web|browser-relay|typescript-edit-benchmark))/g;

/** A `\n`, `\x1b`, `\u0000` or `%2f` escape ends a word even though it ends in a letter or digit. */
const AFTER_ESCAPE = String.raw`(?<=\\[abfnrtv0]|\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}|%[0-9a-fA-F]{2})`;
/**
 * `omp` as a whole identifier segment: split at non-letters, camelCase and ACRONYMWord boundaries.
 * `compact`, `prompt`, `chomp`, `COMPACT` and `fromPath` do not match.
 */
const SEGMENT = new RegExp(
	[
		`(?:(?<![A-Za-z])|${AFTER_ESCAPE})omp(?![a-z])`,
		"Omp(?![a-z])",
		`(?:(?<![A-Z])|${AFTER_ESCAPE})OMP(?![a-z]|[A-Z](?![a-z]))`,
	].join("|"),
	"g",
);
const CASED: Record<string, string> = { omp: "continuum", Omp: "Continuum", OMP: "CONTINUUM" };

/** Glued names the segment rule cannot split; like it, they treat an escape as the end of a word. */
const KERNEL_NAME = new RegExp(`(?:(?<![A-Za-z])|${AFTER_ESCAPE})omp([-_])continuum`, "g");
const PLURAL_NAME = new RegExp(`(?:(?<![A-Za-z])|${AFTER_ESCAPE})omps(?![a-z])`, "g");
/** The example link scheme in the docs. */
const SCHEME_EXAMPLE = new RegExp(`(?:(?<![A-Za-z])|${AFTER_ESCAPE})ompfile`, "g");
const PI_NATIVES = new RegExp(`(?:(?<![A-Za-z0-9])|${AFTER_ESCAPE})(lib)?pi([-_])natives`, "g");

/** `PI_X` environment variables and build defines; the listed names are code constants about Pi itself. */
const PI_ENV = new RegExp(
	`(?:(?<![A-Za-z0-9_])|${AFTER_ESCAPE})PI_(?!(?:NATIVE_STREAM_\\w+_ERROR|SCOPE_ALIASES|SCOPE_ALTERNATION|PACKAGE_NAMES|PACKAGE_ALTERNATION|TUI_SPECIFIER|TUI_MIGRATION_DOC|SUBPATH_REMAPS|UPSTREAM_(?:IMPORT_PATH|VERSION|SYSTEM_PROMPT))\\b)(?=[A-Z*{])`,
	"g",
);

function rewrite(text: string): string {
	return (
		text
			.replace(SCOPED, (_, sep?: string, name?: string) =>
				sep === undefined ? "@swcstudio" : `@swcstudio${sep}${PACKAGE_NAMES[name ?? ""]}`,
			)
			.replace(TARBALL, (_, name: string) => `swcstudio-${PACKAGE_NAMES[name]}`)
			.replace(/github-can1357-oh-my-pi/g, "github-swcstudiospace-continuum")
			.replace(/can1357(\\*\/)oh-my-pi/g, "swcstudiospace$1continuum")
			// Homebrew tap: the renamed updater and CI must not point at upstream's.
			.replace(/can1357(\\*\/)(?=(?:homebrew-)?tap(?![\w-]))/g, "swcstudiospace$1")
			.replace(/Oh[ _-]?My[ _-]?Pi/g, "Continuum")
			.replace(/OH[_-]MY[_-]PI/g, "CONTINUUM")
			.replace(/oh[ _-]?[Mm]y[ _-]?[Pp]i/g, "continuum")
			// `omp-continuum` must not become `continuum-continuum`.
			.replace(KERNEL_NAME, "continuum$1kernel")
			// The package directory is `packages/schema`; identifiers cannot take a hyphen.
			.replace(/(?<=packages(?:\\*\/|["'], ?["'])|\.\.\/)omptype(?![\w-])/g, "schema")
			.replace(/(?<=[A-Za-z0-9_])omptype|omptype(?=[A-Za-z0-9_])/g, "schema")
			.replace(/omptype/g, "continuum-schema")
			.replace(/Omptype/g, "Continuum-schema")
			// Glued words the segment rule cannot split. `ompcast` and `ompshare` stay: hosted services read them.
			.replace(PLURAL_NAME, "continuums")
			.replace(SCHEME_EXAMPLE, "continuumfile")
			.replace(/libomp_applefm/g, "libcontinuum_applefm")
			.replace(/omprpc/g, "continuumrpc")
			.replace(/ompprurl/g, "continuumprurl")
			.replace(/OMPCODE/g, "CONTINUUMCODE")
			.replace(SEGMENT, match => CASED[match])
			.replace(PI_ENV, "CONTINUUM_")
			.replace(PI_NATIVES, "$1continuum$2natives")
	);
}

/** Applies `rewrite` to everything outside the spans `keep` captures. */
function outside(text: string, keep: RegExp, transform: (part: string) => string): string {
	const parts = text.split(keep);
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < parts.length)) return BREAK;
			parts[i] = transform(parts[i]);
			if (budget === 0) {
				cursor = i + 2;
				return;
			}
			return spin(i + 2, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return parts.join("");
}

function renameNames(line: string, path: string): string {
	if (!CANDIDATE.test(line)) return line;
	if (ATTRIBUTION_PATHS.test(path)) line = attribution(line, path);
	const extra = STENCIL_ALIAS_PATHS.test(path)
		? STENCIL_ALIAS
		: STENCIL_BUILD_PATHS.test(path)
			? STENCIL_BUILD
			: EXTENSION_PATHS.test(path)
				? EXTENSION_STORAGE
				: null;
	if (extra) return outside(line, extra, part => outside(part, PROTECTED, rewrite));
	return outside(line, PROTECTED, rewrite);
}

export const lineRules: LineRule[] = [{ name: "continuum-names", apply: renameNames }];

/** An object property setting an env variable to a value on its own line, as test environments do. */
const ENV_ENTRY = /^(\s*)CONTINUUM_([A-Z0-9_]+): (.*),$/;
/** The same property twice on one line. */
const REPEATED_ENV_PROPERTY = /\b(CONTINUUM_[A-Z0-9_]+: [^,{}]+), \1(?=\s*[,}])/g;

/**
 * `OMP_X` and `PI_X` both become `CONTINUUM_X`, so an object that listed both repeats one key. The repeat
 * goes; where it cleared the variable (`undefined`), the legacy names stay cleared, since startup adopts
 * them into `CONTINUUM_X` again.
 */
export function collapse(text: string): string {
	const lines = text.split("\n");
	return lines
		.flatMap((line, index) => {
			const entry = index > 0 && line === lines[index - 1] ? ENV_ENTRY.exec(line) : null;
			if (!entry) return [line.replace(REPEATED_ENV_PROPERTY, "$1")];
			const [, indent, name, value] = entry;
			if (value !== "undefined") return [];
			return [`${indent}OMP_${name}: undefined, // rename:keep`, `${indent}PI_${name}: undefined, // rename:keep`];
		})
		.join("\n");
}

export function renamePath(path: string): string {
	// Module specifiers are renamed by the same transform, so files and imports stay in step.
	return PINNED_PATHS.test(path) || !CANDIDATE.test(path) ? path : rewrite(path);
}

export const deletePaths: string[] = [];
