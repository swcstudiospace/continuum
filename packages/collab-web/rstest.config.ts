import { defineConfig } from "@rstest/core";

/**
 * Component tests run under Rstest, which executes on Node. Suites that need Bun APIs stay
 * `*.test.ts` and run under `bun test`.
 */
export default defineConfig({
	include: ["test/**/*.rstest.tsx"],
	tools: { swc: { jsc: { transform: { react: { runtime: "automatic" } } } } },
});
