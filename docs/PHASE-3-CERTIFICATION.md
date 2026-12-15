# Phase 3 — Shared platform architecture certification (closed)

Tested commit: `1a35bbf7fdb18e34a8a2f2b7fb2491f6567a1143`. Both required workflows completed successfully on December 15, 2026 UTC (December 16 in Cambodia):
- [Shared platform contract — 49641473631](https://github.com/nimolweb/Audioeditor/actions/runs/49641473631), job 152889250239.
- [Windows regression — 49641473363](https://github.com/nimolweb/Audioeditor/actions/runs/49641473363), job 152889249506.

No newer workflow was present at the certification gate. All required steps passed; no further application changes required.

## Evidence
- 7/7 JavaScript adapter tests, 4/4 Rust contract tests, offline locked Rust compilation passed.
- 41 original files and five pinned dependency hashes verified.
- 27 audio engine PASS records including all seven codecs, finite PCM, exact binary stereo WAV, exact 0 dB gain, WCV1 bit-exact session, -3 dB normalization, URL import, Unicode metadata and cancellation.
- 18 RNNoise PASS records; 18 update PASS records; 87 WebView2 UI checks with empty failure array, both themes and simulated recording.
- 30 files verified in each MSI and portable ZIP, including new adapter. MSI shortcuts, dialog and upgrade metadata verified; package hashes matched generated manifest.

## SHA-256 for tested, unpublished Windows candidate
```
279712EA328A9A7AB5450502AC88E9B3569D4E3BED2ED731D88E17F8F946020F  Wavecut-Setup-x64.msi
8F0AE9A5D15075E340E8789E359F85816BCFF24F2E144CBD5DBC3D58A389F044  Wavecut-Portable-x64.zip
63FC8852722DE3C64CDB43ED482480B092841FB7A5AF408C734970A11B4B566D  wavecut-update.json
```
Hashes obtained from successful Windows CI logs, not an independent download and rehash. No package artifact upload or public release.

## Preservation and scope
Certified Windows commits `77fec9d8848ffd6a262786d26da040ce1f405d3e` and `71c2f5abe42aa9748620578a62bfa11465797f34` are direct ancestors. Of 53 files in the certification tree, 48 remain byte-identical; five reviewed files changed (.gitignore, app/editor.js, app/index.html, app/ui.js, ci/verify-baseline.py). C# engine, existing test suite, themes, build scripts and dependencies unchanged. Main, original backup and original tag verified unchanged. No release, deployment or mobile development.

Phase 3 closes adapter and architecture preparation only. Rust PCM contract is not a full engine; Tauri and worker transports are tested with mocks, not actual native Tauri or WASM applications. Phase 4 requires separate continuation. Physical device testing, long-audio performance, licensing, dependency security, code signing, authenticated updates remain release gates. Both workflows reported nonfatal checkout Node 20 deprecation warnings.

Documentation-only certification commit intentionally skips redundant CI; all tested code and workflows remain unchanged.
