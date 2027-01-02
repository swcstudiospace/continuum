/** `continuum.interface` on the whole screen: the real interactive mode on an in-memory terminal. */
import { afterEach, beforeAll, beforeEach, expect, it } from "bun:test";
import * as path from "node:path";
import { Agent } from "@swcstudio/continuum-agent-core";
import { TempDir } from "@swcstudio/continuum-utils";
import { ModelRegistry } from "../../src/config/model-registry";
import { resetSettingsForTest, Settings } from "../../src/config/settings";
import { sessionCosmo } from "../../src/continuum/journal";
import { cfgContinuumInterface } from "../../src/continuum/settings";
import { InteractiveMode } from "../../src/modes/interactive-mode";
import { AgentSession } from "../../src/session/agent-session";
import { AuthStorage } from "../../src/session/auth-storage";
import { SessionManager } from "../../src/session/session-manager";
import { initTheme } from "../../src/ui/theme/service";
import { createModeTerminal, type ModeTerminal } from "../helpers/mode-terminal";

let temp: TempDir;
let authStorage: AuthStorage;
let session: AgentSession;
let mode: InteractiveMode;
let term: ModeTerminal;

beforeAll(() => initTheme());

beforeEach(async () => {
	resetSettingsForTest();
	temp = TempDir.createSync("continuum-interface-");
	await Settings.init({ inMemory: true, cwd: temp.path() });
	// The input box and the bottom bar read the app's settings; the app's session shares them.
	cfgContinuumInterface.set(Settings.instance, true);
	authStorage = await AuthStorage.create(path.join(temp.path(), "auth.db"));
	const modelRegistry = new ModelRegistry(authStorage);
	const model = modelRegistry.find("anthropic", "claude-sonnet-4-5");
	if (!model) throw new Error("Expected the fixture model in the registry");
	session = new AgentSession({
		agent: new Agent({ initialState: { model, systemPrompt: ["Test"], tools: [], messages: [] } }),
		sessionManager: SessionManager.create(temp.path(), temp.path()),
		settings: Settings.isolated({ "continuum.interface": true }),
		modelRegistry,
	});
	term = createModeTerminal({ columns: 100, rows: 30 });
	mode = new InteractiveMode(session, "test", () => {}, undefined, undefined, undefined, term.frame);
});

afterEach(async () => {
	mode?.stop();
	await mode?.shell.stop();
	term?.dispose();
	await session?.dispose();
	authStorage?.close();
	temp?.removeSync();
	resetSettingsForTest();
});

it("docks the phase graph over the input box and follows the session's calls", async () => {
	await mode.init();
	const row = (text: string) => term.screen().findIndex(line => line.includes(text));
	expect(row("CONTINUUM")).toBe(-1);

	const node = sessionCosmo(session.sessionManager).open("call:t1");
	node.advance("ACTIVATE", { tool: "bash" });
	node.advance("GATE", { reason: "Wanda: ask" });
	await term.waitFor(() => row("bash gated") >= 0 && row("1 gated") >= 0);
	expect(row("CONTINUUM")).toBeGreaterThanOrEqual(0);
	expect(row("bash gated")).toBeGreaterThan(row("CONTINUUM"));

	mode.hud.phases.asking.set("t1");
	await term.waitFor(() => row("answer below") >= 0);
	// The input box is Continuum's: the rail down the rule and the field, the phase first on the line below.
	const rule = row("▎──");
	expect(rule).toBeGreaterThan(row("answer below"));
	const fieldRow = term.screen()[rule + 1] ?? "";
	expect(fieldRow.startsWith("▎")).toBe(true);
	const afterRail = fieldRow.slice(1);
	// Terminal capture trims trailing spaces on an empty row, so the separating
	// space after the rail is only present when the row has content.
	expect(afterRail === "" || afterRail.startsWith(" ")).toBe(true);
	expect(term.screen()[rule + 2]).toContain("gated ·");

	node.advance("GATE_APPROVE");
	node.advance("LAND", undefined, true);
	mode.hud.phases.asking.set(undefined);
	await term.waitFor(() => row("bash landed") >= 0 && row("1 landed") >= 0);

	// A reload (every session switch and tree move) rebuilds the same graph from the session.
	await mode.reloadTodos();
	await term.waitFor(() => row("bash landed") >= 0);

	// Turned off while running: the usual box and bar come back.
	cfgContinuumInterface.set(Settings.instance, false);
	// The isolated session settings hold their values as overrides.
	cfgContinuumInterface.override(session.settings, false);
	await term.waitFor(() => row("▎──") === -1 && row("1 landed") === -1 && row("CONTINUUM") === -1);
	expect(row("╰─")).toBeGreaterThanOrEqual(0);
});
