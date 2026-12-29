import { describe, expect, it } from "bun:test";
import { canonicalJson, decide, digest, effectOf } from "../src/wanda";

describe("effects", () => {
	it("treats an MCP tool as external unless its server says it only reads", () => {
		expect(effectOf({ external: {} })).toBe("external");
		expect(effectOf({ tier: "read", external: { readOnly: false } })).toBe("external");
		expect(effectOf({ external: { readOnly: true } })).toBe("read");
		expect(effectOf({})).toBe("execute");
	});
});

describe("decide", () => {
	it("allows everything under the empty policy", () => {
		expect(decide({}, "bash", "execute")).toEqual({ decision: "allow" });
	});

	it("prefers a tool's own rule over the wildcard", () => {
		const policy = { rules: { "*": "deny", read: "allow", bash: "ask" } } as const;
		// A rule read from a hand-edited file may hold any string; only `allow` and `ask` let a call through.
		const mistyped = { rules: { bash: "denied" } } as unknown as Parameters<typeof decide>[0];
		expect(decide(mistyped, "bash", "execute").decision).toBe("deny");
		expect(decide(policy, "read", "read").decision).toBe("allow");
		expect(decide(policy, "bash", "execute").decision).toBe("ask");
		expect(decide(policy, "write", "write").decision).toBe("deny");
		// A tool name must not read an inherited object property as its rule.
		expect(decide({ rules: {} }, "constructor", "read").decision).toBe("allow");
	});

	it("blocks every non-read effect in plan mode, whatever the rules allow", () => {
		const policy = { plan: true, rules: { write: "allow", mcp__db_query: "ask" } } as const;
		expect(decide(policy, "write", "write").decision).toBe("deny");
		expect(decide(policy, "mcp__db_query", "external").decision).toBe("deny");
		expect(decide(policy, "read", "read").decision).toBe("allow");
	});

	it("denies an unknown MCP tool on a closed surface, even with a wildcard allow", () => {
		const policy = { tools: ["read"], rules: { "*": "allow" } } as const;
		expect(decide(policy, "mcp__unknown_tool", "external")).toMatchObject({ decision: "deny" });
		expect(decide(policy, "read", "read").decision).toBe("allow");
	});
});

describe("receipts", () => {
	it("digests equal arguments equally and different ones differently", () => {
		expect(digest({ b: [1, { d: 2, c: 3 }], a: undefined })).toBe(digest({ b: [1, { c: 3, d: 2 }] }));
		expect(digest({ path: "a" })).not.toBe(digest({ path: "b" }));
		expect(canonicalJson(undefined)).toBe("null");
	});
});
