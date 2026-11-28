import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Use relative base path so the static bundle works on GitHub Pages
// regardless of repository subpath.
export default defineConfig({
  plugins: [react()],
  base: './',
  worker: {
    format: 'es',
  },
  // Prevent Vite dev pre-bundling from re-optimizing WASM/AI packages mid-session
  // when loaded inside a Web Worker (which aborts the worker module fetch).
  optimizeDeps: {
    exclude: ['@huggingface/transformers', 'phonemizer'],
  },
});
