# Phase 4.6 — Rust RNNoise certification

Closed on 16 December 2026 for [`a5509830102cfe231b7b78b55a7a42050df576a1`](https://github.com/nimolweb/Audioeditor/commit/a5509830102cfe231b7b78b55a7a42050df576a1) on `development/v1.3.0`.

- [Wavecut shared platform contract · 49698330995](https://github.com/nimolweb/Audioeditor/actions/runs/49698330995/job/153089099366) passed.
- [Wavecut 1.2.2 Windows baseline · 49698330858](https://github.com/nimolweb/Audioeditor/actions/runs/49698330858/job/153089099232) passed.
- [Wavecut Rust audio foundation · 49698330923](https://github.com/nimolweb/Audioeditor/actions/runs/49698330923/job/153089099535) passed.

## Voice cleanup

The [acceptance plan](PHASE-4.6-RNNOISE.md) ran against the hash-pinned Windows x64 RNNoise library and the original C# engine. The full 1,279,506-frame speech selection showed zero timing shift, 85.331 dB noise reduction in the pause and −0.420 dB mean speech level change across 106 voiced blocks. Both isolated channels had zero bleed. Dry output was byte-exact. The 37.5% blend across disjoint edits matched, as did the seven edge lengths from one through 19,201 frames.

The tests exercised rejection before allocation, fixed-size rendering across chunk boundaries, independent channel states, non-finite model output, failed calls, cancellation after the 43rd channel call, source immutability, quota rollback and scratch directory removal. Working buffers have constant size. Output storage and peak caches still scale with the selected duration.

## Regression evidence

- 42 Linux and 41 Windows core tests, seven JavaScript adapter tests and locked offline compilation passed. Explicit Windows reference tests covered WCV1 in both directions, PCM, peaks, selection and metadata.
- 36 basic effect comparisons and 36 advanced comparisons (12 cases, 24 native and 12 shared) passed. All 12 EQ comparisons had zero measured error. Peak advanced error was 5.9604645e-8. Existing tolerances were unchanged.
- All 24 RNNoise speech comparisons passed with zero measured error. The runner measured noise_drop_db=85.331 speech_change_db=-0.420 blocks=106 lag_samples=0. Both stores rejected over-budget output and cancelled during processing without retaining a partial clip.
- The original Windows baseline verified 41 source files, five pinned dependencies, 27 audio checks, 18 voice checks, 18 updater checks and 87 UI checks. All seven format round trips produced finite, non-silent output. Both packages passed their 30-file verification.

## Unpublished Windows 1.2.2 baseline packages

The Windows runner recalculated the MSI and portable ZIP SHA-256 values and compared them to the fresh update manifest. These are runner measurements. No installer download, publication or deployment took place.

```text
79B88665BFEBB33A7ACBF84B1DA557A5950773341CE53ED4848BEAF0A881D61F  Wavecut-Setup-x64.msi
E4ACAAC48ED1E2A6572BC93E00AF13A3380363625CFCA45D8B712C7E9BF0A3D3  Wavecut-Portable-x64.zip
660A770A2FB3EFB662AA00DD7046589AD06D6CB9464FFF03553153318A4D4D10  wavecut-update.json
```

## Scope

These measurements cover the pinned Windows library and tested speech. Each model call runs synchronously. Cancellation takes effect between calls. Other library builds require independent latency verification. Packaging, browser bindings and other native hosts remain outside this phase. Phase 4.7 covers local import and export, including active FFmpeg cancellation. Phase 4 remains open.

The certified C# application remains the production backend. Main, the original backup, the source tag and all previous certification commits were preserved. No mobile development took place.
