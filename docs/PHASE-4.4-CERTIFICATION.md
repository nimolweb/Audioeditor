# Phase 4.4 — Basic DSP certification (closed)

Tested commit: `05d6db878bdcc5bc670988ce9ca67abc095b3531`. All three workflows completed successfully December 15, 2026 UTC (December 16 Cambodia time).
- [Shared platform and Rust — 49646607487](https://github.com/nimolweb/Audioeditor/actions/runs/49646607487), job 152907674022.
- [Actual Windows golden DSP — 49646607665](https://github.com/nimolweb/Audioeditor/actions/runs/49646607665), job 152907674747.
- [Original Windows regression — 49646607599](https://github.com/nimolweb/Audioeditor/actions/runs/49646607599), job 152907674633.

## Verified scope
- 31 Rust tests on Linux, 30 on Windows, seven JavaScript adapter tests, locked offline compilation. Eight basic DSP tests included.
- All 18 actual original-engine reference cases passed on each memory and disk backend (36 comparisons). Exact bytes for mute, reverse, invert, swap, mono, left, right, silence and trim; maximum absolute sample-error threshold 2e-6 for gain, normalize, six fade cases and mix. Stereo balance is a new Rust-only primitive covered by unit tests, not a legacy golden case.
- Invalid parameters, finite output and overflow, quota, cancellation checks, rollback, chunk-boundary reverse, unequal-length mixing, non-destructive source preservation verified. Prior storage and session tests passed; explicit Windows golden session test passed, including C# reopening typed Rust WCV1, exact PCM, metadata and selection.
- Original Windows baseline: 41 original files, five pinned dependencies, 27 audio, 18 RNNoise, 18 update and 87 UI check records passed. All seven original export formats and both themes; MSI and portable ZIP each verified 30 files. Package checksums matched generated manifest.
- No new code repairs necessary. No newer workflows with failures at certification.

## SHA-256 of unpublished Windows candidate
```
13A0DDEA225231DBCA4A0B0A97899A258F91AA0B48D53DABDA479BE48F8DF90D  Wavecut-Setup-x64.msi
5723DE6AC5F8BD824EA730CB62486E0CC0B680124089D1470732EB364ADF900F  Wavecut-Portable-x64.zip
FA4650066554874D593CC3B5FD58D3B3C1C26B3078CD67B7101DD19B853ABDE5  wavecut-update.json
```
CI verification, not separately downloaded binaries. No artifact upload or release.

## Preservation and limitations
71 of 74 previous certified files byte-identical, three reviewed development files changed, four added. C# production application, both themes, original source backup, main, tag and certified history preserved. No deployment, publication or mobile development.
Certification covers tested basic DSP cases, not exhaustive numerical parity for every input, long fades or in-flight cancellation stress. Advanced effects, codecs, Rust RNNoise, macOS/WASM, host security and release gates remain outstanding. Checkout Node 20 deprecation warning remains nonfatal. Phase 4.4 closed; Phase 4 overall open. Documentation-only record skips redundant CI.
