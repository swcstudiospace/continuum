// The ACP test compares a sorted tool list against a literal one: `continuum_…` sorts before
// `delayed`, where `omp_…` sorted after it, so the literal lists the disk server first.
export const edits: { path: string; find: string; replace: string }[] = [
	{
		path: "packages/coding-agent/test/acp-agent.test.ts",
		find: "\t\t\t\t`mcp__delayed_${DELAYED_MCP_TOOL_NAME}`,\n\t\t\t\t`mcp__omp_acp_disk_16783_${DELAYED_MCP_TOOL_NAME}`,\n",
		replace:
			"\t\t\t\t`mcp__omp_acp_disk_16783_${DELAYED_MCP_TOOL_NAME}`,\n\t\t\t\t`mcp__delayed_${DELAYED_MCP_TOOL_NAME}`,\n",
	},
];

export const newFiles: { path: string; content: string }[] = [];
