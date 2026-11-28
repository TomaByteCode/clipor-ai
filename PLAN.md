# Project Plan

## Vision & Constraints

Build a free, open-source AI video clipper that runs entirely in the browser:
- **Strict \$0 budget**: No paid APIs, no external SaaS dependencies, no backend servers.
- **Client-side processing**: All media decoding, AI inference, and video encoding/clipping execute locally in the user's browser.
- **Static deployment**: Must build cleanly into static files compatible with GitHub Pages.

## Architecture Overview

- **UI Layer**: Vite + React + TypeScript.
- **Media Engine (Browser)**: WebCodecs API and/or single-threaded/worker-based `ffmpeg.wasm` (note: GitHub Pages does not send custom COOP/COEP headers natively, so prefer single-threaded WASM, WebCodecs, or a service-worker header shim if multi-threaded WASM is needed).
- **Local AI**: Browser-based models (e.g., Whisper via Transformers.js / ONNX Runtime Web, client-side audio energy/silence detection, scene-change detection).
- **Storage**: Ephemeral in-memory / OPFS (Origin Private File System) / IndexedDB for large local video files.

## Milestones

### Phase 1: Workspace Initialization (Current)
- [x] Initialize Vite + React + TypeScript project
- [x] Configure GitHub Pages-compatible static build
- [x] Document architecture, plan, and agent guidelines (`README.md`, `PLAN.md`, `AGENTS.md`)
- [x] Verify clean `npm run build`

### Phase 2: Media Ingestion & Playback
- [ ] Local file picker and drag-and-drop video loading
- [ ] HTML5 video player with frame/timecode navigation
- [ ] Client-side waveform and thumbnail strip generation

### Phase 3: Browser-Based AI Analysis
- [ ] Client-side silence and audio-peak detection
- [ ] Local speech-to-text transcription (WebGPU / WASM)
- [ ] Highlight / clip candidate scoring in a Web Worker

### Phase 4: Clipping & Export
- [ ] Interactive clip range editor
- [ ] Browser-based video trimming and export (MP4/WebM)
- [ ] Direct file download to user's device

### Phase 5: GitHub Pages CI/CD & Polish
- [ ] GitHub Actions workflow for automated GitHub Pages deployment
- [ ] Performance tuning and memory management for large videos
