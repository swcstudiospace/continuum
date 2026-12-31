import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The web build is the compile proof for the shared source. The Lynx
// build consumes the same src/ through the Rspeedy toolchain with the
// element mapping in src/platform.ts; it is not wired here because the
// estate has no Lynx toolchain installed yet (W4 receipt, remainder R-1).
//
// The SDK runtime is the vendored source in vendor/sdk (committed,
// copied from si/flue packages/sdk/src — see the README's Develop
// section): the build is reproducible from this repository alone, and
// what ships is exactly the source under review. Type-checking
// resolves the same code's declarations through tsconfig paths
// (vendor/sdk/*.d.ts, refreshed by `pnpm run types:sdk`).
export default defineConfig({
	esbuild: { jsx: 'automatic' },
	resolve: {
		alias: {
			'@superintelligence-ai/sdk': fileURLToPath(
				new URL('./vendor/sdk/index.ts', import.meta.url),
			),
		},
	},
	build: { outDir: 'dist-web' },
});
