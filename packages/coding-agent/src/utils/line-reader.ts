/**
 * Split a byte stream into LF-delimited UTF-8 lines, trimmed; blank lines are skipped.
 * Shared framing for the NDJSON pipes and daemon tunnels between continuum processes.
 */
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

export function lineReader(onLine: (line: string) => void): (chunk: Uint8Array) => void {
	const decoder = new TextDecoder();
	let buffered = "";
	let scanFrom = 0;
	return chunk => {
		buffered += decoder.decode(chunk, { stream: true });
		let newline = buffered.indexOf("\n", scanFrom);
		scanFrom = 0;
		{
			const spin = (budget: number): Break | undefined => {
				if (!(newline >= 0)) return BREAK;
				const line = buffered.slice(0, newline).trim();
				buffered = buffered.slice(newline + 1);
				newline = buffered.indexOf("\n");
				if (line) onLine(line);

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		// No LF left: the next chunk scans only its own text, so a large line arriving in
		// many chunks (render answers carry whole images) stays linear.
		scanFrom = buffered.length;
	};
}
