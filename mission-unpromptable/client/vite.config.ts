import { defineConfig } from 'vite';

// The web build is the compile proof for the shared source. The Lynx
// build consumes the same src/ through the Rspeedy toolchain with the
// element mapping in src/platform.ts; it is not wired here because the
// estate has no Lynx toolchain installed yet (W4 receipt, remainder R-1).
export default defineConfig({
	esbuild: { jsx: 'automatic' },
	build: { outDir: 'dist-web' },
});
