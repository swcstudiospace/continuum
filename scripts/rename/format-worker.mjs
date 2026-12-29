// Long-lived oxfmt host, run by node. Reads one JSON request per stdin line:
//   { id, path, text, basePath, base, options }
// and answers each with { id }, { id, code } or { id, error }. `code` is only
// sent when formatting changes `text` and leaves `base` as it was.
//
// format() runs one call at a time per isolate, so requests are spread over
// threads of this process. More than about eight cost more than they gain when
// node is emulated.
import { availableParallelism } from "node:os";
import { text as readText } from "node:stream/consumers";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { format } from "oxfmt";

async function handle({ id, path, text, basePath, base, options }) {
	try {
		const next = await format(path, text, options);
		if (next.errors.length > 0) return { id, error: next.errors[0].message };
		if (next.code === text) return { id };
		const before = await format(basePath, base, options);
		if (before.errors.length > 0 || before.code !== base) return { id };
		return { id, code: next.code };
	} catch (error) {
		return { id, error: String(error) };
	}
}

async function main() {
	const requests = (await readText(process.stdin)).split("\n").filter(Boolean);

	let next = 0;
	const lane = () =>
		new Promise((resolve, reject) => {
			const thread = new Worker(new URL(import.meta.url));
			const feed = () => {
				if (next < requests.length) thread.postMessage(requests[next++]);
				else thread.terminate().then(resolve, reject);
			};
			thread.on("message", reply => {
				process.stdout.write(`${JSON.stringify(reply)}\n`);
				feed();
			});
			thread.on("error", reject);
			feed();
		});
	const threads = Math.min(availableParallelism(), 8, requests.length);
	await Promise.all(Array.from({ length: threads }, lane));
}

if (isMainThread) await main();
else parentPort.on("message", async line => parentPort.postMessage(await handle(JSON.parse(line))));
