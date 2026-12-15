# Phase 3 — Shared platform contract

Phase 2 baseline is immutable in Git history: tested commit 77fec9d8848ffd6a262786d26da040ce1f405d3e; certification 71c2f5abe42aa9748620578a62bfa11465797f34. No change to the Windows C# engine, codecs, package builder, existing tests, themes or media. Source verification continues checking the original 41 files and additionally pins the certified tree with explicit reviewed frontend exceptions.

## Implemented

- app/platform.js: common request/notice API, correlation, monotonic progress, error handling, reserved-field protection and known-operation checks. Existing WebView2 messages and additional File objects are retained. The Windows host remains responsible for security and CHECK-only commands remain compiled out of production.
- app/editor.js: uses the adapter; existing rpc() and notice facade keep editing, playback, effects, updates and CHECK harness call sites intact. Missing runtime fails explicitly; no browser backend is silently substituted.
- Explicit worker and Tauri transport factories with mock tests. No network, arbitrary native command invocation or implicit filesystem permission. A future trusted bootstrap must select a real backend. Tauri File drop is intentionally rejected until native scoped grants exist.
- audio-core: dependency-free Rust contract scaffold, checked frame-to-byte ranges, existing session magic, rate, channels, undo and export constants. No DSP or session parser migrated yet.
- CI: host-neutral Node tests and offline Rust build/tests; original Windows workflow still runs native UI and package regression tests.

## Integration boundaries

Windows stays on WebView2/C# until parity. Tauri 2 for Windows and both Mac architectures will register exactly one `wavecut_request` command, validate operation-specific data and opaque file grants in Rust, authorize the local application origin, disable arbitrary shell/filesystem access, enforce cancellation and bounded input, and emit correlated progress. No CHECK-only command is authorized in new hosts. The browser worker receives {message,file}; replies use {seq,result,error} or {seq,percent}. Web Audio playback/recording stays in existing UI; worker owns future WASM PCM/DSP storage and codec processing, with user-selected File/Blob access, quota checks, CORS and offline support. Host bindings, packaging and actual WASM exports are not implemented yet. No Tauri or wasm-bindgen dependency is selected in this phase; pin reviewed versions in implementation phases.

Keep all 7 formats, WCV1 compatibility and current UI. Compare real outputs to certified Windows fixtures; native macOS, browsers and actual microphone remain unverified. No installers published, site deployed, or mobile development. Security and licensing release gates remain.
