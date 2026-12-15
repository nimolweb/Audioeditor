# Wavecut v1.3.0 — architecture preparation (not a working port)

## Design
Keep original `app/` HTML/CSS/vanilla JS, both themes and original Windows `desktop/` untouched until parity. Use a shared adapter contract rather than copy each UI. No React, Electron, cloud services or account system. Desktop uses Rust/Tauri 2 on Windows x64, Intel macOS and Apple Silicon macOS. Browser uses WebAssembly in a dedicated worker, Web Audio API for playback and microphone capture, OPFS with explicit fallback/storage limits. No remote audio processing.

## Planned boundaries
- `audio-core/`: dependency-light Rust timeline, checked clip ranges, immutable stereo float32 PCM 48 kHz, DSP, session codec.
- `src-tauri/`: app-only IPC, native file dialogs, path grants, scratch storage, cancellation, scoped capabilities, FFmpeg sidecar and RNNoise bindings. Do not expose arbitrary commands/paths.
- `web/`: browser host adapter, worker, user-selected File/Blob downloads, microphone permissions, local storage and quota checks. No Tauri runtime dependency in web.
- `wasm/`: Rust bindings and approved codec/DSP builds; use bounded transfers and avoid full-file copies where possible.
- `app/`: shared interface (current bridge is window.chrome.webview; leave original unchanged until parity tests). Keep Ctrl shortcuts on Windows, add Cmd equivalents on macOS.
- `tests/`: preserve Windows tests, add golden fixture comparisons, browser and native acceptance.

## Contract
Existing bridge uses seq/op requests and result/error/progress replies. Preserve these semantics. New platform adapter should validate operations and structured parameters, return promise results, report monotonic progress, support explicit cancellation, preserve user decisions around paths. Desktop and browser handle file inputs differently: desktop grants opaque handles after user selection, browser accepts File objects, never trusts raw paths from JS.
Commands in original Main.cs: updateInfo, updateBrowse, updateCancel, updateCheck, updateSave, state, ready, cancel, release, pcm, peaks, recStart, recBlock, recCancel, recFinish, url, demo, open, startup, drop, export, save, effect. CHECK-only commands shot/compact/done are forbidden in production. Update operations for desktop need signed releases; browser deployment/update is distinct and not enabled.
Maintain WCV1 little-endian header length + UTF-8 JSON + rendered interleaved stereo float32 payload; 48kHz, 8 bytes/frame. Reject malformed headers, unsafe sizes and invalid ranges. Maintain 80 undo steps and current selection/history semantics.
For RNNoise maintain independent channel states, strength mix and measure latency (original 480 samples/frame, 960 sample delay); never assume another library build has identical delay. Existing filters include rubberband tempo/pitch, compressor, limiter, EQ, reverb, delay, manual noise reduction, trim silence and normalization. Compare actual output against Windows golden files.
Codec target: WAV 16/24-bit, MP3, FLAC, M4A AAC, Ogg Vorbis, Opus; metadata and sample rates preserved where codec supports them. Browser codec and file-size limits must be explicit, not silently omit functionality.

## Acceptance stages
1. Original Windows build with restore.ps1, build.ps1 and supplied tests; no publication.
2. Inventory actual executable operations, effect parameters, UI states and fixtures.
3. Implement Rust core with unit/fuzz tests and session parity; no UI replacement yet.
4. Implement least-privilege Tauri bridge and host-specific dialogs, microphone and path handling. Run Windows x64 and macOS Intel/ARM64 tests. Sign/notarize if distribution approved.
5. Implement web worker/codec path, quota/cancellation, Safari/Firefox/Chromium tests, offline shell. CORS errors for URL import; no proxy to bypass CORS. SharedArrayBuffer/threads require compatible cross-origin isolation; single-thread fallback to be assessed.
6. Compare both themes at original reference dimensions and smaller windows; test all controls and original codec/effect behavior.
7. Produce unpublished MSI, ZIP, Intel DMG, ARM64 DMG and web ZIP, SHA-256, SBOM, licenses. No release/deploy until approval. Mobile is out of scope.

No dependencies were installed, no Rust/Tauri crate versions selected or compiled, and no native bridge or WASM codec implementation is claimed in Phase 1.
