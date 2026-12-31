/**
 * `composer/status-line` corpus: the standalone status bar in every preset
 * (default, minimal, compact, full, custom, no hooks, transparent) through
 * composer placements, extension statuses and live modes.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createRoot, setNativeRenderingForTest, signal } from "@swcstudio/continuum-tui";
import { paintNode, staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { currentTheme, setCurrentTheme } from "@swcstudio/continuum-tui/theme/runtime";
import type { SymbolPreset } from "@swcstudio/continuum-tui/theme/schema";
import { getSegmentGalleryEntries } from "../../../src/cli/gallery-fixtures/segments";
import type { StatusLineSegmentId } from "../../../src/config/status-line-schema";
import { PHASE_LOOK, type SessionGraph } from "../../../src/continuum/phase-look";
import type { StatusFacts } from "../../../src/ui/status/facts";
import { effectiveStatusSettings, segmentView } from "../../../src/ui/status/segments";
import { createStatusLine, statusSegs } from "../../../src/ui/status/status-line";
import "../../../src/ui/styles/status";
import { ensureTheme } from "../../../src/ui/theme/service";
import type { StatusLineSettings } from "../../../src/modes/view-model/status-line/types";
import { corpusStatusFacts } from "./fixture";

describe("status segment gallery", () => {
	let restoreTheme: () => void;
	beforeEach(() => {
		const theme = currentTheme();
		restoreTheme = () => setCurrentTheme(theme);
		ensureTheme();
	});
	afterEach(() => restoreTheme());

	async function rows(id: StatusLineSegmentId, variant: number, preset: SymbolPreset): Promise<string[]> {
		setCurrentTheme(loadThemeSync("dark", { symbolPreset: preset }));
		const entry = getSegmentGalleryEntries().find(entry => entry.id === id);
		const sample = entry?.variants[variant];
		if (!sample) throw new Error(`Missing ${id} sample ${variant}`);
		return (await sample.render(100, false)).map(row => Bun.stripANSI(row).trim());
	}

	test.each(["nerd", "unicode", "ascii"] as const)(
		"draws cost and rewind indicators with the %s preset",
		async preset => {
			const { symbols } = loadThemeSync("dark", { symbolPreset: preset });
			const advisor = symbols.icon("advisor");
			const advisorCost = preset === "ascii" ? `0.08 ${advisor}` : `${advisor} 0.08`;
			const subscription = symbols.icon("subscription");
			const subscriptionUnit = preset === "nerd" ? `${subscription} ` : "S";
			expect(await rows("cost", 0, preset)).toEqual([`$0.42 ★ 2 + ${advisorCost}`]);
			expect(await rows("cost", 1, preset)).toEqual([subscription]);
			expect(await rows("cost", 2, preset)).toEqual([`${subscriptionUnit}0.38 (+1.27)`]);
			expect(await rows("tree", 0, preset)).toEqual([`${symbols.icon("worktree")} 3 ahead /tree`]);
		},
	);

	test("shows the selected child repository beside the workspace path", async () => {
		const { symbols } = loadThemeSync("dark", { symbolPreset: "nerd" });
		expect(await rows("path", 0, "nerd")).toEqual([`${symbols.icon("folder")} /workspace/continuum ↳ continuum`]);
	});

	test("shows extension statuses only in the isolated segment", async () => {
		const { symbols } = loadThemeSync("dark", { symbolPreset: "nerd" });
		expect(await rows("status", 0, "nerd")).toEqual([`Indexer ready${symbols.symbol("sep.dot")}Tests passing`]);
	});
});

test("compact automatic thinking distinguishes pending, low and high in the model prefix", () => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "unicode" }));
	const { symbols } = env.theme();
	const auto = symbols.symbol("thinking.autoPending");
	const settings: StatusLineSettings = {
		preset: "custom",
		leftSegments: ["model"],
		rightSegments: [],
		compactThinkingLevel: true,
	};
	createRoot(dispose => {
		try {
			const facts = signal<StatusFacts>({ ...corpusStatusFacts(), autoThinking: true });
			const { preview } = createStatusLine({
				settings: () => settings,
				facts,
				placement: () => ({ bar: "full", gap: false, autocomplete: false }),
			});
			const bar = preview(undefined);
			for (const level of [undefined, "low", "high"]) {
				facts.set({ ...facts(), autoResolvedLevel: level });
				const effort = level ? ` ${symbols.symbol(`thinking.${level}`).split(" ")[0]}` : "";
				expect(Bun.stripANSI(paintNode(env, bar, 40).rows[0] ?? "").trim()).toBe(`${auto}${effort} Opus`);
			}
		} finally {
			dispose();
		}
	});
});

test.each(["high", "persistent"])("compact pinned %s keeps its icon separated from the model name", level => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "nerd" }));
	const { symbols } = env.theme();
	const settings: StatusLineSettings = {
		preset: "custom",
		leftSegments: ["model"],
		rightSegments: [],
		compactThinkingLevel: true,
	};
	createRoot(dispose => {
		try {
			const { preview } = createStatusLine({
				settings: () => settings,
				facts: () => ({ ...corpusStatusFacts(), thinkingLevel: level }),
				placement: () => ({ bar: "full", gap: false, autocomplete: false }),
			});
			const bar = preview(undefined);
			const effort = symbols.symbol(`thinking.${level}`).split(" ")[0];
			expect(Bun.stripANSI(paintNode(env, bar, 40).rows[0] ?? "").trim()).toBe(`${effort} Opus`);
		} finally {
			dispose();
		}
	});
});

test("a queued compaction marks its target on the context gauge, dotting the share it cuts, else the context segment", () => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "unicode" }));
	const shrink = env.theme().symbols.symbol("context.shrink");
	const base: StatusFacts = {
		...corpusStatusFacts(),
		autoCompact: false,
		context: { tokens: 150_000, window: 200_000, percent: 75 },
	};
	createRoot(dispose => {
		try {
			const facts = signal(base);
			const queue = (pendingCompaction?: StatusFacts["pendingCompaction"]) =>
				facts.set({ ...base, pendingCompaction });
			const settings = signal<StatusLineSettings>({
				preset: "custom",
				leftSegments: ["model"],
				rightSegments: ["context_pct"],
				contextLine: "embedded",
			});
			const { preview } = createStatusLine({
				settings,
				facts,
				placement: () => ({ bar: "none", gap: false, autocomplete: false }),
			});
			const band = preview("top-band");
			const gauge = () => Bun.stripANSI(paintNode(env, band, 60).rows[0] ?? "");

			// 150k of 200k used, the target 50k: the mark a quarter in, the used half past it dotted.
			queue({ method: "spotlight", reason: "idle-timeout", targetTokens: 50_000 });
			expect(gauge()).toMatch(new RegExp(`─{9}${shrink}┄{18}75%─+200K`));
			// No target (a summary): the mark ends the fill.
			queue({ method: "remote" });
			expect(gauge()).toMatch(new RegExp(`─{27}${shrink}75%─+200K`));
			// Already under its target: marked there, nothing dotted.
			queue({ method: "shake", targetTokens: 200_000 });
			expect(gauge()).toMatch(new RegExp(`─{28}75%─+${shrink}200K`));
			queue(undefined);
			expect(gauge()).not.toContain(shrink);

			// Without the gauge carrying the context, its segment takes the mark.
			settings.set({ ...settings(), contextLine: "percentage" });
			queue({ method: "spotlight", targetTokens: 50_000 });
			expect(gauge()).toMatch(new RegExp(`75\\.0%/200K ${shrink}`));
		} finally {
			dispose();
		}
	});
});

test("the draft's mode takes the brand's place, or leads a bar without one; natively the brand stays", () => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "unicode" }));
	const { symbols } = env.theme();
	const brand = symbols.icon("continuum");
	const facts: StatusFacts = { ...corpusStatusFacts(), draft: { kind: "btw" } };
	const keys = (leftSegments: StatusLineSegmentId[]) =>
		statusSegs({ preset: "custom", leftSegments, rightSegments: [] }, facts).map(seg => seg.key);
	expect(keys(["model", "pi"])).toEqual(["model", "pi"]);
	expect(keys(["model", "path"])).toEqual(["draft", "model", "path"]);

	createRoot(dispose => {
		try {
			const shown = signal(facts);
			const line = (leftSegments: StatusLineSegmentId[]) => {
				const { preview } = createStatusLine({
					settings: () => ({ preset: "custom", leftSegments, rightSegments: [] }),
					facts: shown,
					placement: () => ({ bar: "full", gap: false, autocomplete: false }),
				});
				const bar = preview(undefined);
				return () => paintNode(env, bar, 60).rows[0] ?? "";
			};
			const raw = line(["pi", "model"]);
			const row = () => Bun.stripANSI(raw());
			const unbranded = line(["model"]);
			expect(row()).toMatch(/^ ?btw\W+Opus/);
			expect(Bun.stripANSI(unbranded())).toMatch(/^ ?btw\W+Opus/);
			shown.set({ ...facts, draft: { kind: "tangent", id: "a1b2" } });
			expect(row()).toMatch(/^ ?⑂ a1b2\W+Opus/);
			shown.set({ ...facts, draft: undefined });
			expect(row().trimStart().startsWith(brand)).toBe(true);
			expect(Bun.stripANSI(unbranded())).toMatch(/^\W*Opus/);

			// Shells show their language's icon; a run kept from the model (`!!`, `$$`) is dimmed.
			const dimmed = (glyph: string) => raw().includes(`\x1b[2m${glyph}`);
			shown.set({ ...facts, draft: { kind: "python" } });
			expect(row().trimStart().startsWith(symbols.langIcon("python"))).toBe(true);
			expect(dimmed(symbols.langIcon("python"))).toBe(false);
			shown.set({ ...facts, draft: { kind: "bash", excluded: true } });
			expect(row().trimStart().startsWith(symbols.langIcon("bash"))).toBe(true);
			expect(dimmed(symbols.langIcon("bash"))).toBe(true);

			// Tern buds the composer's mode chip instead: its brand stays.
			setNativeRenderingForTest(true);
			try {
				expect(
					Bun.stripANSI(line(["pi", "model"])())
						.trimStart()
						.startsWith(brand),
				).toBe(true);
				expect(keys(["model", "path"])).toEqual(["model", "path"]);
			} finally {
				setNativeRenderingForTest(false);
			}
		} finally {
			dispose();
		}
	});
});

test("the brand hides the profile when its segment opts out", () => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "nerd" }));
	const facts = { ...corpusStatusFacts(), profile: "work" };
	const base: StatusLineSettings = { preset: "custom", leftSegments: ["pi"], rightSegments: [] };
	createRoot(dispose => {
		try {
			const settings = signal(base);
			const { preview } = createStatusLine({
				settings,
				facts: () => facts,
				placement: () => ({ bar: "full", gap: false, autocomplete: false }),
			});
			const bar = preview(undefined);
			const brand = env.theme().symbols.icon("continuum");
			expect(paintNode(env, bar, 40).rows.map(row => Bun.stripANSI(row).trim())).toEqual([`${brand}-work`]);
			settings.set({ ...base, segmentOptions: { pi: { showProfile: false } } });
			expect(paintNode(env, bar, 40).rows.map(row => Bun.stripANSI(row).trim())).toEqual([brand]);
		} finally {
			dispose();
		}
	});
});

test("the continuum preset leads with the graph and keeps phase for custom lines", () => {
	const facts = corpusStatusFacts();
	const graph: SessionGraph = {
		counts: { proposed: 0, active: 0, gated: 2, held: 0, landed: 3 },
		total: 5,
	};
	const withSession: StatusFacts = { ...facts, graph, session: { phase: "gated", count: 2 } };
	const shown = statusSegs({ preset: "continuum" }, withSession);
	expect(shown[0]?.key).toBe("graph");
	const spans = shown[0]?.spans.map(part => part.t).join("");
	expect(spans).toContain("2 gated");
	expect(spans).toContain("3 landed");
	expect(shown[0]?.tone).toBe("warning");
	const keys = (given: StatusFacts) => statusSegs({ preset: "continuum" }, given).map(seg => seg.key);
	// No graph recorded (the interface is off): the preset draws the rest, never the legacy phase segment.
	expect(keys(facts)).not.toContain("graph");
	expect(keys(facts)).not.toContain("phase");
	expect(keys(facts)).not.toContain("pi");
	expect(keys({ ...facts, graph })).not.toContain("phase");
	expect(keys({ ...facts, graph })).not.toContain("pi");
	// Custom lines can still show the graph and the legacy phase segment together.
	const custom = statusSegs({ preset: "custom", leftSegments: ["graph", "phase"], rightSegments: [] }, withSession);
	expect(custom.map(seg => seg.key)).toEqual(["graph", "phase"]);
	expect(custom[1]?.spans.map(part => part.t).join("")).toContain("2 gated");
});

test("the graph segment draws nonzero phase counts in phase order and color", () => {
	const previous = currentTheme();
	const theme = loadThemeSync("dark", { symbolPreset: "unicode" });
	setCurrentTheme(theme);
	try {
		const env = staticEnvironment(theme);
		const { symbols } = env.theme();
		const icon = symbols.icon("continuum");
		const graph: SessionGraph = {
			counts: { proposed: 0, active: 1, gated: 1, held: 0, landed: 2 },
			total: 4,
		};
		const facts: StatusFacts = { ...corpusStatusFacts(), graph };
		const settings: StatusLineSettings = { preset: "custom", leftSegments: ["graph"], rightSegments: [] };
		const activeGlyph = symbols.symbol(PHASE_LOOK.active.symbol);
		const gatedGlyph = symbols.symbol(PHASE_LOOK.gated.symbol);
		const landedGlyph = symbols.symbol(PHASE_LOOK.landed.symbol);
		const expected = `${activeGlyph} 1 active · ${gatedGlyph} 1 gated · ${landedGlyph} 2 landed`;
		const view = segmentView("graph", facts, effectiveStatusSettings(settings));
		expect(view?.spans.map(part => part.t).join("")).toBe(expected);
		expect(view?.icon).toBe("continuum");
		expect(view?.tone).toBeUndefined();
		expect(view?.look.pieces[0]).toEqual({ icon: "continuum", s: PHASE_LOOK.active.color });
		expect(view?.spans.find(part => part.t.includes(activeGlyph))?.s).toBe(PHASE_LOOK.active.color);
		expect(view?.spans.find(part => part.t.includes("1 active"))?.s).toBe(PHASE_LOOK.active.color);
		expect(view?.spans.find(part => part.t.includes("1 gated"))?.s).toBe(PHASE_LOOK.gated.color);
		expect(view?.spans.find(part => part.t.includes("2 landed"))?.s).toBe(PHASE_LOOK.landed.color);
		createRoot(dispose => {
			try {
				const { preview } = createStatusLine({
					settings: () => settings,
					facts: () => facts,
					placement: () => ({ bar: "full", gap: false, autocomplete: false }),
				});
				const bar = preview(undefined);
				const raw = paintNode(env, bar, 100).rows[0] ?? "";
				expect(Bun.stripANSI(raw).trim()).toBe(`${icon} ${expected}`);
				expect(raw).toContain(env.theme().fgSgr(PHASE_LOOK.active.color));
				expect(raw).toContain(env.theme().fgSgr(PHASE_LOOK.gated.color));
				expect(raw).toContain(env.theme().fgSgr(PHASE_LOOK.landed.color));
			} finally {
				dispose();
			}
		});
	} finally {
		setCurrentTheme(previous);
	}
});

test("the graph segment shows ready in dim before any call is recorded", () => {
	const previous = currentTheme();
	const theme = loadThemeSync("dark", { symbolPreset: "unicode" });
	setCurrentTheme(theme);
	try {
		const env = staticEnvironment(theme);
		const icon = env.theme().symbols.icon("continuum");
		const graph: SessionGraph = {
			counts: { proposed: 0, active: 0, gated: 0, held: 0, landed: 0 },
			total: 0,
		};
		const facts: StatusFacts = { ...corpusStatusFacts(), graph };
		const settings: StatusLineSettings = { preset: "custom", leftSegments: ["graph"], rightSegments: [] };
		const view = segmentView("graph", facts, effectiveStatusSettings(settings));
		expect(view?.spans.map(part => part.t).join("")).toBe("ready");
		expect(view?.spans.every(part => part.s === "dim")).toBe(true);
		expect(view?.spans.find(part => part.t.includes("ready"))?.s).toBe("dim");
		expect(view?.icon).toBe("continuum");
		expect(view?.look.pieces[0]).toEqual({ icon: "continuum", s: "dim" });
		expect(view?.title).toBe("Graph Phase Continuum: no calls recorded yet. /continuum opens the graph");
		createRoot(dispose => {
			try {
				const { preview } = createStatusLine({
					settings: () => settings,
					facts: () => facts,
					placement: () => ({ bar: "full", gap: false, autocomplete: false }),
				});
				const bar = preview(undefined);
				const raw = paintNode(env, bar, 100).rows[0] ?? "";
				expect(Bun.stripANSI(raw).trim()).toBe(`${icon} ready`);
				expect(raw).toContain(env.theme().fgSgr("dim"));
			} finally {
				dispose();
			}
		});
	} finally {
		setCurrentTheme(previous);
	}
});

test("the graph segment is hidden without a graph", () => {
	const settings: StatusLineSettings = { preset: "custom", leftSegments: ["graph"], rightSegments: [] };
	expect(segmentView("graph", corpusStatusFacts(), effectiveStatusSettings(settings))).toBeNull();
	expect(statusSegs(settings, corpusStatusFacts())).toEqual([]);
});

test("the graph segment falls back to ready when no phase count is present", () => {
	const previous = currentTheme();
	setCurrentTheme(loadThemeSync("dark", { symbolPreset: "unicode" }));
	try {
		const graph: SessionGraph = {
			counts: { proposed: 0, active: 0, gated: 0, held: 0, landed: 0 },
			total: 3,
		};
		const facts: StatusFacts = { ...corpusStatusFacts(), graph };
		const settings: StatusLineSettings = { preset: "custom", leftSegments: ["graph"], rightSegments: [] };
		const view = segmentView("graph", facts, effectiveStatusSettings(settings));
		expect(view?.spans.map(part => part.t).join("")).toBe("ready");
		expect(view?.icon).toBe("continuum");
		expect(view?.title).toBe("Graph Phase Continuum: no calls recorded yet. /continuum opens the graph");
	} finally {
		setCurrentTheme(previous);
	}
});

test("the graph segment title names the Graph Phase Continuum", () => {
	const previous = currentTheme();
	setCurrentTheme(loadThemeSync("dark", { symbolPreset: "unicode" }));
	try {
		const graph: SessionGraph = {
			counts: { proposed: 0, active: 1, gated: 0, held: 0, landed: 1 },
			total: 2,
		};
		const settings: StatusLineSettings = { preset: "custom", leftSegments: ["graph"], rightSegments: [] };
		const view = segmentView("graph", { ...corpusStatusFacts(), graph }, effectiveStatusSettings(settings));
		expect(view?.title).toMatch(/^Graph Phase Continuum: /);
		expect(view?.title).toContain("/continuum");
	} finally {
		setCurrentTheme(previous);
	}
});
