// Spotlight is a Stencil endpoint, so it is sent PARTNER_USER_AGENT (protocol-ids.ts): its
// wire test must keep expecting upstream's name in User-Agent.
export const edits: { path: string; find: string; replace: string }[] = [
	{
		path: "packages/coding-agent/test/spotlight/wire.test.ts",
		find: 'expect(sent[0]).toStartWith("omp/");',
		replace: 'expect(sent[0]).toStartWith("omp/"); // rename:keep',
	},
];

export const newFiles: { path: string; content: string }[] = [];
