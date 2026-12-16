# Phase 4.6 — Rust RNNoise voice cleanup

The [Phase 4.5 certification](PHASE-4.5-CERTIFICATION.md) places voice cleanup before codec migration. Phase 4.7 covers local import and export. Phase 4.8 covers the full Rust engine review. The original desktop app still runs its certified C# engine.

## Signal path

The safe audio core accepts a channel factory. Each render gets two independent states for the entire selection. At 48 kHz it reads 480 stereo frames at a time, scales the wet input into signed 16-bit amplitude units, and retains two dry blocks to align the blend. The 960-sample delay is specific to the pinned model. It discards the first two outputs, flushes with zero padding and emits exactly the selected frame count. A zero-strength render preserves the original bytes without initializing the model.

The renderer uses fixed working arrays and the existing transactional PCM writer. Output PCM and peaks count against the store's existing limits. It checks cancellation between model calls. A call already in progress must return before cancellation takes effect. A failed call, invalid sample or cancellation drops staged output without registering a clip.

## Native boundary

The separate Windows x64 MSVC crate owns one opaque RNNoise state per channel. The checked Windows job builds it offline, places the pinned DLL beside each test executable and verifies SHA-256 before launch. The raw DLL import requires an authenticated installation directory and dependencies before process start. General host packaging, support for missing or substituted DLLs, other platforms and UI integration remain separate. No audio is uploaded.

## Acceptance

- Use the original C# engine with its existing practice speech, deterministic noise and verified RNNoise library as the independent reference. Require twelve cases on each store, including both isolated channels, noncontiguous edits, 0%, 37.5%, 100% and seven boundary lengths. Require exact frame counts, finite PCM, maximum absolute error at most 2e-6 and byte-exact dry output.
- Measure speech timing, quality and stereo separation directly on Rust output. Require absolute lag under three samples, pause noise reduction above 10 dB and absolute mean speech change below 4 dB across more than 20 voiced blocks. Require zero leakage to the silent channel.
- Reject invalid parameters, quota overruns, cancellation after staging and non-finite model output. Check source preservation, retry and scratch cleanup. Run all prior golden, regression and package checks.
