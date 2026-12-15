# Phase 2.4 — Binary PCM transport repair

Workflow 49637502200 (69693f431ebea34f114ae1cbd6c0f71487f816f6) compiled successfully. Original source (41), dependencies (5), RNNoise, updates, both WebView2 themes, portable ZIP (29 files), MSI (29 files plus shortcut, UI and upgrade metadata), and both package SHA-256 checks passed. Audio test stopped at WAV: length and finite source passed, decoded RMS was outside the required range.

A likely common cause is .NET Framework Process redirected StandardInput wrapping the underlying pipe in a StreamWriter using Console.InputEncoding and AutoFlush, potentially writing an encoding preamble before binary bytes (Microsoft reference source, https://github.com/microsoft/referencesource/blob/main/System/services/monitoring/system/diagnosticts/Process.cs). This hypothesis is consistent with prior MP3 LAME and AAC non-finite errors, but not yet proven on the Windows runner.

Candidate: stage selected raw PCM ranges in an engine-private temporary file with binary FileStream, pass it as the first input to FFmpeg, and delete it in finally. No text stdin, console encoding changes, unbounded memory buffering or format-specific workarounds. Original codec settings restored to avoid unnecessary quantization. All effects sharing the FFmpeg transport benefit. Tradeoff: temporary disk space proportional to the selected audio and extra disk I/O; benchmark long files before public release.

Regression checks: exact 48 kHz stereo 16-bit-representable WAV roundtrip across ordered ranges, exact 0 dB FFmpeg gain, retained per-format finite/RMS and duration tests, numeric RMS diagnostics, independent format failure reporting, unchanged session/effect/metadata/cancellation tests. No tests waived. Native Windows CI pending.

Previous run verified installer 69F202BEA06B51A1224754E8A016ED46549EDC9C7408064A5936E985BFDC589A and portable 6FD6D8E11352725B0A6D3545CF9320E7BBDF7BC398A7A5F778836DAAAACC1DF6 against generated metadata; no publication or artifact upload. These hashes apply only to that failed-overall candidate, not this repair.

Protected refs unchanged. Phase 2 remains open; dependency security and licensing gates remain before release. No deployment or mobile development.
