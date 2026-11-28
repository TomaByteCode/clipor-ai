# Clipor AI

A free, open-source, 100% browser-based AI video clipper. Everything runs locally in your browser with zero backend servers, zero paid APIs, and a strict \$0 operating budget.

## Key Principles

- **Strict \$0 Budget**: No paid APIs, no cloud inference, no subscriptions.
- **100% Browser-Based**: Video decoding, AI analysis, and clip export run locally on your device using modern Web APIs (WebCodecs, WebAssembly, Web Workers, WebGPU).
- **Privacy-First**: Your video files never leave your machine.
- **Static & GitHub Pages Compatible**: Builds to a static bundle (`dist/`) ready for GitHub Pages or any static host.

## Tech Stack

- **Framework**: React + TypeScript
- **Build Tool**: Vite
- **Planned Browser Processing**: WebCodecs / FFmpeg.wasm, local AI models via WebGPU/WASM (e.g., Transformers.js)

## Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Type-check and build for production
npm run build

# Preview production build locally
npm run preview
```

## GitHub Pages Deployment

The Vite configuration supports static deployment to GitHub Pages. When deploying to a project subpath (`https://<username>.github.io/<repo>/`), set the `base` option in `vite.config.ts` (or via `--base=/<repo>/` during `vite build`).

## License

MIT

## Current generator status

Browser-based narration and editable storyboard drafts are available. When AI storyboard output is invalid, a clearly labelled non-AI draft splits narration into timed scenes. Review AI facts and narration length. Voice synthesis, animation rendering and video export are not implemented yet.
