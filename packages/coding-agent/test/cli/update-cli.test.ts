import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { $ } from "bun";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { removeWithRetries, setAgentDir, setProjectDir, VERSION } from "@swcstudio/continuum-utils";
import { currentBuildHost, CONTINUUM_BUILD } from "../../src/cli/build-service";
import { fixedNpmRegistry } from "../../src/cli/npm-registry";
import { getLatestRelease, runUpdateCommand } from "../../src/cli/update-cli";
import { cfgUpdateChannel } from "../../src/modes/settings";
import { AgentStorage } from "../../src/session/agent-storage";
import { asGlobalFetch } from "../helpers/fetch-mock";
import { beginSettingsTest, restoreSettingsTestState, type SettingsTestState } from "../helpers/settings-test-state";
import { signedManifestRoutes, TEST_RELEASE_KEY } from "./build-manifest-fixture";

const npmjs = fixedNpmRegistry();
const NOT_FOUND = () => new Response(null, { status: 404, statusText: "Not Found" });

interface RecordedRequest {
	url: string;
	authorization: string | null;
	signal?: AbortSignal | null;
}

/** Routes global fetch through `respond`, recording each request. */
function stubFetch(respond: (url: string) => Response | Promise<Response>): RecordedRequest[] {
	const requests: RecordedRequest[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(
		asGlobalFetch((input, init) => {
			const url = String(input);
			requests.push({ url, authorization: new Headers(init?.headers).get("authorization"), signal: init?.signal });
			return respond(url);
		}),
	);
	return requests;
}

const urlsOf = (requests: RecordedRequest[]) => requests.map(request => request.url);

afterEach(() => {
	vi.restoreAllMocks();
});

describe("runUpdateCommand version source", () => {
	const dirs: string[] = [];
	let settingsState: SettingsTestState | undefined;

	// `runUpdateCommand` initializes the Settings singleton from project/agent dirs; keep the host config out.
	beforeEach(async () => {
		settingsState = beginSettingsTest();
		const scratch = await makeDir("continuum-update-settings-");
		setProjectDir(scratch);
		setAgentDir(path.join(scratch, "agent"));
	});

	afterEach(async () => {
		AgentStorage.close();
		restoreSettingsTestState(settingsState);
		await Promise.all(dirs.splice(0).map(dir => removeWithRetries(dir)));
	});

	async function makeDir(prefix: string): Promise<string> {
		const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
		dirs.push(dir);
		return dir;
	}

	/** PATH holds only what the test puts there, so no host brew/mise/bun/npm/continuum joins target resolution. */
	async function isolatePath(): Promise<string> {
		const dir = await makeDir("continuum-update-path-");
		process.env.PATH = dir;
		process.env.CONTINUUM_BUILD_URL = "https://build.test";
		return dir;
	}

	function quiet(): string[] {
		const logs: string[] = [];
		const record = (...args: unknown[]) => {
			logs.push(args.join(" "));
		};
		vi.spyOn(console, "log").mockImplementation(record);
		vi.spyOn(console, "error").mockImplementation(record);
		vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
			throw new Error(`process.exit(${code}): ${logs.join("\n")}`);
		}) as typeof process.exit);
		vi.spyOn(cfgUpdateChannel, "get").mockReturnValue("stable");
		return logs;
	}

	it("checks npm, with a timeout, when no standalone binary is on PATH", async () => {
		await isolatePath();
		quiet();
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		await runUpdateCommand({ force: false, check: true });

		expect(requests.length).toBeGreaterThan(0);
		expect(requests.some(request => request.url.startsWith("https://build.test/"))).toBe(false);
		for (const request of requests) expect(request.signal).toBeInstanceOf(AbortSignal);
	});

	/**
	 * Installs a standalone `continuum` on PATH and a build service offering `version`
	 * (signed with the test release key), then runs `continuum update` with `force`.
	 */
	async function updateStandalone(version: string, force: boolean) {
		const continuumPath = path.join(await isolatePath(), "continuum");
		const installed = "#!/bin/sh\necho continuum/1.0.0\n";
		await Bun.write(continuumPath, installed);
		await fs.chmod(continuumPath, 0o755);
		const next = `#!/bin/sh\necho continuum/${version}\n`;
		const host = await currentBuildHost();
		const check = `https://build.test/api/products/omp/latest/${host.target}?channel=stable&from_version=${VERSION}`;
		const file = {
			name: CONTINUUM_BUILD.fileName(host, version),
			size: Buffer.byteLength(next),
			sha256: Bun.SHA256.hash(next, "hex"),
		};
		const signed = signedManifestRoutes("https://build.test", {
			product: "omp",
			version,
			channel: "stable",
			source: `swcstudiospace/continuum@${"b".repeat(40)}`,
			files: [{ ...file, target: host.target }],
		});
		const logs = quiet();
		const requests = stubFetch(url => {
			if (url === check) return Response.json({ build: { version }, file, download: "https://r2.test/continuum" });
			const manifestFile = signed.get(url);
			if (manifestFile) return new Response(manifestFile);
			return url === "https://r2.test/continuum" ? new Response(next) : NOT_FOUND();
		});
		const trustedKeys = CONTINUUM_BUILD.trustedKeys;
		CONTINUUM_BUILD.trustedKeys = [TEST_RELEASE_KEY];
		try {
			await runUpdateCommand({ force, check: false });
		} finally {
			CONTINUUM_BUILD.trustedKeys = trustedKeys;
		}
		return {
			urls: urlsOf(requests),
			check,
			signed,
			installed,
			next,
			logs,
			binary: await Bun.file(continuumPath).text(),
		};
	}

	it.skipIf(process.platform === "win32")(
		"updates a standalone binary from the build service without asking npm",
		async () => {
			const run = await updateStandalone("999.0.0", false);

			expect(run.urls).toEqual([run.check, ...run.signed.keys(), "https://r2.test/continuum"]);
			expect(run.binary).toBe(run.next);
			expect(run.logs.some(line => line.includes("Updated to 999.0.0"))).toBe(true);
		},
	);

	it.skipIf(process.platform === "win32")(
		"never downgrades on --force, even to a validly signed older build",
		async () => {
			const run = await updateStandalone("0.0.1", true);

			expect(run.urls).not.toContain("https://r2.test/continuum");
			expect(run.binary).toBe(run.installed);
			expect(run.logs.some(line => line.includes("Not downgrading to 0.0.1"))).toBe(true);
		},
	);

	// `active` is the tool `mise which continuum --plugin` reports. A direct install on PATH
	// can belong to another tool than the active one; a shim always runs the active one.
	it.skipIf(process.platform === "win32").each([
		["installs/continuum/latest", "continuum", "github:swcstudiospace/continuum"],
		["installs/github-swcstudiospace-continuum/latest", "github:swcstudiospace/continuum", "continuum"],
		[
			"installs/npm-swcstudio-continuum-coding-agent/latest",
			"npm:@swcstudio/continuum-coding-agent",
			"npm:@swcstudio/continuum-coding-agent",
		],
		["shims", "continuum", "continuum"],
		["shims", "github:swcstudiospace/continuum", "github:swcstudiospace/continuum"],
		["shims", "npm:@swcstudio/continuum-coding-agent", "npm:@swcstudio/continuum-coding-agent"],
	])("updates %s/continuum through mise using %s (active: %s)", async (dir, tool, active) => {
		const root = await isolatePath();
		const bin = path.join(root, dir);
		const continuum = path.join(bin, "continuum");
		const mise = path.join(root, "mise");
		await Bun.write(continuum, "#!/bin/sh\necho continuum/1.0.0\n");
		await fs.chmod(continuum, 0o755);
		await Bun.write(
			mise,
			`#!/bin/sh
case "$*" in
	"bin-paths continuum") echo "${root}/installs/continuum/latest" ;;
	"bin-paths github:swcstudiospace/continuum") echo "${root}/installs/github-swcstudiospace-continuum/latest" ;;
	"bin-paths npm:@swcstudio/continuum-coding-agent") echo "${root}/installs/npm-swcstudio-continuum-coding-agent/latest" ;;
	"which continuum --plugin") echo "${active}" ;;
	"upgrade --help") echo --before ;;
	"upgrade ${tool} --bump --before 0s") ;;
	"install --force ${tool}@999.0.0") printf '#!/bin/sh\\necho continuum/999.0.0\\n' > "${continuum}" ;;
	*) exit 1 ;;
esac
`,
		);
		await fs.chmod(mise, 0o755);
		process.env.MISE_DATA_DIR = root;
		delete process.env.MISE_INSTALLS_DIR;
		process.env.PATH = `${bin}${path.delimiter}${root}`;
		quiet();
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		const outcome = await runUpdateCommand({ force: true, check: false });

		expect(outcome).toEqual({ kind: "installed", version: "999.0.0" });
		expect((await $`${continuum} --version`.quiet()).text().trim()).toBe("continuum/999.0.0");
		expect(requests.some(request => request.url.startsWith("https://build.test/"))).toBe(false);
	});

	// mise reports its `node` tool as the provider of every global package npm puts in that Node.
	it.skipIf(process.platform === "win32").each(["installs/node/lts/bin", "shims"])(
		"updates a global npm install under mise's Node through npm with %s on PATH",
		async dir => {
			const root = await isolatePath();
			const prefix = path.join(root, "installs/node/26.15.1");
			const cli = path.join(prefix, "lib/node_modules/@swcstudio/continuum-coding-agent/dist/cli.js");
			const mise = path.join(root, "mise");
			const npm = path.join(prefix, "bin/npm");
			const calls = path.join(root, "calls");
			await Bun.write(cli, "#!/bin/sh\necho continuum/1.0.0\n");
			await Bun.write(
				npm,
				`#!/bin/sh
case "$1" in
	prefix) echo "${prefix}" ;;
	install) echo "npm $*" >> "${calls}"; printf '#!/bin/sh\\necho continuum/999.0.0\\n' > "${cli}" ;;
esac
`,
			);
			await Bun.write(
				mise,
				`#!/bin/sh
case "$*" in
	"which continuum") echo "${root}/installs/node/lts/bin/continuum" ;;
	"which continuum --plugin") echo node ;;
	"bin-paths node") echo "${root}/installs/node/lts/bin" ;;
	upgrade*|install*) echo "mise $*" >> "${calls}" ;;
	*) exit 1 ;;
esac
`,
			);
			await Promise.all([cli, npm, mise].map(file => fs.chmod(file, 0o755)));
			await fs.symlink("26.15.1", path.join(root, "installs/node/lts"));
			await fs.symlink(
				"../lib/node_modules/@swcstudio/continuum-coding-agent/dist/cli.js",
				path.join(prefix, "bin/continuum"),
			);
			await fs.mkdir(path.join(root, "shims"));
			await fs.symlink(mise, path.join(root, "shims/continuum"));
			await fs.symlink(npm, path.join(root, "shims/npm"));
			process.env.MISE_DATA_DIR = root;
			delete process.env.MISE_INSTALLS_DIR;
			process.env.PATH = [path.join(root, dir), root].join(path.delimiter);
			const logs = quiet();
			stubFetch(() => Response.json({ version: "999.0.0", continuum: { dist: "npm" } }));

			const outcome = await runUpdateCommand({ force: false, check: false });

			expect(outcome).toEqual({ kind: "installed", version: "999.0.0" });
			const ran = (await Bun.file(calls).text()).trim().split("\n");
			expect(ran).toHaveLength(1);
			expect(ran[0]).toStartWith("npm install -g");
			expect(ran[0]).toContain("@swcstudio/continuum-coding-agent@999.0.0");
			expect(logs.some(line => line.includes(`Updated to 999.0.0 at ${cli}`))).toBe(true);
		},
	);
});

