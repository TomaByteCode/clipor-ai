# AGENTS.md

Instructions for AI coding agents working in this repository.

## Core Constraints

1. **Strict \$0 Budget**: Never add paid APIs, third-party SaaS integrations, API keys, or backend server dependencies.
2. **Browser-Only Processing**: All video processing, audio analysis, and AI inference must run client-side in the browser (e.g., WebCodecs, FFmpeg.wasm, Transformers.js, Web Workers, OPFS/IndexedDB).
3. **GitHub Pages Compatibility**:
   - The app must build to a purely static bundle (`dist/`).
   - Avoid server-side routing or assumptions that the app is served from `/` (use relative paths or Vite's `import.meta.env.BASE_URL`).
   - Account for GitHub Pages' lack of custom HTTP headers (`Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`) when choosing WASM/worker strategies.
4. **Minimal Dependencies**: Install only essential dependencies. Do not add heavy UI frameworks or unused packages without clear justification.

## Tech Stack & Commands

- **Stack**: Vite, React, TypeScript
- **Install**: `npm install`
- **Dev server**: `npm run dev`
- **Build & Type-check**: `npm run build` (must succeed cleanly before finishing any task)

## Code Conventions

- Keep components modular, strongly typed with TypeScript, and free of `any` where practical.
- Offload heavy media or AI computation to Web Workers so the main UI thread remains responsive.
- Clean up object URLs (`URL.revokeObjectURL`) and worker/WASM resources to prevent memory leaks when handling large video files.
