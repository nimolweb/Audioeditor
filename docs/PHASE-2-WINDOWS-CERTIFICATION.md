# Phase 2 — Windows baseline certification (closed)

Verified Windows Server 2022 x64 automated baseline: **PASS**. Tested commit `77fec9d8848ffd6a262786d26da040ce1f405d3e`; workflow [49638358044](https://github.com/nimolweb/Audioeditor/actions/runs/49638358044), job 152878109279, completed 2026-12-15 UTC (2026-12-16 Cambodia time). All required workflow steps succeeded. No newer workflow was present at certification.

## Verified results

- Original source inventory: 41 files preserved in backup and tag; 37 unchanged and four reviewed deltas in development (build.ps1, desktop/Engine.cs, tests/AudioTests.cs, tests/packages.ps1). Five restored dependency files matched pinned hashes.
- Audio engine: 27 PASS records; exact 48 kHz stereo WAV PCM and ordered ranges, exact 0 dB gain, finite/non-silent source and decoded PCM, all seven export formats (WAV, WAV24, MP3, FLAC, M4A, OGG, Opus), metadata, local URL import, bit-exact session reopening, reverse twice, -3 dB normalization and cancellation preservation.
- RNNoise: 18 PASS records, valid stereo PCM, zero timing shift, no stereo channel bleed, frame continuity, exact lengths, cancellation.
- Update system: 18 PASS records including checksum mismatch, downgrade, invalid metadata and cancellation handling.
- WebView2: 87 reported UI checks, empty failure array; Classic and Modern themes, effects, history, playback, simulated recording and compact layouts.
- Packages: 29 files verified in each portable ZIP and MSI; MSI shortcut, dialog and upgrade metadata validated. Generated release metadata and both package SHA-256 values matched.

## SHA-256 (tested candidate only)

```
DE9EAB464FA385921836A72FA09B85EBFD2ACDD91BC72C0017E897D0D5385DFD  Wavecut-Setup-x64.msi
252082EA307960CBE2CD8FDC0333F16F411F7AF47E6745617812627A53B493B8  Wavecut-Portable-x64.zip
E7E0B0325D684DB9DC5B8B7AF1D1F8716903CE7A5441C0D3482942C71E5A1E37  wavecut-update.json
```

## Scope and remaining release gates

This closes Phase 2 automated Windows baseline only. Physical microphone, physical machine installation and upgrade, long-audio disk usage/performance, full security and dependency patching, FFmpeg corresponding-source licensing, code signing and authenticated updates remain future release gates. CI reported a nonfatal checkout Node 20 deprecation warning. The runner packages were not uploaded as artifacts or published; hashes are from CI logs, not an independent local binary rehash. No release or deployment authorized. Main, original backup and original tag unchanged. No mobile development. Phase 3 requires separate continuation.

This certification record is documentation only; no tested application or workflow file is changed. The documentation commit uses [skip ci] to avoid rebuilding the identical tested code.
