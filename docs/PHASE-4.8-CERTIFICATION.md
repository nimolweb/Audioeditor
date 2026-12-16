# Phase 4.8 — Rust engine certification

Closed on 16 December 2026 for [`d188355b526226de40ddf73e1c36f14493b90de2`](https://github.com/nimolweb/Audioeditor/commit/d188355b526226de40ddf73e1c36f14493b90de2) on `development/v1.3.0`.

- [Wavecut shared platform contract · 49700513254](https://github.com/nimolweb/Audioeditor/actions/runs/49700513254/job/153096416441) passed.
- [Wavecut Rust audio foundation · 49700513261](https://github.com/nimolweb/Audioeditor/actions/runs/49700513261/job/153096416666) passed.
- [Wavecut 1.2.2 Windows baseline · 49700513286](https://github.com/nimolweb/Audioeditor/actions/runs/49700513286/job/153096416689) passed.

**Phase 4 is closed for the tested Rust engine scope.** The final candidate added test coverage and workflow checks to the [certified codec revision](PHASE-4.7-CERTIFICATION.md). It changed no production engine code.

## End-to-end Windows comparison

The [original C# reference](../tests/EngineGolden.cs) and [optimized Rust test](../native/rnnoise/tests/engine.rs) opened the same FLAC speech, joined two noncontiguous selections, inverted the signal, applied 10-band EQ and compression, and cleaned the voice at 72.5% strength. Both stores produced 104,576 stereo frames with zero measured error against the reference. The input remained unchanged.

| Measurement | In memory | On disk |
| --- | ---: | ---: |
| Maximum absolute error versus C# PCM | 0 | 0 |
| WAV 24-bit peak quantization error | 1.1897542e-7 | 1.1897542e-7 |
| Reopened session PCM, peaks and metadata | Exact | Exact |
| Original engine reopened WCV1 and WAV | Passed | Passed |
| Used frames after release | 0 | 0 |

The two Rust stores produced identical session bytes, processed samples and decoded WAV samples. The WAV quantization bound was one 24-bit step. The original editor verified the selection and cursor, Khmer title, artist and decoded audio. Scratch directories were empty after the stores were released.

## Coverage across builds

- Linux passed 47 core tests in each of the debug and optimized configurations. Five Windows fixture tests were reserved for Windows.
- Windows passed 46 ordinary debug core tests plus all five explicit fixture tests. The optimized Windows core repeated all 51 tests with zero ignored. The separate native RNNoise suite passed 24 reference comparisons in each build. Both optimized end-to-end cases passed.
- [Reproducible stress tests](../audio-core/tests/engine_properties.rs) checked 512 ordered timeline replacements against byte splicing and 4,096 mutations of WCV1 inputs. Accepted inputs retained finite, exact PCM and valid metadata. Rejected inputs left store usage and source bytes unchanged. This is bounded testing, not exhaustive fuzzing.

## Import and export

Using the [native codec adapter](PHASE-4.7-CODECS.md), the Rust engine imported seven original C# exports and re-encoded the same three-second speech selection on both memory and disk. WAV 16-bit, WAV 24-bit, MP3, FLAC, M4A AAC, Ogg Vorbis and Opus each matched the corresponding decoded reference with maximum absolute error zero in both directions. The comparison limit was 2e-6. This measures parity with the Windows decoder. Lossy encoding still changes source audio. M4A reopened at 144,893 frames in both engines. The other six formats reopened at 144,000 frames.

All 14 Rust exports reopened in the original Windows engine with byte-identical decoded PCM. Both stores passed quoted Khmer title and artist checks, mono 32 kHz output, escaped comments and a 2,800-frame exact-fit WAV test with noncontiguous ordered stereo ranges.

## Failure handling

Tests exercised encoded byte and decoded frame quotas, malformed inputs, nonlocal paths, Windows network and device namespaces, alternate streams, pre-cancellation and cleanup. A paced FFmpeg child was interrupted after output began, separately by cancellation and by timeout. Both children were reaped. Cancelling each of two public Opus exports after observing encoded bytes preserved the existing destination and original PCM and left no staged files.

## Regression evidence

- 47 Linux and 46 Windows core tests, seven JavaScript adapter tests and locked offline compilation passed. Explicit Windows reference tests covered WCV1 in both directions, PCM, peaks, selection and metadata.
- 36 basic effect comparisons and 36 advanced comparisons (12 cases, 24 native and 12 shared) passed. All 12 EQ comparisons had zero measured error. Peak advanced error was 5.9604645e-8. Existing tolerances were unchanged.
- All 24 RNNoise speech comparisons passed with zero measured error. The runner measured noise_drop_db=85.331 speech_change_db=-0.420 blocks=106 lag_samples=0. Both stores rejected over-budget output and cancelled during processing without retaining a partial clip.
- The original Windows baseline verified 41 source files, five pinned dependencies, 27 audio checks, 18 voice checks, 18 updater checks and 87 UI checks. All seven format round trips produced finite, non-silent output. Both packages passed their 30-file verification.

## Unpublished Windows 1.2.2 baseline packages

The Windows runner recalculated the MSI and portable ZIP SHA-256 values and compared them to the fresh update manifest. These are runner measurements. No installer download, publication or deployment took place.

```text
07406FD5F1B74D56B4CB7C3BD0612A0A929C09D4060CC59F241A27F9CF420137  Wavecut-Setup-x64.msi
5343638DAA675FBD685B54FC35BBD7BA4ED8E56FB70323732C2C0560D51B03B6  Wavecut-Portable-x64.zip
709684C2D941346DAB2D67F5FEBD47E5E0AA7CB50A0EC37EEEFC28786F844399  wavecut-update.json
```

## Scope

The [foundation](PHASE-4.2-FOUNDATION-CERTIFICATION.md), [storage](PHASE-4.3-CERTIFICATION.md), [basic DSP](PHASE-4.4-CERTIFICATION.md), [advanced DSP](PHASE-4.5-CERTIFICATION.md), [voice](PHASE-4.6-CERTIFICATION.md) and [codec](PHASE-4.7-CERTIFICATION.md) records remain in the branch history. The final baseline run retained no downloadable artifacts.

This certification covers the shared Rust core on Linux and Windows and the pinned Windows x64 native integrations. The existing application still uses the original C# engine. FFmpeg and RNNoise remain native runtime dependencies. Host-granted paths, trusted dependencies, temporary disk space and OS resource controls are still required. Full-capacity and crash-recovery testing, desktop host integration, macOS, browser/WASM and release readiness remain outside this result. The pinned checkout action emitted a nonblocking Node 20 deprecation warning. No subsequent phase was started.

The certified C# application remains the production backend. Main, the original backup, the source tag and all previous certification commits were preserved. No mobile development took place.
