import { each } from "@swcstudio/continuum-kernel/unfold";

export interface ToolsMarkdownBindings {
	tools: ReadonlyArray<{ description: string; name: string }>;
	/** Tools mounted as commands, listed after the active set. */
	mountedCommands?: ReadonlyArray<{ name: string; summary: string }>;
}

function escapeTableCell(value: string): string {
	return value
		.replace(/\|/g, "\\|")
		.replace(/\r?\n+/g, " ")
		.trim();
}

export function buildToolsMarkdown(bindings: ToolsMarkdownBindings): string {
	if (bindings.tools.length === 0 && !bindings.mountedCommands?.length) {
		return "No tools are currently visible to the agent.";
	}

	const rows: string[] = [];
	each(bindings.tools, tool => {
		const description = escapeTableCell(tool.description) || "No description provided.";
		rows.push(`| \`${tool.name}\` | ${description} |`);
	});
	each(bindings.mountedCommands ?? [], mounted => {
		rows.push(`| \`${mounted.name}\` | ${escapeTableCell(mounted.summary) || "No description provided."} |`);
	});

	return ["| Tool | Description |", "|------|-------------|", ...rows].join("\n");
}
