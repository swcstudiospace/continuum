/**
 * Reads the cleartext header Anthropic embeds in thinking-block signatures.
 *
 * A signature is a base64 protobuf: outer `{1: version, 2: envelope}`, envelope
 * `{1: header, 2..5: nonce/ciphertext/tag}`, header
 * `{1: schema, 5: hash, 6: model, 8: kind, 11: org uuid, 15: profile, 21: unix ts}`.
 * Field 6 names the model that actually produced the block — a concrete
 * snapshot (`claude-haiku-4-5-20251001`) or an internal codename
 * (`numbat-v6-…`) — which lets a caller notice a gateway serving something other
 * than the requested model. The v4 outer format (`CAQS…`) ships a header
 * without field 6; the decoder then yields nothing.
 * Field 8 names the block kind: `thinking` for reasoning, `narration` for the
 * user-facing prose the API converts into a thinking block when the model
 * writes it between tool calls (connector-text summarization).
 */

import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const OUTER_ENVELOPE_FIELD = 2;
const ENVELOPE_HEADER_FIELD = 1;
const HEADER_MODEL_FIELD = 6;
const HEADER_KIND_FIELD = 8;
const MAX_MODEL_ID_LENGTH = 128;
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const NARRATION_KIND = Buffer.from("narration");

/** Finds a length-delimited field, rejecting tags and lengths that exceed uint32. */
function lengthDelimitedField(message: Uint8Array, field: number): Uint8Array | undefined {
	let offset = 0;
	{
		const spin4 = (budget: number): Returned<Uint8Array | undefined> | Break | undefined => {
			if (!(offset < message.length)) return BREAK;
			let tag = 0;
			let shift = 0;
			let byte: number;
			{
				const spin = (budget2: number): Returned<Uint8Array | undefined> | Break | undefined => {
					if (offset >= message.length) return returning(undefined);
					byte = message[offset++];
					if (shift === 28 && byte > 0x0f) return returning(undefined);
					tag |= (byte & 0x7f) << shift;
					shift += 7;

					if (!(byte & 0x80)) return BREAK;
					return budget2 === 0 ? undefined : spin(budget2 - 1);
				};
				{
					const walked = unfold(() => spin(64));
					if (walked !== undefined && walked !== BREAK) return walked;
				}
			}
			const fieldNumber = tag >>> 3;
			const wireType = tag & 7;
			switch (wireType) {
				case 0: {
					{
						const spin2 = (budget3: number): Returned<Uint8Array | undefined> | Break | undefined => {
							if (offset >= message.length) return returning(undefined);
							byte = message[offset++];

							if (!(byte & 0x80)) return BREAK;
							return budget3 === 0 ? undefined : spin2(budget3 - 1);
						};
						{
							const walked1 = unfold(() => spin2(64));
							if (walked1 !== undefined && walked1 !== BREAK) return walked1;
						}
					}
					break;
				}
				case 1:
					offset += 8;
					break;
				case 2: {
					let length = 0;
					shift = 0;
					{
						const spin3 = (budget4: number): Returned<Uint8Array | undefined> | Break | undefined => {
							if (offset >= message.length) return returning(undefined);
							byte = message[offset++];
							if (shift === 28 && byte > 0x0f) return returning(undefined);
							length |= (byte & 0x7f) << shift;
							shift += 7;

							if (!(byte & 0x80)) return BREAK;
							return budget4 === 0 ? undefined : spin3(budget4 - 1);
						};
						{
							const walked2 = unfold(() => spin3(64));
							if (walked2 !== undefined && walked2 !== BREAK) return walked2;
						}
					}
					length >>>= 0;
					if (length > message.length - offset) return returning(undefined);
					if (fieldNumber === field) return returning(message.subarray(offset, offset + length));
					offset += length;
					break;
				}
				case 5:
					offset += 4;
					break;
				default:
					return returning(undefined);
			}

			return budget === 0 ? undefined : spin4(budget - 1);
		};
		{
			const walked3 = unfold(() => spin4(64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	return undefined;
}

/**
 * Cleartext header of an Anthropic thinking signature, or undefined when malformed or absent.
 * No upper length bound: the signature grows with its block, and a long reply's
 * narration signature runs past 13k characters.
 */
function anthropicSignatureHeader(signature: string): Uint8Array | undefined {
	if (signature.length < 8) return undefined;
	let raw: Uint8Array;
	try {
		raw = Buffer.from(signature, "base64");
	} catch {
		return undefined;
	}
	const envelope = lengthDelimitedField(raw, OUTER_ENVELOPE_FIELD);
	if (!envelope) return undefined;
	return lengthDelimitedField(envelope, ENVELOPE_HEADER_FIELD);
}

/**
 * Model id embedded in an Anthropic thinking signature, or undefined when the
 * signature is malformed, uses a format without a cleartext header, or names
 * nothing resembling a model id.
 */
export function servedModelFromAnthropicSignature(signature: string): string | undefined {
	const header = anthropicSignatureHeader(signature);
	if (!header) return undefined;
	const modelBytes = lengthDelimitedField(header, HEADER_MODEL_FIELD);
	if (!modelBytes || modelBytes.length === 0 || modelBytes.length > MAX_MODEL_ID_LENGTH) return undefined;
	const model = Buffer.from(modelBytes).toString("utf8");
	return MODEL_ID_PATTERN.test(model) ? model : undefined;
}

/**
 * Whether an Anthropic thinking signature marks its block as narration: prose
 * the model addressed to the user between tool calls, which the API returns as
 * a thinking block. Only an exact `narration` kind matches; any other or
 * unreadable header stays reasoning.
 */
export function isAnthropicNarrationSignature(signature: string): boolean {
	const header = anthropicSignatureHeader(signature);
	if (!header) return false;
	const kind = lengthDelimitedField(header, HEADER_KIND_FIELD);
	return kind !== undefined && Buffer.from(kind).equals(NARRATION_KIND);
}

/**
 * Model id from an OpenRouter reasoning item — a `reasoning_details` entry on
 * chat completions or a Responses `reasoning` output item — which forwards the
 * upstream Anthropic signature as `{ format: "anthropic-claude-v1", signature }`.
 * Undefined for other formats.
 */
export function servedModelFromOpenRouterReasoning(item: unknown): string | undefined {
	if (!item || typeof item !== "object" || !("format" in item) || !("signature" in item)) return undefined;
	if (item.format !== "anthropic-claude-v1" || typeof item.signature !== "string") return undefined;
	return servedModelFromAnthropicSignature(item.signature);
}
