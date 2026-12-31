import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The web build is the compile proof for the shared source. The Lynx
// build consumes the same src/ through the Rspeedy toolchain with the
// element mapping in src/platform.ts; it is not wired here because the
// estate has no Lynx toolchain installed yet (W4 receipt, remainder R-1).
//
// The SDK is consumed from the sibling si/flue checkout's built dist
// (the estate layout: this repo and si/flue sit side by side under
// ~/src/repos). The alias keeps that dependency out of package.json —
// no lockfile entry names a machine-local path — and this is the one
// place the layout is assumed. Type-checking resolves the SDK's
// declarations through tsconfig paths (vendor/sdk, refreshed by
// `pnpm run types:sdk`).
export default defineConfig({
	esbuild: { jsx: 'automatic' },
	resolve: {
		alias: {
			'@superintelligence-ai/sdk': fileURLToPath(
				new URL('../../../si/flue/packages/sdk/dist/index.mjs', import.meta.url),
			),
		},
	},
	build: { outDir: 'dist-web' },
});
