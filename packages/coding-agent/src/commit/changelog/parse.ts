import type { UnreleasedSection } from "../../commit/types";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const UNRELEASED_PATTERN = /^##\s+\[?Unreleased\]?/i;
const SECTION_PATTERN = /^###\s+(.*)$/;

export function parseUnreleasedSection(content: string): UnreleasedSection {
	const lines = content.split("\n");
	const startIndex = lines.findIndex(line => UNRELEASED_PATTERN.test(line.trim()));
	if (startIndex === -1) {
		throw new Error("No [Unreleased] section found in changelog");
	}

	let endIndex = lines.length;
	{
		let cursor = startIndex + 1;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			if (lines[i]?.startsWith("## ")) {
				endIndex = i;
				return BREAK;
			}

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}

	const sectionLines = lines.slice(startIndex + 1, endIndex);
	const entries: Record<string, string[]> = {};
	let currentSection: string | null = null;
	each(sectionLines, line => {
		const sectionMatch = line.match(SECTION_PATTERN);
		if (sectionMatch) {
			currentSection = sectionMatch[1]?.trim() || null;
			if (currentSection) {
				entries[currentSection] = entries[currentSection] ?? [];
			}
			return;
		}

		if (!currentSection) return;
		const trimmed = line.trim();
		if (!trimmed.startsWith("-")) return;
		const entry = trimmed.replace(/^[-*]\s*/, "");
		if (entry) {
			entries[currentSection]?.push(entry);
		}
	});

	return { startLine: startIndex, endLine: endIndex, entries };
}
