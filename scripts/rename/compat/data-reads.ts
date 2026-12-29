// Data and processes left by releases under the earlier name: session archives, GitLab MR branch
// config, Wayland portal tokens and browser-relay launchers stay readable. The relay wire names
// themselves are kept by PROTECTED spans in `rules.ts`.
// Anchors are exact BASE text; `rename:keep` lines hold the legacy names that must survive.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	{
		path: "packages/coding-agent/src/session/session-transfer.ts",
		find: "\tconst { version, id, cwd, omp } = value;\n",
		replace:
			"\tconst { version, id, cwd } = value;\n\t// Archives packed by releases under the earlier name carry their version as `omp`. rename:keep\n\tconst legacyVersion = value.omp; // rename:keep\n\tconst omp = value.omp ?? legacyVersion;\n",
	},
	{
		path: "packages/coding-agent/src/tools/gl-mr-checkout.ts",
		find: "\t\t\tconst recordedProject = (await repository.configGet(`${configPrefix}ompMrProject`, signal))?.toLowerCase();\n",
		replace:
			"\t\t\t// Branches checked out by releases under the earlier name carry that spelling of the MR keys.\n\t\t\tconst recordedProject = (\n\t\t\t\t(await repository.configGet(`${configPrefix}ompMrProject`, signal)) ??\n\t\t\t\t(await repository.configGet(`${configPrefix}ompMrProject`, signal)) // rename:keep\n\t\t\t)?.toLowerCase();\n",
	},
	{
		path: "packages/coding-agent/src/tools/gl-mr-checkout.ts",
		find: "\tconst [headRef, pushRemote, remote, mrUrl, recordedProject, recordedSourceProject] = await Promise.all([\n\t\trepository.configGet(`${configPrefix}ompMrHeadRef`, signal),\n\t\trepository.configGet(`${configPrefix}pushRemote`, signal),\n\t\trepository.configGet(`${configPrefix}remote`, signal),\n\t\trepository.configGet(`${configPrefix}ompMrUrl`, signal),\n\t\trepository.configGet(`${configPrefix}ompMrProject`, signal),\n\t\trepository.configGet(`${configPrefix}ompMrSourceProject`, signal),\n\t]);\n",
		replace:
			'\tconst mrConfig = async (field: string) =>\n\t\t(await repository.configGet(`${configPrefix}ompMr${field}`, signal)) ??\n\t\t(await repository.configGet(`${configPrefix}ompMr${field}`, signal)); // rename:keep\n\tconst [headRef, pushRemote, remote, mrUrl, recordedProject, recordedSourceProject] = await Promise.all([\n\t\tmrConfig("HeadRef"),\n\t\trepository.configGet(`${configPrefix}pushRemote`, signal),\n\t\trepository.configGet(`${configPrefix}remote`, signal),\n\t\tmrConfig("Url"),\n\t\tmrConfig("Project"),\n\t\tmrConfig("SourceProject"),\n\t]);\n',
	},
	{
		path: "crates/natives/src/desktop/linux/wayland/portal.rs",
		find: "/// Resolves the `omp` state directory (`$XDG_STATE_HOME/omp` or\n/// `~/.local/state/omp`) that holds portal tokens.\n",
		replace:
			"/// Resolves the state directory (under `$XDG_STATE_HOME` or `~/.local/state`)\n/// that holds portal tokens. It keeps the earlier name, so saved restore tokens\n/// stay readable and the orphaned one is still found.\n",
	},
	{
		path: "crates/natives/src/desktop/linux/wayland/portal.rs",
		find: '\tSome(base.join("omp"))\n',
		replace: '\tSome(base.join("omp")) // rename:keep\n',
	},
	{
		path: "packages/coding-agent/src/tools/browser/relay/native-host-manifest.ts",
		find: "\treturn pickLauncherEnv(values);\n",
		replace:
			"\t// Launchers written before the rename export the earlier spellings.\n\tvalues.CONTINUUM_CONFIG_DIR ??= values.PI_CONFIG_DIR; // rename:keep\n\tvalues.CONTINUUM_NATIVES_DIR ??= values.PI_NATIVES_DIR; // rename:keep\n\treturn pickLauncherEnv(values);\n",
	},
];

export const newFiles: { path: string; content: string }[] = [];
