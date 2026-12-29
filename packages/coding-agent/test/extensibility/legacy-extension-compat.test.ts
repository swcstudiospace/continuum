// Extensions written for omp/pi must keep loading: the old manifest key and the old import scope.
import { expect, it } from "bun:test";
import * as path from "node:path";
import { resolveExtensionDirectory } from "@swcstudio/continuum-coding-agent/extensibility/extensions/directory-resolution";
import { loadExtensions } from "@swcstudio/continuum-coding-agent/extensibility/extensions/loader";
import { TempDir } from "@swcstudio/continuum-utils";

it("loads an extension declared under the omp manifest key that imports the old package names", async () => {
	// rename:keep
	using dir = TempDir.createSync("legacy-extension-compat-");
	const root = dir.join("legacy-extension");
	await Bun.write(
		path.join(root, "package.json"),
		JSON.stringify({ name: "legacy-extension", omp: { extensions: ["./src/main.ts"] } }), // rename:keep
	);
	await Bun.write(
		path.join(root, "src", "main.ts"),
		[
			'import { AuthStorage } from "@oh-my-pi/pi-coding-agent";', // rename:keep
			"export default function () {",
			'\tif (typeof AuthStorage.create !== "function") throw new Error("legacy import did not resolve");',
			"}",
		].join("\n"),
	);

	const { files } = resolveExtensionDirectory(root, {
		indexNames: ["index.ts"],
		isScanFile: name => name.endsWith(".ts"),
	});
	const result = await loadExtensions(files, dir.path());

	expect(result.errors).toEqual([]);
	expect(result.extensions).toHaveLength(1);
});
