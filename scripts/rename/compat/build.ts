import type { Edit } from "../rename";

/**
 * Build and packaging fixes for names that change length (version stamp magic, uinput device names),
 * directories that move, and npm installs of packages Continuum does not publish.
 */

/** `CONTINUUM MPX v2.…` owners leave no room for " uinput keyboard" in the kernel's 79-byte device name. */
const MPX = "crates/natives/src/desktop/linux/x11/mpx.rs";
const UINPUT_KEYBOARD: readonly (readonly [find: string, replace: string])[] = [
	['\t\t\t\tsuffix: " uinput keyboard",\n\t\t\t\tdevice', '\t\t\t\tsuffix: " uinput kbd",\n\t\t\t\tdevice'],
	['let device_name = format!("{} uinput keyboard"', 'let device_name = format!("{} uinput kbd"'],
	['let keyboard_name = format!("{} uinput keyboard"', 'let keyboard_name = format!("{} uinput kbd"'],
	['format!("{} uinput keyboard", owner.', 'format!("{} uinput kbd", owner.'],
	['suffix: " uinput keyboard", device', 'suffix: " uinput kbd", device'],
	['"OMP MPX v2.a uinput keyboard"', '"OMP MPX v2.a uinput kbd"'],
	['"OMP MPX v2.b uinput keyboard"', '"OMP MPX v2.b uinput kbd"'],
];

const METAHARNESS_AGENT = "packages/metaharness/agent/omp_local.py";

/** Metaharness `--install local`: the addon package and the kernel travel with the coding-agent tarball. */
const LOCAL_INSTALL: Edit[] = [
	{
		path: "packages/metaharness/src/runner.ts",
		find: `function buildTarball(benchDir: string): string {
	process.stdout.write(dim("packing local omp (bun pm pack)…\\n"));
	const r = spawnSync("bun", ["pm", "pack", "--destination", benchDir], {
		cwd: CODING_AGENT_DIR,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (r.status !== 0) {
		process.stderr.write((r.stdout ?? "") + (r.stderr ?? ""));
		throw new Error("bun pm pack failed");
	}
`,
		replace: `function packPackage(dir: string, destination: string): void {
	const r = spawnSync("bun", ["pm", "pack", "--destination", destination], {
		cwd: dir,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (r.status !== 0) {
		process.stderr.write((r.stdout ?? "") + (r.stderr ?? ""));
		throw new Error("bun pm pack failed");
	}
}

function buildTarball(benchDir: string): string {
	process.stdout.write(dim("packing local omp (bun pm pack)…\\n"));
	// Nothing is on npm: the container gets the addon package (with the built \`.node\` files) and its
	// one dependency from \`deps/\`, which \`omp_local.py\` reads beside the tarball.
	const deps = path.join(benchDir, "deps");
	fs.rmSync(deps, { recursive: true, force: true });
	fs.mkdirSync(deps, { recursive: true });
	packPackage(path.join(REPO_ROOT, "packages/natives"), deps);
	packPackage(path.join(REPO_ROOT, "packages/continuum"), deps);
	packPackage(CODING_AGENT_DIR, benchDir);
`,
	},
	{
		path: METAHARNESS_AGENT,
		find: "external deps + the platform native addon, and run `bun .../dist/cli.js`.",
		replace:
			"external deps + the native addon package the runner packed beside it, and run\n    `bun .../dist/cli.js`.",
	},
	{
		path: METAHARNESS_AGENT,
		find: '_TARBALL_DST = "/tmp/omp-local.tgz"\n',
		replace:
			'_TARBALL_DST = "/tmp/omp-local.tgz"\n_NATIVES_DST = "/tmp/omp-natives.tgz"\n_KERNEL_DST = "/tmp/omp-kernel.tgz"\n',
	},
	{
		path: METAHARNESS_AGENT,
		find: `        await environment.upload_file(self._tarball, _TARBALL_DST)
        app = f"{self._home}/.omp-bench/app"
`,
		replace: `        deps = Path(self._tarball).parent / "deps"
        natives = sorted(deps.glob("oh-my-pi-pi-natives-*.tgz"))
        kernel = sorted(deps.glob("oh-my-pi-pi-continuum-*.tgz"))
        if not natives or not kernel:
            raise RuntimeError(
                f"OMP_BENCH_INSTALL=local needs the natives and kernel tarballs in {deps}"
            )
        await environment.upload_file(self._tarball, _TARBALL_DST)
        await environment.upload_file(str(natives[-1]), _NATIVES_DST)
        await environment.upload_file(str(kernel[-1]), _KERNEL_DST)
        # The bundle inlines every other workspace package, and none of them is on npm.
        manifest_edit = (
            'const p = await Bun.file("package.json").json(); '
            "p.dependencies = Object.fromEntries(Object.entries(p.dependencies)"
            '.filter(([name]) => !name.startsWith("@oh-my-pi/"))); '
            f'p.dependencies["@oh-my-pi/pi-natives"] = "file:{_NATIVES_DST}"; '
            f'p.overrides = {{ "@oh-my-pi/pi-continuum": "file:{_KERNEL_DST}" }}; '
            'await Bun.write("package.json", JSON.stringify(p));'
        )
        app = f"{self._home}/.omp-bench/app"
`,
	},
	{
		path: METAHARNESS_AGENT,
		find: `                # Bundle inlines workspace TS; only externalized deps are needed.
                # Skip heavy optionals (transformers/sherpa) but add the native addon.
                "bun install --production --omit=optional; "
`,
		replace: `                f"bun -e {shlex.quote(manifest_edit)}; "
                # Only externalized deps are needed; skip heavy optionals (transformers/sherpa).
                "bun install --production --omit=optional; "
`,
	},
	{
		path: METAHARNESS_AGENT,
		find: `                # Native leaf MUST match the bundle version exactly (loader/API skew
                # otherwise). Read it straight from the packed package.json.
                'ver=$(bun -e "process.stdout.write(require(\\\\"./package.json\\\\").version)"); '
                'echo "pinning native @oh-my-pi/pi-natives-linux-$na@$ver"; '
                'bun add --production "@oh-my-pi/pi-natives-linux-$na@$ver"'
`,
		replace: `                "ls node_modules/@oh-my-pi/pi-natives/native/pi_natives.linux-$na*.node >/dev/null 2>&1 || "
                '{ echo "no linux-$na native addon was built on the host" >&2; exit 4; }'
`,
	},
];

