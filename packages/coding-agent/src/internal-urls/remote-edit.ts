/**
 * Shared pieces of the remote mirror-edit contract ({@link RemoteEditHooks}):
 * the errors `edit` turns into model-facing refusals, and the POSIX `cksum`
 * checksum handlers use to detect a remote file that changed after it was fetched.
 */

/** The remote file changed between the edit's fetch and its write; nothing was written. */
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export class RemoteEditConflictError extends Error {
	constructor(readonly url: string) {
		super(`${url} changed on the remote host after this edit fetched it; nothing was written.`);
		this.name = "RemoteEditConflictError";
	}
}

/** Nothing exists at the remote path; mirror edits only update existing files. */
export class RemoteEditMissingError extends Error {
	constructor(readonly url: string) {
		super(`${url} does not exist`);
		this.name = "RemoteEditMissingError";
	}
}

const CKSUM_TABLE = (() => {
	const table = new Uint32Array(256);
	{
		let byte = 0;
		const spin2 = (budget: number): Break | undefined => {
			if (!(byte < 256)) return BREAK;
			let crc = byte << 24;
			{
				let cursor = 0;
				const spin = (bit: number, budget2: number): Break | undefined => {
					if (!(bit < 8)) return BREAK;
					crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
					if (budget2 === 0) {
						cursor = bit + 1;
						return;
					}
					return spin(bit + 1, budget2 - 1);
				};
				unfold(() => spin(cursor, 64));
			}
			table[byte] = crc >>> 0;

			byte++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	return table;
})();

/**
 * POSIX `cksum` of `bytes` as the utility prints it for stdin: `"<crc> <size>"`.
 * Remote hosts recompute it with `cksum`, which every POSIX system ships.
 */
export function posixCksum(bytes: Uint8Array): string {
	let crc = 0;
	const step = (byte: number) => {
		crc = ((crc << 8) ^ CKSUM_TABLE[((crc >>> 24) ^ byte) & 0xff]) >>> 0;
	};
	each(bytes, byte => {
		step(byte);
	});
	{
		let length = bytes.length;
		const spin3 = (budget3: number): Break | undefined => {
			if (!(length > 0)) return BREAK;
			step(length & 0xff);
			length = Math.floor(length / 256);
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	return `${~crc >>> 0} ${bytes.length}`;
}
