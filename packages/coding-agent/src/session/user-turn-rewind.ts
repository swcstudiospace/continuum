import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { ImageContent } from "@swcstudio/continuum-ai";
import { isFsError, isRecord, logger } from "@swcstudio/continuum-utils";
import type { RichText } from "@swcstudio/continuum-wire";
import { type LocalProtocolOptions, resolveLocalUrlToPath } from "../internal-urls/local-protocol";
import { imageAttachmentSource, tagImageAttachmentSource } from "../utils/image-source";
import {
	IMAGE_ATTACHMENT_TYPE,
	isUserCompanionNotice,
	readMessageRichText,
	VIDEO_ATTACHMENT_TYPE,
} from "./queued-messages";
import type { SessionManager } from "./session-manager";
import {
	imageContent,
	isUserRequestEntry,
	type TranscriptEntryLike,
	transcriptEntryMessage,
	userTurnDraft,
} from "./transcript/transcript-entry";
import { type Break, BREAK, eachAsync, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface RewoundUserTurn {
	parentId: string | null;
	text: string;
	richText: RichText | undefined;
	images: ImageContent[];
}

/**
 * The branch ends before the request's first prelude. Source paths travel back to the editor
 * on the images they describe, not as messages in the conversation preceding the draft.
 */
export function userTurnForRewind(session: SessionManager, entry: TranscriptEntryLike): RewoundUserTurn {
	const request = transcriptEntryMessage(entry);
	const images: ImageContent[] =
		request?.role === "user" || request?.role === "custom" ? imageContent(request.content) : [];
	let parentId = entry.parentId;
	let cursor = parentId;

	{
		const spin = (budget: number): Break | undefined => {
			if (!(cursor !== null)) return BREAK;
			const row = session.getEntry(cursor);
			if (!row) return BREAK;
			cursor = row.parentId;
			// Non-message bookkeeping may land between a prelude and its user. Never cross a
			// conversation boundary, an earlier request, or a known trailer of the previous turn.
			if (
				row.type === "message" ||
				row.type === "reset_boundary" ||
				row.type === "compaction" ||
				row.type === "branch_summary"
			) {
				return BREAK;
			}
			if (row.type !== "custom_message" || row.excludeFromContext)
				return budget === 0 ? undefined : spin(budget - 1);
			if (row.display || row.promptPrelude === false || (row.attribution === "user" && isUserRequestEntry(row))) {
				return BREAK;
			}
			// Queued requests and older transcripts have typed companions. Other hidden rows
			// (e.g. catalog notices between an attachment and its user) do not move the cut alone.
			if (!row.promptPrelude && !isUserCompanionNotice(row)) return budget === 0 ? undefined : spin(budget - 1);
			parentId = row.parentId;
			if (row.customType !== IMAGE_ATTACHMENT_TYPE && row.customType !== VIDEO_ATTACHMENT_TYPE)
				return budget === 0 ? undefined : spin(budget - 1);
			// An older, already-rewound journal can have two notices for image #1. Never attach
			// a stale path to a replacement whose image had no source of its own.
			if (Date.parse(row.timestamp) !== request?.timestamp) return budget === 0 ? undefined : spin(budget - 1);
			const details = row.details;
			if (!isRecord(details) || typeof details.index !== "number" || typeof details.path !== "string")
				return budget === 0 ? undefined : spin(budget - 1);
			const index = details.index - 1;
			const image = images[index];
			if (image && !imageAttachmentSource(image)) {
				const kind = row.customType === VIDEO_ATTACHMENT_TYPE ? "video" : "image";
				const keptPath = typeof details.keptPath === "string" ? details.keptPath : undefined;
				const videoId = typeof details.videoId === "string" ? details.videoId : undefined;
				images[index] = tagImageAttachmentSource(image, details.path, kind, { keptPath, videoId });
			}

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}

	return {
		parentId,
		text: userTurnDraft(entry) ?? "",
		richText: request ? readMessageRichText(request) : undefined,
		images,
	};
}

async function copyLocalUrl(
	url: string,
	previous: LocalProtocolOptions,
	current: SessionManager,
	next: LocalProtocolOptions,
	state: { flushed: boolean },
): Promise<boolean> {
	if (!url.startsWith("local://")) return true;
	const from = resolveLocalUrlToPath(url, previous);
	const to = resolveLocalUrlToPath(url, next);
	if (from === to) return true;
	if (!state.flushed) {
		// A non-root fork may already be copying this file with its retained artifacts.
		await current.flush();
		state.flushed = true;
	}
	try {
		await fs.mkdir(path.dirname(to), { recursive: true });
		await fs.copyFile(from, to, fs.constants.COPYFILE_EXCL);
		return true;
	} catch (error) {
		if (!isFsError(error)) throw error;
		if (error.code === "EEXIST") return true;
		// The branch already switched. A missing or unreadable original must not cost the user the draft.
		if (error.code !== "ENOENT") {
			logger.warn("Could not carry the rewound attachment's source file", { url, code: error.code });
		}
		return false;
	}
}

/**
 * A branch retry can keep a clipboard original (or kept video copy) even when it branches before
 * the very first entry, or when `local://` lives outside the journal directory (`--no-session`
 * or a long Windows path). Transfer only the files belonging to the restored draft.
 */
export async function carryDraftImageFiles(
	images: ImageContent[],
	previous: LocalProtocolOptions,
	current: SessionManager,
): Promise<void> {
	const next: LocalProtocolOptions = {
		getSessionId: () => current.getSessionId(),
		getArtifactsDir: () => current.getArtifactsDir(),
	};
	const state = { flushed: false };
	await eachAsync(images.entries(), async ([index, image]) => {
		const source = imageAttachmentSource(image);
		if (!source) return;
		if (!(await copyLocalUrl(source.path, previous, current, next, state))) {
			images[index] = { type: "image", data: image.data, mimeType: image.mimeType };
			return;
		}
		if (
			source.keptPath &&
			source.keptPath !== source.path &&
			!(await copyLocalUrl(source.keptPath, previous, current, next, state))
		) {
			images[index] = tagImageAttachmentSource(image, source.path, source.kind, { videoId: source.videoId });
		}
	});
}
