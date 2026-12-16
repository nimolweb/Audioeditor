# Phase 5.2 · Wavecut desktop editing and audio checks

Verified on 16 December 2026 at [bd3d590a70](https://github.com/nimolweb/Audioeditor/commit/bd3d590a709908a877f9edefad2b415068abbd13), on `development/v1.3.0`. These results cover local editing in the Windows x64, Intel Mac and Apple Silicon development builds. See [Phase 5.1](PHASE-5.1-DESKTOP.md) for the source build, runtime pins and storage model.

## What changed

- The native picker accepts Wavecut sessions and 14 media extensions. AAC, AIF, AIFF, WMA, MOV, MKV and WebM return alongside WAV, MP3, FLAC, M4A, OGG, Opus and MP4. Import uses the first audio stream. A specific codec in a supported container can still be unsupported. Only the desktop decoder gained the extra allowed formats.
- Suggested filenames retain Khmer combining marks. The editor avoids common reserved device names. A rejected open or a mismatched save extension leaves the current clip and existing file intact.
- Cancel skips a render waiting behind a waveform read. Active jobs still receive a native cancellation signal. Release messages and later retries stay in order.
- The desktop build protects against simultaneous record starts, bounds outstanding writes to 64 blocks and waits for the final worklet block. It closes tracks and cancels an unfinished native recording after setup or write errors. Missing the final block, a stalled writer or a device processing failure can discard the in-progress take. Wavecut reports the error without inserting a truncated clip.
- The [desktop workflow](../.github/workflows/desktop.yml) runs the three targets concurrently, caches pinned tools per host and checks their digests again before use. The Windows 1.2.2 application and shared UI files are unchanged.

## Evidence

[Desktop checks](https://github.com/nimolweb/Audioeditor/actions/runs/49739808679) passed on all three targets. Each ran 16 JavaScript tests, 10 Rust unit tests and two native integration tests, exercised the actual webview and built again without the test harness. The comparison job used frame counts and numerical measurements. It received no recordings. The desktop run took 2 minutes 42 seconds, including the comparison job.

| Native target | 31 effect cases | Speed with pitch held | Speed with pitch following | Pitch up two semitones | Largest level difference |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Windows x64](https://github.com/nimolweb/Audioeditor/actions/runs/49739808679/job/153225541687) | 31/31 | 440.57 Hz | 484.00 Hz | 493.88 Hz | Reference |
| [Intel Mac](https://github.com/nimolweb/Audioeditor/actions/runs/49739808679/job/153225541851) | 31/31 | 440.30 Hz | 484.00 Hz | 493.88 Hz | 0.08218 dB |
| [Apple Silicon](https://github.com/nimolweb/Audioeditor/actions/runs/49739808679/job/153225541550) | 31/31 | 440.30 Hz | 484.00 Hz | 493.88 Hz | 0.08218 dB |

The [test inputs](../src-tauri/tests/cases.cjs) cover all 26 effects, both speed modes and three curves for each fade direction. They use the included practice speech, silence and an asymmetric stereo calibration signal. Settings are representative. The tests do not exhaust parameter combinations.

- **Windows** compares every sample to the preserved [C# engine](../desktop/Engine.cs) in the same run. Twenty-eight renders had zero measured sample error. Gain, mix and normalization differed slightly. The largest absolute difference was 0.000000059604645 against a limit of 0.000002.
- **Both Macs** must match the Windows reference frame count and stay within 0.1 dB of its RMS level in each quarter of each channel. Levels are rounded to eight decimal places with a floor of 0.00001 before conversion. This does not establish sample equality across operating systems.
- **Channel and timing checks** independently verify every sample of invert, swap, mono, left, right and reverse against the known signal. Speed and pitch use the median of interpolated ten-cycle frequency estimates over the middle half of a 440 Hz input, with a 3 Hz tolerance. This reduces sensitivity to isolated extra zero crossings. The tests also check mute, silence and the exact trimmed length.
- **Voice cleanup** measured zero lag on every platform. In a separate noisy speech test the tail noise fell by 117.611 dB on Windows, 60.655 dB on Intel Mac and 61.002 dB on Apple Silicon. Mean level changes over 106 voiced blocks were −0.417 dB on Windows and −0.347 dB on both Macs. The different native RNNoise builds retain different amounts of residual noise. A listening comparison remains useful. The Intel build warns about optional CPU optimizations and uses SSE/SSE2.
- **Files and editing** include opening each restored extension with a Khmer name, MP4 audio, reopening WAV (16 and 24 bit), MP3, FLAC, M4A, OGG and Opus, WCV1 round trips, both themes, shortcut selection, offline stereo playback, clipboard sample recovery, zoom, trim, undo, redo, metadata, cancelled discard and a saved cursor at zero. The decoder rejected a local playlist with an MKV extension. JavaScript tests simulate microphone events. Native tests send PCM blocks directly to the recorder.

## Existing regressions

- [Shared platform](https://github.com/nimolweb/Audioeditor/actions/runs/49739808521) passed seven adapter tests and 47 Linux core tests in each of the debug and optimized builds. Windows-specific and external fixture checks run separately.
- [Rust audio foundation](https://github.com/nimolweb/Audioeditor/actions/runs/49739808488) passed 51 optimized Windows core tests and 24 voice comparisons. The 104,576-frame edit had zero measured PCM error in memory and on disk. The original application engine reopened both sessions and WAV outputs. The active FFmpeg cancellation and timeout checks both reaped the child process.
- [Windows 1.2.2](https://github.com/nimolweb/Audioeditor/actions/runs/49739808358) passed 27 audio, 18 voice, 18 update and 87 UI checks. The runner verified 41 source files, 30 files per package and both package checksums against the release metadata. It reported the following SHA-256 values for this baseline build. These hashes apply only to the Windows 1.2.2 regression packages and update metadata.

```text
B8A92CB42E4AC45F1851944A3D73BF3328BB222EE8ECF88256C43EBDC434D14B  Wavecut-Setup-x64.msi
114F5F89D8B238C153511F5D5E7DEF61131D7794AE3F542053A88CF3ECA72DCA  Wavecut-Portable-x64.zip
C567B44F9B9510DD1477FD91B39BFF06AF33BB76A6551DB2B5986503A23E1506  wavecut-update.json
```

## Repeat the checks

Follow the [build prerequisites](PHASE-5.1-DESKTOP.md#run-from-source) and install Node.js. In `src-tauri`, run the following commands with Python 3. On Windows use `py -3` in place of `python3` and run `py -3 tests/compare.py reference` after generating the cases, before Cargo tests.

```sh
python3 prepare.py
python3 restore.py
node --test ../tests/platform-adapter.test.cjs desktop.test.cjs capture.test.cjs
node tests/cases.cjs
cargo test --locked --lib --test parity --quiet -- --nocapture
cargo build --locked --features native-smoke --quiet
python3 check.py
cargo build --locked --quiet
```

The workflow runs the frequency, stereo and cross-platform measurements with GitHub job outputs. Generated PCM fixtures stay in the local build directory.

## Remaining work

Physical microphone access, audible playback, native drag and drop, interactive OS file dialogs and overwrite confirmation still need device testing. Large projects, disk exhaustion and crash recovery need further checks. URL import and automatic updates remain disabled. The desktop jobs produced development executables only. Installer packaging, redistribution review, signing, notarization and web builds remain separate work.
