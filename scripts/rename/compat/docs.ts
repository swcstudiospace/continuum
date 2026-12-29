// Scripts and modules outside the CLI that write under the home config root: they follow the CLI's rule
// (`resolveConfigDirName`), so an install that only has `~/.omp` never gets an empty `~/.continuum` in front of it.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	// The rename itself is user-facing; changelogs are excluded from the rules, so this text is final.
	{
		path: "packages/coding-agent/CHANGELOG.md",
		find: "Update scripts and editor settings that run `omp`. Settings and sessions stay in `~/.omp`.\n",
		replace:
			"Update scripts and editor settings that run `omp`. Settings and sessions in an existing `~/.omp` keep being used.\n- Packages are now `@swcstudio/continuum-*`, Rust crates `continuum-*`, environment variables `CONTINUUM_*`, internal URLs `continuum://` and the config directory `~/.continuum`. An existing `~/.omp` directory, `OMP_*`/`PI_*` variables and extensions importing `@oh-my-pi/*` keep working.\n",
	},
	{
		path: "nix/home-manager.nix",
		find: '        run mkdir -p "$HOME/.omp/agent"\n        run install -m 600 ${configFile} "$HOME/.omp/agent/config.yml"',
		replace:
			'        configDir="$HOME/.continuum"\n        [ -e "$configDir" ] || [ ! -e "$HOME/.omp" ] || configDir="$HOME/.omp" # rename:keep\n        run mkdir -p "$configDir/agent"\n        run install -m 600 ${configFile} "$configDir/agent/config.yml"',
	},
	{
		path: "scripts/session-stats/sync.py",
		find: 'SESSIONS_ROOT = Path.home() / ".omp" / "agent" / "sessions"\nDB_PATH = Path.home() / ".omp" / "stats.db"',
		replace:
			'def _config_root() -> Path:\n    # ~/.continuum, or the earlier ~/.omp while only that one exists. (rename:keep)\n    current = Path.home() / ".continuum"\n    legacy = Path.home() / ".omp"  # rename:keep\n    return legacy if not current.exists() and legacy.exists() else current\n\n\nCONFIG_ROOT = _config_root()\nSESSIONS_ROOT = CONFIG_ROOT / "agent" / "sessions"\nDB_PATH = CONFIG_ROOT / "stats.db"',
	},
	{
		path: "scripts/session-stats/audit.ts",
		find: 'import * as os from "node:os";\n',
		replace: "",
	},
	{
		path: "scripts/session-stats/audit.ts",
		find: 'import { getAgentDbPath, isEnoent } from "@oh-my-pi/pi-utils";',
		replace: 'import { getAgentDbPath, getBaseConfigRoot, isEnoent } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "scripts/session-stats/audit.ts",
		find: 'const SESSIONS_ROOT = path.join(os.homedir(), ".omp", "agent", "sessions");',
		replace: 'const SESSIONS_ROOT = path.join(getBaseConfigRoot(), "agent", "sessions");',
	},
	{
		path: "scripts/session-stats/audit.ts",
		find: 'const CACHE_PATH = path.join(os.homedir(), ".omp", "stats-audit-cache.json");',
		replace: 'const CACHE_PATH = path.join(getBaseConfigRoot(), "stats-audit-cache.json");',
	},
	{
		path: "scripts/web-bench/bench.ts",
		find: 'import * as os from "node:os";\n',
		replace: "",
	},
	{
		path: "scripts/web-bench/bench.ts",
		find: 'import { isEnoent } from "@oh-my-pi/pi-utils";',
		replace: 'import { getBaseConfigRoot, isEnoent } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "scripts/web-bench/bench.ts",
		find: 'const root = path.join(os.homedir(), ".omp", "web-corpus");',
		replace: 'const root = path.join(getBaseConfigRoot(), "web-corpus");',
	},
];

export const newFiles: { path: string; content: string }[] = [];
