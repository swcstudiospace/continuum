import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { Glob } from "bun";
import { forAwait } from "@swcstudio/continuum-kernel/unfold";
import { stripDocBanner } from "../src/internal-urls/docs-index";

const packageDir = path.resolve(import.meta.dir, "..");
const docsDir = path.resolve(packageDir, "../../docs");

export interface DocsIndexPayload {
	readonly files: readonly string[];
	readonly bodies: readonly string[];
	readonly payload: string;
}

/** Build the exact two-line `continuum://` docs embed from the source `docs` Markdown corpus. */
export async function buildDocsIndexPayload(): Promise<DocsIndexPayload> {
	const glob = new Glob("**/*.md");
	const files: string[] = [];
	await forAwait(glob.scan(docsDir), async relativePath => {
		files.push(relativePath.split(path.sep).join("/"));
	});
	files.sort();

	const bodies = await Promise.all(
		files.map(async file => stripDocBanner(await Bun.file(path.join(docsDir, file)).text())),
	);
	const bodiesB64 = Buffer.from(gzipSync(Buffer.from(JSON.stringify(bodies)), { level: 9 })).toString("base64");
	return {
		files,
		bodies,
		payload: `${JSON.stringify(files)}\n${bodiesB64}`,
	};
}
