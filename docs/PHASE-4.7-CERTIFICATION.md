# Phase 4.7 — Local codecs certification

Closed on 16 December 2026 for [`a6ad55ca2f09b3ddd931cb4b4b2ebc7364c141fb`](https://github.com/nimolweb/Audioeditor/commit/a6ad55ca2f09b3ddd931cb4b4b2ebc7364c141fb) on `development/v1.3.0`.

- [Wavecut Rust audio foundation · 49699689958](https://github.com/nimolweb/Audioeditor/actions/runs/49699689958/job/153093692506) passed.
- [Wavecut shared platform contract · 49699689919](https://github.com/nimolweb/Audioeditor/actions/runs/49699689919/job/153093692194) passed.
- [Wavecut 1.2.2 Windows baseline · 49699689959](https://github.com/nimolweb/Audioeditor/actions/runs/49699689959/job/153093692400) passed.

## Import and export

Using the [native codec adapter](PHASE-4.7-CODECS.md), the Rust engine imported seven original C# exports and re-encoded the same three-second speech selection on both memory and disk. WAV 16-bit, WAV 24-bit, MP3, FLAC, M4A AAC, Ogg Vorbis and Opus each matched the corresponding decoded reference with maximum absolute error zero in both directions. The comparison limit was 2e-6. This measures parity with the Windows decoder. Lossy encoding still changes source audio. M4A reopened at 144,893 frames in both engines. The other six formats reopened at 144,000 frames.

All 14 Rust exports reopened in the original Windows engine with byte-identical decoded PCM. Both stores passed quoted Khmer title and artist checks, mono 32 kHz output, escaped comments and a 2,800-frame exact-fit WAV test with noncontiguous ordered stereo ranges.

## Failure handling

Tests exercised encoded byte and decoded frame quotas, malformed inputs, nonlocal paths, Windows network and device namespaces, alternate streams, pre-cancellation and cleanup. A paced FFmpeg child was interrupted after output began, separately by cancellation and by timeout. Both children were reaped. Cancelling each of two public Opus exports after observing encoded bytes preserved the existing destination and original PCM and left no staged files.

## Regression evidence

- 45 Linux and 44 Windows core tests, seven JavaScript adapter tests and locked offline compilation passed. Explicit Windows reference tests covered WCV1 in both directions, PCM, peaks, selection and metadata.
- 36 basic effect comparisons and 36 advanced comparisons (12 cases, 24 native and 12 shared) passed. All 12 EQ comparisons had zero measured error. Peak advanced error was 5.9604645e-8. Existing tolerances were unchanged.
- All 24 RNNoise speech comparisons passed with zero measured error. The runner measured noise_drop_db=85.331 speech_change_db=-0.420 blocks=106 lag_samples=0. Both stores rejected over-budget output and cancelled during processing without retaining a partial clip.
- The original Windows baseline verified 41 source files, five pinned dependencies, 27 audio checks, 18 voice checks, 18 updater checks and 87 UI checks. All seven format round trips produced finite, non-silent output. Both packages passed their 30-file verification.

## Unpublished Windows 1.2.2 baseline packages

The Windows runner recalculated the MSI and portable ZIP SHA-256 values and compared them to the fresh update manifest. These are runner measurements. No installer download, publication or deployment took place.

```text
E6DC523C6421AB4E5DAF2B18CDF35417D853FBDA6556E9FC97E3C94F2460AA2E  Wavecut-Setup-x64.msi
03CF36BEAFF00267765D48C98D7192CB4ABC5845C406DA6D16D870EC515D8EEA  Wavecut-Portable-x64.zip
AAA85B528E0BED3BDAAFEF83BB4F64A9DFE872BF8C7B3FF52376BF3F4E7DEC26  wavecut-update.json
```

## Scope

The [first implementation](https://github.com/nimolweb/Audioeditor/commit/7f052389c98e477f501ccfb269c7937f3b461f5d) also passed all three jobs. The final candidate adds stricter Windows path validation, full export cancellation and exact-fit tests. Validation is scoped to the pinned Windows build and exercised settings. Trusted local grants and exclusive parent access are required. Hosts must exclude mapped drives and enforce system-level resource limits. No remote import was added. Phase 4.8 covers complete Rust engine certification. Phase 4 remains open.

The certified C# application remains the production backend. Main, the original backup, the source tag and all previous certification commits were preserved. No mobile development took place.
