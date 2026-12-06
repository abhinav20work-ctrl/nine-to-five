import { defineConfig, type Plugin } from 'vite';

/**
 * Rapier's "compat" package inlines its 3 MB WebAssembly binary as a 4 MB base64 string
 * inside the JS. That costs ~0.5 MB extra over the wire, blocks the main thread while it
 * is decoded, and stops the browser from compiling the wasm while it downloads.
 * The package also ships the identical binary as a file, so at build time we swap the
 * inline string for a URL to that file: wasm-bindgen's init then streams it with fetch().
 */
function rapierExternalWasm(): Plugin {
  // matches  base64.toByteArray("AGFzbQ…")  and an optional trailing .buffer
  const INLINE = /\b[\w$]+\.toByteArray\("[A-Za-z0-9+/=]{100000,}"\)(\.buffer)?/;
  return {
    name: 'rapier-external-wasm',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/@dimforge[\\/]rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return null;
      if (!INLINE.test(code)) this.error('rapier-external-wasm: inline wasm not found; the Rapier package layout changed');
      return {
        code: `import __rapierWasmUrl from './rapier_wasm3d_bg.wasm?url';\n` + code.replace(INLINE, '__rapierWasmUrl'),
        map: null,
      };
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [rapierExternalWasm()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // Keep the engine and physics in their own long-cached chunks.
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/@dimforge')) return 'rapier';
        },
      },
    },
  },
  server: { port: 5173 },
});
