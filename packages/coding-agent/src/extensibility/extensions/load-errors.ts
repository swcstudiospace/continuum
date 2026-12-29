import { replaceTabs, truncateToWidth } from "../../utils/text-width";
import { shortenPath, TRUNCATE_LENGTHS } from "../../utils/render-utils";
import type { LoadExtensionsResult } from "./types";
import { each } from "@swcstudio/continuum-kernel/unfold";

/** Formats extension load failures for user-visible startup diagnostics. */
export function formatExtensionLoadNotifications(errors: LoadExtensionsResult["errors"]): string[] {
	const messages: string[] = [];
	each(errors, ({ path, error }) => {
		const displayPath = truncateToWidth(replaceTabs(shortenPath(path)), TRUNCATE_LENGTHS.CONTENT);
		const displayError = truncateToWidth(replaceTabs(error.replace(/\s+/g, " ").trim()), TRUNCATE_LENGTHS.LONG);
		messages.push(`Failed to load extension ${displayPath}: ${displayError}`);
	});
	return messages;
}
