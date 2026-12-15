# Wavecut v1.2.2 — Phase 1 audit

Status: static inspection and local preservation completed; release certification and remote import pending.
Original source commit: `77156e129e3280094b35988838f040243285c737`. All original 41 files preserved byte-for-byte.
No installers, dependency binaries, archive history, temporary files, or user recordings are included.
The bundled Practice.flac and Wavecut.ico are required source assets, not generated installers.
The public repository must not be considered licensed for third-party reuse merely because it is public.
Do not add an application-wide license without the owner's authorization.

## Evidence
- Source archive: 41 entries, 660123 bytes uncompressed; ZIP CRC validation passed.
- SHA-256 of source archive, portable ZIP, MSI and update manifest all matched supplied SHA256SUMS.txt.
- 23 overlapping source and portable files match byte-for-byte.
- 36 overlapping files match app.zip, desktop.zip, licenses.zip and tests.zip.
- All eight JS files passed `node --check`.
- Preliminary regex scan of text files found no matching private keys or common credential patterns. Not a comprehensive secret scan.
- Source files and dependency scripts inspected statically; no Windows native build, runtime GUI, microphone, malware or exploit test was run.
- Rust/Cargo, .NET Framework, PowerShell and WiX unavailable in inspection environment.
- Actual upstream dependency archive hashes and current vulnerability coverage not independently verified.

## Security findings and gates

| ID | Finding | Remediation / acceptance |
|---|---|---|
| S1 | FFmpeg 7.1 essentials is an old decoder build; upstream 7.1 security fixes exist. | Select and verify patched source/binary and all required codecs and filters before release. |
| S2 | Updates.cs verifies SHA-256 from the same manifest as the package. No independent signature; installers unsigned. | Signed manifest, pinned publisher key, rollback rejection, signed/notarized packages where supported. |
| S3 | Main.cs restricts navigation and microphone origin; app/index.html contains CSP. IPC accepts JSON, several operations lack strict per-operation range/size checks. | Strict schemas, limits, checked arithmetic, trusted origin, explicit capability allowlist; no generic filesystem/shell. |
| S4 | Engine.cs uses fixed executable, no shell, format/protocol allowlists on import; URL import permits HTTP and follows redirects. | HTTPS default or explicit warning; bounded redirects/time/disk, no automatic access to private network by default; preserve explicit local-media use if approved. |
| S5 | Recording writes and decoded audio can grow; scratch cleanup on normal exit only. | Disk budgets, cancellation, per-session private storage, safe orphan cleanup and recovery. |
| S6 | Engine.Release can remove clips while reads are in progress; session import copies PCM without cancellation inside CopyTo. | Ownership/leases and cancellation tests; verify malformed session headers and overflow. |
| S7 | JS uses DOM HTML templating; current CSP is useful but not proof of injection safety. | Review all dynamic interpolations, use textContent for untrusted metadata, test malicious file names and tags. |
| S8 | RNNoise DLL uses explicit assembly/system search paths and 480-frame interface. | Pin source and model, check latency, channels, irregular blocks and cancellation per architecture. |
| S9 | Native FFmpeg command line uses custom Windows quoting. | Rust Command argument arrays, no shell, fixed executable and strict effect/codec options. |
| S10 | Browser storage and media permission behavior differ across engines. | Test Chromium, Firefox, Safari; clear capability errors, quota limits, no upload; no service worker caching private audio. |

## Dependency inventory
| Component | Original pinned version | Notes |
|---|---|---|
| WebView2 SDK | 1.0.3405.78 | NuGet package, SHA-256 pin; separate installed runtime |
| imageio-ffmpeg | 0.6.0 | supplies FFmpeg 7.1 essentials Windows x64; GPL-3.0-or-later binary |
| pyrnnoise | 0.4.6 | supplies Xiph RNNoise DLL/model; bundled notices |
| WiX | 3.14.1 | build-only installer tooling; review support status |
| Lucide | 1.8.0 per Components.txt | verify exact upstream icon provenance/version; retain ISC/MIT notices |
| .NET Framework | 4.8 runtime per README | Windows-only; legacy C# compiler |
| VC runtime | VCRUNTIME140.dll | system prerequisite; not independently audited |

The restore script pins SHA-256 for four downloaded archives. Preserve it on the baseline; audit independently against trusted upstream provenance and build logs before changing dependency versions.
No corresponding-source bundle for the exact FFmpeg build was supplied. Review all enabled libraries, including libRubberBand (tempo/pitch), GPL flags, codec/patent obligations and distribution terms. Do not silently replace filters or codecs to simplify licensing.
For browser WASM, distribution of the WASM binary also requires review of its exact build and license obligations. Do not assume a prebuilt ffmpeg.wasm distribution is compliant by default.
Third-party notices under licenses/ are preserved verbatim. No new license selected for Wavecut itself.

References: https://ffmpeg.org/security.html ; https://ffmpeg.org/legal.html ; https://v2.tauri.app/security/ ; https://v2.tauri.app/security/capabilities/

## Release gate
No deployment, release, package publication or mobile work.
Next phase: remote source import verification, Windows rebuild and baseline automated tests, then cross-platform implementation.
