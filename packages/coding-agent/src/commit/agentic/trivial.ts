import type { CommitType } from "../../commit/types";
import { type Returned, first, returning } from "@swcstudio/continuum-kernel/unfold";

export interface TrivialChangeResult {
	isTrivial: true;
	type: CommitType;
	summary: string;
}

const WHITESPACE_ONLY_PATTERN = /^[-+][\t ]*$/;
const IMPORT_LINE_PATTERN = /^[-+]\s*(import\s|from\s|export\s.*from|require\(|module\.exports)/;
const EMPTY_LINE_PATTERN = /^[-+]\s*$/;

export function detectTrivialChange(diff: string): TrivialChangeResult | null {
	const lines = diff.split("\n");
	const changeLines = lines.filter(line => line.startsWith("+") || line.startsWith("-"));
	const contentLines = changeLines.filter(
		line => !line.startsWith("+++") && !line.startsWith("---") && !line.startsWith("@@"),
	);

	if (contentLines.length === 0) return null;

	if (isOnlyWhitespace(contentLines)) {
		return { isTrivial: true, type: "style", summary: "formatted code" };
	}

	if (isOnlyImports(contentLines)) {
		return { isTrivial: true, type: "style", summary: "reorganized imports" };
	}

	return null;
}

function isOnlyWhitespace(lines: string[]): boolean {
	{
		const walked = first(lines, (line): Returned<boolean> | undefined => {
			const content = line.slice(1);
			if (content.trim().length > 0 && !WHITESPACE_ONLY_PATTERN.test(line)) {
				return returning(false);
			}
		});
		if (walked) return walked.value;
	}
	return true;
}

function isOnlyImports(lines: string[]): boolean {
	{
		const walked1 = first(lines, (line): Returned<boolean> | undefined => {
			if (EMPTY_LINE_PATTERN.test(line)) return;
			if (!IMPORT_LINE_PATTERN.test(line)) {
				return returning(false);
			}
		});
		if (walked1) return walked1.value;
	}
	return true;
}
