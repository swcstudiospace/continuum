/** Lowercase hex SHA-256 of a file's contents, streamed so large files are never buffered whole. */
import { forAwait } from "@swcstudio/continuum-kernel/unfold";

export async function sha256File(filePath: string): Promise<string> {
	const hasher = new Bun.CryptoHasher("sha256");
	await forAwait(Bun.file(filePath).stream(), async chunk => {
		hasher.update(chunk);
	});
	return hasher.digest("hex");
}
