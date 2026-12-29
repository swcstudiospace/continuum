// Removes upstream distribution paths (install scripts, prebuilt nix-release flake). After the rename they
// would point at npm names and release URLs nobody here owns.
import type { Edit } from "../rename";

export const deletePaths: string[] = [
	"scripts/install.sh",
	"scripts/install.ps1",
	"nix/release.nix",
	"nix/release-flake.nix",
	"nix/release.sh",
];

export const edits: Edit[] = [
	{
		path: ".github/workflows/ci.yml",
		find: "   # Publish independently so a branch permission failure cannot block npm or\n   # build.stencil.so. Serialize publishers and never move the branch backwards.\n   release_nix:\n      name: Update prebuilt Nix flake\n      if: ${{ needs.release_metadata.outputs.is-release == 'true' && !cancelled() &&\n         needs.release_github.result == 'success' &&\n         needs.release_metadata.outputs.channel == 'stable' }}\n      needs: [release_metadata, release_github]\n      runs-on: ubuntu-22.04\n      timeout-minutes: 10\n      concurrency:\n         group: nix-release\n         cancel-in-progress: false\n      permissions:\n         contents: write\n      steps:\n         - uses: actions/checkout@df4cb1c069e1874edd31b4311f1884172cec0e10 # v6.0.3\n         - name: Publish nix-release from release checksums\n           env:\n              GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n              RELEASE_TAG: ${{ needs.release_metadata.outputs.release-tag }}\n           run: |\n              gh release download \"$RELEASE_TAG\" --pattern SHA256SUMS.txt\n              bash nix/release.sh \"$RELEASE_TAG\" SHA256SUMS.txt\n\n",
		replace: "",
	},
	{
		path: ".github/workflows/ci.yml",
		find: "to `omp update`, the install\n   # scripts' binary mode, and the Homebrew formula.",
		replace: "to `omp update` and the\n   # Homebrew formula.",
	},
	{
		path: ".github/workflows/nix.yml",
		find: '      - name: Evaluate staged nix-release flake across every supported system\n        run: |\n          stage=$(mktemp -d)\n          trap \'rm -rf "$stage"\' EXIT\n          cat > "$stage/SHA256SUMS.txt" <<\'EOF\'\n          0000000000000000000000000000000000000000000000000000000000000001  omp-darwin-arm64\n          0000000000000000000000000000000000000000000000000000000000000002  omp-darwin-x64\n          0000000000000000000000000000000000000000000000000000000000000003  omp-linux-arm64\n          0000000000000000000000000000000000000000000000000000000000000004  omp-linux-x64\n          EOF\n          bash nix/release.sh --stage "$stage/flake" v0.0.0 "$stage/SHA256SUMS.txt"\n          nix flake check --all-systems --no-build --show-trace "path:$stage/flake"\n',
		replace: "",
	},
	{
		path: "scripts/release.ts",
		find: 'import { STENCIL_RELEASE_KEYS, verifyBuildManifest } from "../packages/coding-agent/src/cli/build-manifest.ts";\n',
		replace: "",
	},
	{
		path: "scripts/release.ts",
		find: "\tBREAK,\n",
		replace: "",
	},
	{
		path: "scripts/release.ts",
		find: "\tfirstAsync,\n",
		replace: "",
	},
	{
		path: "scripts/release.ts",
		find: '/**\n * Whether build.stencil.so serves omp `version`\'s manifest with a signature that verifies\n * under a pinned release key and names that stable version: what the install scripts\n * require before they accept a release, so only such a release may become their floor.\n */\nasync function servesSignedManifest(version: string): Promise<boolean> {\n\tconst base = `https://build.stencil.so/web/omp/${version}/omp-build-manifest.txt`;\n\tconst [manifest, signature] = await Promise.all([fetch(base), fetch(`${base}.sig`)]);\n\tif (!manifest.ok || !signature.ok) return false;\n\ttry {\n\t\tconst verified = verifyBuildManifest(\n\t\t\tnew Uint8Array(await manifest.arrayBuffer()),\n\t\t\tnew Uint8Array(await signature.arrayBuffer()),\n\t\t\tSTENCIL_RELEASE_KEYS,\n\t\t);\n\t\treturn verified.product === "omp" && verified.version === version && verified.channel === "stable";\n\t} catch {\n\t\treturn false;\n\t}\n}\n\n',
		replace: "",
	},
	{
		path: "scripts/release.ts",
		find: '\n\t\t// The install scripts refuse a latest install older than their floor: the newest\n\t\t// stable release of an earlier minor line. Trailing a whole minor keeps installs\n\t\t// working while this release publishes and after pulling a bad patch release.\n\t\t// Never lowered: the floor starts at the first release with a signed manifest.\n\t\t// Only a release whose signed manifest is actually served counts: a tag whose\n\t\t// publish failed would refuse every install of what the service still answers.\n\t\tconst current = /^OMP_VERSION_FLOOR="([^"]+)"$/m.exec(await Bun.file("scripts/install.sh").text())?.[1];\n\t\tif (!current) throw new Error("scripts/install.sh has no OMP_VERSION_FLOOR");\n\t\tconst [major, minor] = version.split(".").map(Number) as [number, number];\n\t\tlet floor: string | undefined;\n\t\tawait firstAsync((await git(["tag", "--list", "v*", "--sort=-v:refname"]).text()).split("\\n"), async tag => {\n\t\t\tconst match = /^v(\\d+)\\.(\\d+)\\.(\\d+)$/.exec(tag.trim());\n\t\t\tif (!match || Number(match[1]) > major || (Number(match[1]) === major && Number(match[2]) >= minor)) return;\n\t\t\tconst candidate = match[0].slice(1);\n\t\t\tif (compareVersions(candidate, current) <= 0) return BREAK;\n\t\t\tif (await servesSignedManifest(candidate)) {\n\t\t\t\tfloor = candidate;\n\t\t\t\treturn BREAK;\n\t\t\t}\n\t\t\tconsole.log(`  ${candidate} has no published signed manifest; not a floor`);\n\t\t});\n\t\tif (floor) {\n\t\t\tconsole.log(`Raising the install scripts\' version floor from ${current} to ${floor}\\n`);\n\t\t\tawait $`sd \'^OMP_VERSION_FLOOR="[^"]+"\' ${`OMP_VERSION_FLOOR="${floor}"`} scripts/install.sh`;\n\t\t\tawait $`sd \'^\\$OmpVersionFloor = "[^"]+"\' ${`$$OmpVersionFloor = "${floor}"`} scripts/install.ps1`;\n\t\t}\n',
		replace: "",
	},
	{
		path: "packages/coding-agent/src/cli/build-manifest.ts",
		find: "singletons;\n *   the shell and PowerShell installers parse it with nothing but `read` and `-split`;\n",
		replace: "singletons;\n",
	},
	{
		path: "packages/coding-agent/src/cli/build-manifest.ts",
		find: "A key rotation adds the new key here, and in `scripts/install.sh` and\n * `scripts/install.ps1`, a release before CI signs with it. CI signs through the key's\n",
		replace:
			"A key rotation adds the new key here,\n * a release before CI signs with it. CI signs through the key's\n",
	},
	{
		path: "packages/coding-agent/test/cli/build-service.test.ts",
		find: "encodes manifests in the line layout the install scripts read by position",
		replace: "encodes manifests in the signed line layout",
	},
	{
		path: "docs/environment-variables.md",
		find: " The install scripts (`install.sh`, `install.ps1`) download from the same origin.",
		replace: "",
	},
	{
		path: "scripts/ci-release-publish.ts",
		find: "source installs (`bun link`,\n *      `install.sh --source`) work without a build.",
		replace: "source installs (`bun link`)\n *      work without a build.",
	},
	{
		path: "scripts/ci-release-publish.ts",
		find: "so source installs (`bun link`, `install.sh --source`) work",
		replace: "so source installs (`bun link`) work",
	},
	{
		path: "scripts/install-tests/run-ci.sh",
		find: "`bun link`/`install.sh --source`\n#    work without a build",
		replace: "`bun link`\n#    works without a build",
	},
	{
		path: "scripts/install-tests/source.dockerfile",
		find: "# Test --source install from local repo",
		replace: "# Test source install from local repo",
	},
];

export const newFiles: { path: string; content: string }[] = [];
