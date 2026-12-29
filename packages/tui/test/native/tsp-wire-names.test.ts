// Tern is not ours: it styles by the upstream program name, which only the wire carries.
import { describe, expect, it } from "bun:test";
import { encodeHelloQuery, encodeTsp, parseTspApc } from "@swcstudio/continuum-tui/native/apc";

describe("TSP wire names", () => {
	it("sends the names Tern knows for roles, the builtin image and the app, leaving user text alone", () => {
		const text = 'see continuum.md, "role":"continuum.x"';
		const body = JSON.stringify({ role: "continuum.session", builtin: "continuum", text });
		expect(JSON.parse(parseTspApc(encodeTsp("f", body))!.body)).toEqual({
			role: "omp.session",
			builtin: "omp",
			text,
		});
		expect(JSON.parse(parseTspApc(encodeHelloQuery())!.body).app).toBe("omp");
	});

	it("sends stylesheet role selectors under the names Tern styles, leaving other CSS text alone", () => {
		const css = `[data-role="continuum.a"] > [data-role^='continuum.b'] { content: "continuum.md" }`;
		const sent = parseTspApc(encodeTsp("s", JSON.stringify({ css })))!.body;
		expect(JSON.parse(sent).css).toBe(`[data-role="omp.a"] > [data-role^='omp.b'] { content: "continuum.md" }`);
	});
});