describe("getLatestRelease on the public registry", () => {
	/** Serves the manifest of the first package name the decoded URL contains. */
	function stubRegistry(manifests: Record<string, unknown>): RecordedRequest[] {
		return stubFetch(url => {
			const decoded = decodeURIComponent(url);
			for (const pkg in manifests) if (decoded.includes(pkg)) return Response.json(manifests[pkg]);
			return NOT_FOUND();
		});
	}

	it("follows continuum.rename to the new package and resolves version, dist, and names from its manifest", async () => {
		const requests = stubRegistry({
			"@new/continuum": { version: "999.1.0", continuum: { dist: "npm" } },
			"@swcstudio/continuum-coding-agent": {
				version: "999.0.0",
				continuum: { dist: "binary", rename: { package: "@new/continuum", natives: "@new/natives" } },
			},
		});

		const release = await getLatestRelease({ registries: npmjs });

		expect(release).toMatchObject({
			version: "999.1.0",
			dist: "npm",
			packages: { pkg: "@new/continuum", natives: "@new/natives" },
		});
		expect(urlsOf(requests)).toEqual([
			"https://registry.npmjs.org/@swcstudio%2fcontinuum-coding-agent/latest",
			"https://registry.npmjs.org/@new%2fcontinuum/latest",
		]);
	});

	it("fetches the canary dist-tag when checking the canary channel", async () => {
		const requests = stubRegistry({ "@swcstudio/continuum-coding-agent": { version: "999.0.0-canary.1" } });
		await getLatestRelease({ channel: "canary", registries: npmjs });
		expect(urlsOf(requests)).toEqual(["https://registry.npmjs.org/@swcstudio%2fcontinuum-coding-agent/canary"]);
	});

	it("ignores a rename pointer that cycles back to an already-visited package", async () => {
		const requests = stubRegistry({
			"@swcstudio/continuum-coding-agent": {
				version: "999.0.0",
				continuum: { rename: { package: "@swcstudio/continuum-coding-agent" } },
			},
		});

		const release = await getLatestRelease({ registries: npmjs });

		expect(requests).toHaveLength(1);
		expect(release).toMatchObject({
			version: "999.0.0",
			packages: { pkg: "@swcstudio/continuum-coding-agent", natives: "@swcstudio/continuum-natives" },
		});
	});

	it("translates Bun's UnsupportedProxyProtocol fetch failure into an actionable CLI message", async () => {
		stubFetch(() => {
			throw new Error(
				'UnsupportedProxyProtocol fetching "https://registry.npmjs.org/@swcstudio/continuum-coding-agent/latest". ' +
					"For more information, pass `verbose: true` in the second argument to fetch()",
			);
		});

		const message = await getLatestRelease({ timeoutMs: 5000, registries: npmjs }).then(
			() => "",
			(e: unknown) => (e as Error).message,
		);

		// The raw fetch() instruction the CLI user cannot act on must not leak; supported schemes are named instead.
		expect(message).not.toContain("verbose: true");
		expect(message).not.toContain("fetch()");
		expect(message).toMatch(/SOCKS/i);
		expect(message).toMatch(/https?:\/\//i);
	});
});

describe("getLatestRelease configured registry", () => {
	const FEED = "https://npm.corp.example/api/npm/feed/";
	const SHORTCUT = `${FEED}@swcstudio%2fcontinuum-coding-agent/latest`;
	const PACKUMENT = `${FEED}@swcstudio%2fcontinuum-coding-agent`;
	const feed = () => ({ url: FEED, source: "/home/u/.npmrc", authorization: "Bearer s3cret" });
	const packument = (version: string) => ({
		"dist-tags": { latest: version },
		versions: { [version]: { version, continuum: { dist: "binary" } } },
	});

	it("queries the configured feed with its credentials and reports it for the install pin", async () => {
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		const release = await getLatestRelease({ registries: feed });

		expect(requests).toMatchObject([{ url: SHORTCUT, authorization: "Bearer s3cret" }]);
		expect(release.registry).toBe(FEED);
	});

	it.each([
		["the feed does not serve the dist-tag shortcut", NOT_FOUND],
		// A curated tag's empty packument fields must not shadow the real packument.
		[
			"a tagged manifest has empty packument fields",
			() => Response.json({ version: "999.9.0", "dist-tags": {}, versions: {}, time: {} }),
		],
		["the shortcut returns 200 without a version", () => Response.json({ success: false, error: "not found" })],
		["the shortcut returns 200 with a non-JSON body", () => new Response("<html>Nexus</html>", { status: 200 })],
	])("falls back to the full packument when %s", async (_label, shortcut) => {
		const requests = stubFetch(url => (url.endsWith("/latest") ? shortcut() : Response.json(packument("999.2.0"))));

		const release = await getLatestRelease({ registries: feed });

		expect(urlsOf(requests)).toEqual([SHORTCUT, PACKUMENT]);
		expect(release).toMatchObject({ version: "999.2.0", dist: "binary" });
	});

	it("resolves the tagged version when the feed answers the dist-tag shortcut with the full packument", async () => {
		const requests = stubFetch(() => Response.json(packument("999.3.0")));

		const release = await getLatestRelease({ registries: feed });

		expect(urlsOf(requests)).toEqual([SHORTCUT]);
		expect(release).toMatchObject({ version: "999.3.0", dist: "binary" });
	});

	it("surfaces a body-read failure on the shortcut instead of retrying the packument", async () => {
		const requests = stubFetch(
			() =>
				new Response(
					new ReadableStream({
						start(controller) {
							controller.error(new Error("connection reset mid-body"));
						},
					}),
					{ status: 200 },
				),
		);

		await expect(getLatestRelease({ registries: feed })).rejects.toThrow("connection reset mid-body");
		expect(requests).toHaveLength(1);
	});

	it("reports a missing canary dist-tag on the feed as no canary release", async () => {
		stubFetch(url => (url.endsWith("/canary") ? NOT_FOUND() : Response.json(packument("1.0.0"))));

		await expect(getLatestRelease({ channel: "canary", registries: feed })).rejects.toThrow(
			"No canary release has been published",
		);
	});
});
