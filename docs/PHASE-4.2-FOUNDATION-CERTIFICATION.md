# Phase 4.2 — Rust foundation certification (closed)

Tested commit: `8b15588009c4e13c15a2a16d0a4e2277c6977184`. All three workflows passed on December 15, 2026 UTC (December 16 Cambodia time):
- [Rust foundation and Windows golden fixtures — 49643533774](https://github.com/nimolweb/Audioeditor/actions/runs/49643533774), job 152896618899.
- [Shared platform contract — 49643533605](https://github.com/nimolweb/Audioeditor/actions/runs/49643533605), job 152896613594.
- [Windows regression — 49643533665](https://github.com/nimolweb/Audioeditor/actions/runs/49643533665), job 152896614300.

## Verified scope
- 14 Rust unit/integration tests passed on Linux and Windows; seven JavaScript adapter tests passed. Offline locked Rust compilation passed.
- Actual unchanged certified C# engine generated deterministic PCM, detailed and cached peak arrays, WCV1 session. Rust golden test explicitly executed (one pass); exact PCM, both peak arrays and complete WCV1 bytes matched. C# reopened Rust-emitted session with exact PCM, Khmer metadata and selection positions. The fixture-specific test is ignored in generic unit runs by design and explicitly run with actual Windows-generated data in the golden workflow.
- Memory quota, finite PCM, alignment, invalid clip ranges, checked timeline operations, missing clip, release, preview bound, malformed session framing and writer failure checks passed. No claim of complete fuzzing or production security certification.
- Original Windows regression: 41 source files and five dependency hashes verified; 27 audio, 18 RNNoise, 18 update and 87 UI check records passed, including seven export formats, both themes and simulated recording. MSI and ZIP each verified 30 files; package hashes match manifest.

## Tested unpublished Windows package SHA-256
```
1DC86274B29FF0DA22F177AA684D2D6E899849EDC87BEE49ADC67315705D7BBB  Wavecut-Setup-x64.msi
F5FA50AA12020B564B542A3B6886A5B086D120107914A2D053EEC8205C83E458  Wavecut-Portable-x64.zip
D6351F48B1D7E01B5BF10021B4F719B76E3F4112A996FA376EEFFE0962CDF6A3  wavecut-update.json
```
These are CI log checksums, not separately downloaded binaries. No publication, artifact upload or deployment.

## Preservation and limitations
60 of 61 Phase 3 files unchanged; only Rust library entry point changed, seven new foundation files added. Certified history, main, original backup and tag preserved. No mobile work. No fixes required in Phase 4.2. Nonfatal checkout Node 20 deprecation warning remains.

Foundation certification covers bounded in-memory PCM, timeline ranges, peaks, and WCV1 framing and opaque metadata byte preservation against the tested fixture. Full JSON schema validation, disk-backed storage, cancellation, atomic host saves, real DSP/codecs/RNNoise Rust integration, Tauri and WASM remain future work. Existing Windows engine is still production backend. Phase 4 remains open; next planned subphase 4.3 requires separate continuation. This record is documentation only and intentionally skips redundant CI.
