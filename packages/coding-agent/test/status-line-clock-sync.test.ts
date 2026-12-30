/** Time segments arm and disarm the status-line clock while idle. */
import { afterEach, describe, expect, it, spyOn, vi } from "bun:test";
import { statusLineHost } from "@swcstudio/continuum-coding-agent/modes/status-line-host";
import { disposeStatusLines, statusLine, statusSession } from "./helpers/session-status-line";
import { bar, useInMemorySettings } from "./helpers/ucodingagen13";

useInMemorySettings();

afterEach(() => {
	disposeStatusLines();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const NOW = 1_000_000_000_000;

describe("status-line clock synchronization", () => {
	it("stops the clock when an idle line drops its time segment", () => {
		vi.useFakeTimers({ now: NOW });
		spyOn(statusLineHost, "getSettings").mockReturnValue(bar(["time"]));
		const line = statusLine(statusSession());
		const first = line.facts().now;
		vi.advanceTimersByTime(2_000);
		expect(line.facts().now - first).toBe(2_000);

		line.previewSettings(bar([]));
		const stoppedAt = line.facts().now;

		vi.advanceTimersByTime(2_000);

		expect(line.facts().now).toBe(stoppedAt);
	});
});
