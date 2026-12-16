# Phase 4.5.3 — Advanced DSP certification

**Phase 4.5 closed.** All required checks passed for [`1bd5abfa9bf8ddd9e89db081ce58ce7edddcde5a`](https://github.com/nimolweb/Audioeditor/commit/1bd5abfa9bf8ddd9e89db081ce58ce7edddcde5a) on `development/v1.3.0`. The last run finished on 2026-12-15 at 21:23 UTC (16 December in Cambodia). No newer run was outstanding at review.

| Workflow | Job | Result |
| --- | --- | --- |
| [Shared platform contract](https://github.com/nimolweb/Audioeditor/actions/runs/49650317695/job/152920997701) | 152920997701 | Passed on Linux |
| [Rust and Windows reference comparisons](https://github.com/nimolweb/Audioeditor/actions/runs/49650317532/job/152920997285) | 152920997285 | Passed on Windows |
| [Original Wavecut 1.2.2 regression](https://github.com/nimolweb/Audioeditor/actions/runs/49650317613/job/152920997417) | 152920997417 | Passed on Windows |

## Windows reference results

The certified C# engine generated 12 distinct cases. All 36 comparisons passed with matching lengths, finite samples and nonzero output energy. Each cell gives the maximum absolute sample error. A dash means the effect uses the native FFmpeg processor only. The native path ran 24 comparisons and the shared Rust path ran 12.

| Effect | Native memory | Native disk | Shared memory | Shared disk |
| --- | ---: | ---: | ---: | ---: |
| Compressor | 0 | 0 | — | — |
| Limiter | 0 | 0 | — | — |
| 10-band EQ | 0 | 0 | 0 | 0 |
| 20-band EQ | 0 | 0 | 0 | 0 |
| Parametric EQ | 0 | 0 | 0 | 0 |
| Delay | 0 | 0 | 0 | 0 |
| Reverb | 0 | 0 | 7.450581e-9 | 7.450581e-9 |
| Distortion | 0 | 0 | 5.9604645e-8 | 5.9604645e-8 |
| Speed, pitch follows | 0 | 0 | — | — |
| Speed, pitch preserved | 0 | 0 | — | — |
| Pitch | 0 | 0 | — | — |
| Manual denoise | 0 | 0 | — | — |

The [comparison assertions](https://github.com/nimolweb/Audioeditor/blob/1bd5abfa9bf8ddd9e89db081ce58ce7edddcde5a/audio-core/tests/windows_advanced.rs) retain the original limits of `2e-6` for native, `5e-4` for shared EQ and `3e-6` for other shared effects. Of 36 comparisons, 32 measured zero error. The largest error was `5.9604645e-8` for shared distortion.

[Run 49648900894](https://github.com/nimolweb/Audioeditor/actions/runs/49648900894) exposed a C# fixture variable conflict. [The fixture repair](https://github.com/nimolweb/Audioeditor/commit/c81a790f6c049c706dabe560be5dad0aa3699e2a) renamed the local variable. [Run 49649258854](https://github.com/nimolweb/Audioeditor/actions/runs/49649258854) then measured shared 20-band EQ error of `0.0008342713`, above `0.0005`. The [EQ repair](PHASE-4.5.2-EQ-PRECISION.md) uses float32 direct form I and retains zero-gain stages in mixed chains. All three EQ cases now measure zero on both storage paths. Flat EQ identity, frequency response and stereo isolation also passed. These results cover the tested signals and parameters.

## Safety and regression coverage

- The Windows test rejected a delay tail exceeding the 48,000-frame output cap and a pre-cancelled pitch operation on both stores. After these calls the source bytes, used frames and scratch directory entry count matched their initial values. Shared DSP also rejected over-budget, cancelled and non-finite output without registering a clip. Streaming cancellation, disk rollback and temporary file cleanup passed. Cancellation during an active FFmpeg process and timeout stress remain outside this test set.
- Seven JavaScript adapter tests, 38 Linux Rust tests, 37 Windows Rust tests and the locked offline build passed. Windows explicitly ran all three fixture tests separately. WCV1 compatibility passed in both directions, including bit-exact PCM, selection and metadata. All 18 basic effects passed on memory and disk, adding 36 regression comparisons.
- The Windows baseline verified 41 source files and five pinned dependencies. It passed 27 audio checks, 18 RNNoise checks with zero measured timing shift, 18 update checks and 87 WebView2 checks covering Classic and Modern. WAV 16-bit, WAV 24-bit, MP3, FLAC, M4A, Ogg Vorbis and Opus round trips all produced finite, non-silent PCM.

## Unpublished Windows 1.2.2 regression packages

The Windows runner checked all 30 payload files in each package and verified MSI metadata, shortcuts and dialogs. It recalculated both package hashes and matched them against the generated update manifest. The workflow retained no downloadable artifacts. These hashes come from that run.

```text
ECFAA2F053EA1C26CE4D6511053D20458360DDE6BCDA34B1F61292F113F60929  Wavecut-Setup-x64.msi
9141B53FE1A77573AB6AFB63F3A98799BE1F1A4705B5353921A5CD6A4E5529AB  Wavecut-Portable-x64.zip
3976F3AEACF16BE28EDD1B05B6984782229E2D2DE4523E2D942743FBE1FFA6B8  wavecut-update.json
```

## Scope and next step

The original Windows application remains the production backend. The certified history, `main`, `backup/original-v1.2.2` and `v1.2.2-source` were preserved. This documentation-only record leaves tested code and workflows unchanged. No release, deployment or mobile work took place.

Phase 4 remains open. The recommended next step is Phase 4.6, Rust RNNoise voice cleanup parity against the Windows reference, including timing, stereo isolation, strength mixing, cancellation and cleanup. Codec migration and native and browser host integration remain separate work.