/** Longer crate names make rustfmt wrap these arms into blocks, where clippy wants a `;`. */
const REWRAPPED_ARMS: Edit[] = [
	{
		path: "crates/shell/src/bash/vm/builtins/vars.rs",
		find: "OptId::Posix => state::set_posix(&mut ctx.k.root, ctx.cx.store, ctx.vp, false)?,",
		replace:
			"OptId::Posix => {\n\t\t\t\t\t\t\tstate::set_posix(&mut ctx.k.root, ctx.cx.store, ctx.vp, false)?;\n\t\t\t\t\t\t}",
	},
];

/** Lengths a test pins over names the rename makes longer. */
const PINNED_LENGTHS: Edit[] = [
	// `length($key)` of the non-ASCII variable, in bytes.
	{ path: "crates/builtins/src/perl/tests.rs", find: 'b"14:13:13\\n13:', replace: 'b"20:13:13\\n13:' },
];

export const edits: Edit[] = [
	...REWRAPPED_ARMS,
	...PINNED_LENGTHS,
	{
		path: "crates/natives/src/lib.rs",
		find: "const VERSION_STAMP_MAGIC_LEN: usize = 25;",
		replace: "const VERSION_STAMP_MAGIC_LEN: usize = 32;",
	},
	// The line rules miss a magic glued to the fixture's "binary" prefix.
	{
		path: "packages/natives/test/embed-native.test.ts",
		find: "`binaryPI_NATIVES_VERSION_STAMP:18.1.10",
		replace: "`binaryCONTINUUM_NATIVES_VERSION_STAMP:18.1.10",
	},
	{
		path: "packages/natives/test/embed-native.test.ts",
		find: '`binaryPI_NATIVES_VERSION_STAMP:${"\\0".repeat(39)}`',
		replace: '`binaryCONTINUUM_NATIVES_VERSION_STAMP:${"\\0".repeat(32)}`',
	},
	...UINPUT_KEYBOARD.map(([find, replace]) => ({ path: MPX, find, replace })),
	{
		// The loop packs what the tarball lookups below expect; upstream's list lacks the kernel.
		path: "scripts/install-tests/run-ci.sh",
		find: "for pkg in utils wire omptype catalog ",
		replace: "for pkg in utils wire schema continuum catalog ",
	},
	{
		// The renamed `omp` bin would duplicate the `continuum` one.
		path: "bun.lock",
		find: '        "omp": "src/cli.ts",\n        "continuum": "src/cli.ts",\n',
		replace: '        "continuum": "src/cli.ts",\n',
	},
	...LOCAL_INSTALL,
];

export const newFiles: { path: string; content: string }[] = [];
