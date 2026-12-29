// Browser relay tests the rename broke: recorded or asserted text that must not follow the line rules.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	// Chrome's recorded authenticator covers this exact path; renaming it changes the HMAC.
	{
		path: "packages/coding-agent/test/tools/browser-relay-chrome-prefs.test.ts",
		find: '\tpath: "/Users/can/.omp/browser-relay/extension",\n',
		replace:
			'\tpath: "/Users/can/.omp/browser-relay/extension", // rename:keep (recorded by Chrome; HOME-independent MAC input)\n',
	},
];

export const newFiles: { path: string; content: string }[] = [];
