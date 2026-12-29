import * as fs from "node:fs/promises";
import * as path from "node:path";
import { eachAsync } from "@swcstudio/continuum-kernel/unfold";

export async function listFiles(rootDir: string, subPath = ""): Promise<string[]> {
	const entries = await fs.readdir(path.join(rootDir, subPath), { withFileTypes: true });
	const files: string[] = [];

	await eachAsync(entries, async entry => {
		const relativePath = path.join(subPath, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await listFiles(rootDir, relativePath)));
		} else if (entry.isFile()) {
			files.push(relativePath);
		}
	});

	return files.sort();
}
