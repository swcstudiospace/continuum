import { defineConfig, type RsbuildPlugin } from "@rsbuild/core";
import { pluginMdx } from "@rsbuild/plugin-mdx";
import { pluginReact } from "@rsbuild/plugin-react";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import { SITE } from "./src/seo.ts";

/** A HAST node, as far as `headingIds` reads it. */
type HastNode = {
	type: string;
	tagName?: string;
	value?: string;
	properties?: Record<string, unknown>;
	children?: HastNode[];
};

/** Rehype plugin: GitHub-style `id`s on h2–h4 so docs `#section` links resolve. */
function headingIds() {
	const text = (node: HastNode): string =>
		node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(text).join("");
	return (tree: HastNode) => {
		const seen = new Map<string, number>();
		const walk = (node: HastNode) => {
			if (node.type === "element" && /^h[2-4]$/.test(node.tagName ?? "")) {
				const base = text(node)
					.toLowerCase()
					.trim()
					.replace(/[^\p{L}\p{N}\s_-]/gu, "")
					.replace(/\s/g, "-");
				const count = seen.get(base) ?? 0;
				seen.set(base, count + 1);
				node.properties = { ...node.properties, id: count ? `${base}-${count}` : base };
			}
			node.children?.forEach(walk);
		};
		walk(tree);
	};
}

/** Where the site is served from, with its trailing slash. */
const BASE = `${new URL(SITE).pathname}/`;

/** Fills the `%SITE%` and `%BASE%` placeholders of `index.html`. */
const siteUrl: RsbuildPlugin = {
	name: "site-url",
	setup(api) {
		api.modifyHTML(html => html.replaceAll("%SITE%", SITE).replaceAll("%BASE%", BASE));
	},
};

export default defineConfig({
	plugins: [
		siteUrl,
		pluginMdx({
			mdxLoaderOptions: {
				jsxImportSource: "react",
				providerImportSource: "@mdx-js/react",
				remarkPlugins: [remarkGfm, remarkFrontmatter, [remarkMdxFrontmatter, { name: "meta" }]],
				rehypePlugins: [headingIds],
			},
		}),
		pluginReact(),
	],
	server: { base: BASE },
	output: { assetPrefix: BASE, cleanDistPath: true },
	environments: {
		web: {
			source: { entry: { index: "./src/main.tsx" } },
			html: { template: "./index.html", title: "", meta: {} },
		},
		/* The prerender step imports this bundle; it is never served. */
		node: {
			source: { entry: { "entry-server": "./src/entry-server.tsx" } },
			output: { target: "node", module: true, emitAssets: false, distPath: { root: "dist-server", js: "" } },
		},
	},
});
