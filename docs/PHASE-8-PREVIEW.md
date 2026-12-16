# Wavecut 1.3.0 private preview

Phases 1–8 are complete for the private preview as of 16 December 2026. The installer name is Wavecut Preview. The desktop build identifies itself as 1.3.0-dev.1. This branch preserves the original Windows 1.2.2 implementation, including its [build instructions](../BUILD.md). The original Windows README describes a different installer and update mechanism.

## Build phases

| Phase | What was built or checked |
| --- | --- |
| 1 | Preserved the [Windows source](https://github.com/nimolweb/Audioeditor/tree/v1.2.2-source) and reviewed [architecture](CROSS-PLATFORM-ARCHITECTURE.md), dependencies and licensing. |
| 2 | [Rebuilt Windows 1.2.2](PHASE-2-WINDOWS-BASELINE.md) and recorded the audio, voice, installer and interface baseline. |
| 3 | Established the [shared platform interface](PHASE-3-PLATFORM-CONTRACT.md) for the original editor. |
| 4 | Checked [Rust audio processing](PHASE-4.8-CERTIFICATION.md) against the Windows reference, including WCV1 sessions. |
| 5 | Added [desktop support](PHASE-5.1-DESKTOP.md), [native editing](PHASE-5.2-DESKTOP.md), recovery and private installers. |
| 6 | Built the offline browser editor with local workers and a browser-saved session. |
| 7 | Compared effects and exercised editing, formats and themes on desktop and in browsers. |
| 8 | Reviewed dependency reports, tested preview builds and independently verified package checksums. |

## Choosing a build

| Computer | Package | How to start |
| --- | --- | --- |
| Mac with Apple M-series chip | Wavecut-1.3.0-preview-macOS-arm64.dmg | Open the disk image and drag Wavecut Preview to Applications. |
| Mac with Intel processor | Wavecut-1.3.0-preview-macOS-x86_64.dmg | Use the Intel disk image and drag the app to Applications. |
| Windows x64 | Wavecut-1.3.0-preview-Windows-x64.msi | Install for your account and open Wavecut Preview from Start. |
| Windows x64 portable | Wavecut-1.3.0-preview-Windows-x64.zip | Extract the whole folder and run Wavecut.exe. Keep its runtime folder alongside it. |
| Browser | Wavecut-1.3.0-preview-Web.zip | Extract the complete ZIP. Run `python3 serve.py` on Mac or `py -3 serve.py` on Windows with Python 3 installed. |

Choose Apple menu → About This Mac to identify the chip. The Mac bundles specify macOS 15 or newer. Both use ad-hoc signatures. They have no Developer ID signature or Apple notarization. Windows packages have no publisher signature and require WebView2. Installation can be blocked by system policy. Keep existing software and original recordings until the preview works on your computer.

The web launcher opens [Wavecut on this computer](http://127.0.0.1:8754/). Keep the same browser profile for offline access. Wait until the initial offline cache is complete before stopping the local server with Ctrl+C. If an offline reload fails, restart the launcher. Direct file opening does not support the web worker or cache. The browser cache stores application assets and the practice clip. Clearing site data removes offline files and browser-saved sessions.

## First session

1. Open the included speech example. Choose **View → Modern theme** or **Classic theme**.
2. Select a section, apply **Reverse**, and try **Undo** and **Redo**. Preview any voice cleanup before applying it.
3. Select **File → Save session as** to retain the current rendered audio, supported metadata, selection and cursor. Verify a browser download finished. A reopened WCV1 session starts a fresh history. Use **Export audio** for a separate playable file.
4. On the web, **File → Save in this browser** keeps one local copy. It asks before replacing it. Download an additional session file before clearing site data or changing devices.

## Phases 5.3 through 5.6 · Desktop

The [stability run](https://github.com/nimolweb/Audioeditor/actions/runs/49741220111) exercised a real child process that exited before cleanup. A second editor recovered the last committed copy while skipping a locked live window. It rejected an invalid checkpoint and preserved a cancelled save destination. The disk test wrote 276,480,000 bytes of PCM and addressed a 4,423,680,000-byte timeline by referencing that storage 16 times. It also exercised quota rejection, bounded reads, waveform generation and release. The large timeline test did not encode a physical 4 GB file.

Desktop recovery uses a per-window private cache directory. After a 2.5-second pause in editing it checkpoints a nonempty unsaved session, waiting while playing, recording or busy. Opening the editor without a startup file offers the newest available interrupted session. Choose Recover, Later or Discard copy. Save a recovered session to keep it. Recovery depends on the last completed write and available disk space. It cannot restore an active take, clipboard, undo history or edits since that write. Cache cleanup can remove it. Large sessions require additional space for the recovery copy.

[Native application tests](https://github.com/nimolweb/Audioeditor/actions/runs/49785854330) ran the playback scheduler against offline stereo audio, compared captured PCM blocks, checked discard and exercised the in-app editing interface. Windows, Intel macOS and Apple Silicon passed 16 JavaScript checks, 15 Rust checks, and 31 effect cases each. Across the two Mac runs the largest measured level difference was 0.08218 dB compared with the Windows engine.

The [packaging workflow](https://github.com/nimolweb/Audioeditor/actions/runs/49785854406) built optimized binaries at [4acb3f065e](https://github.com/nimolweb/Audioeditor/commit/4acb3f065e112603cdb672e10356333e229aebca). It verified the installed local runtime and started the packaged process. On Windows the MSI was installed and removed on a disposable runner, with Start menu and 15-file comparisons. Both Mac images were verified, mounted read-only and copied out. Each 17-file application was checked for architecture, ad-hoc signature and file digests.

## Phases 6 and 7 · Web and compatibility

The [browser build](https://github.com/nimolweb/Audioeditor/actions/runs/49789292413) at [15b13bb258](https://github.com/nimolweb/Audioeditor/commit/15b13bb25817afc01aecb7f954ca7128c78dc0ee) uses the original editing interface, a Rust WebAssembly module and local workers. The editor can terminate a render without changing the input clips. The same RNNoise and Rubber Band source revisions are built for WebAssembly. FFmpeg runs locally in a worker. The [web instructions](../web/README.md) cover rebuilding and offline use.

Chromium 141, Firefox 142, WebKit 26 and Edge 159 passed [editing and offline checks](https://github.com/nimolweb/Audioeditor/actions/runs/49789292413/job/153392407616). Each checked both themes, clipboard edits, undo and redo, a cancelled render, an IndexedDB copy, WAV and WCV1 download and reimport, and an offline reload at 960 × 680 after stopping the server. Chromium also tested a simulated microphone through an AudioWorklet. The browser stores one local session in IndexedDB. Export a separate session file to retain additional copies.

The previous Opus export stalled in Chromium. The web build now encodes Opus in a dedicated worker using [Xiph Opus](https://github.com/xiph/opus/tree/ddbe48383984d56acd9e1ab6a090c54ca6b735a6). Stereo Opus preserved all 96,000 frames and the Khmer title in those four browsers.

[Safari 27.2 on an Intel Mac](https://github.com/nimolweb/Audioeditor/actions/runs/49790209537/job/153396879671) checked both themes, trim, undo, redo, voice cleanup, pitch, compressor, reverse and a mono Opus round trip with the same frame and title checks. The first Mac browser run rebuilt the Rust module and produced a different cache revision. The [follow-up workflow](https://github.com/nimolweb/Audioeditor/actions/runs/49790209537) shared the compiled module and checked the static asset fingerprint on macOS before starting Safari. The service worker from the delivered ZIP and the browser test build both have SHA-256 `3694671fb17dfebc62cfd63cb17bab2555390c6d3aebecce7316fb40c3f5681c`. Its cache revision includes the service worker source and all 22 application assets.

| Chromium export and reimport | Decoded frames from two seconds at 48 kHz |
| --- | ---: |
| WAV 16-bit, WAV 24-bit, MP3, FLAC, Ogg Vorbis, Opus | 96,000 each |
| M4A with AAC | 96,256 |

The M4A result includes 256 extra frames, about 5.3 ms. Choose WAV or a Wavecut session when exact length matters. The format checks verify nonempty, finite audio and timing within the configured tolerance. Lossy codecs can change the samples.

After transfer, the packaged Python launcher served all 22 cached assets and the service worker from the extracted ZIP. The cache revision was `ab787ee71aca9ab4`. All four WebAssembly modules validated. A session fixture using the original Windows header preserved the exact PCM bytes, Khmer title, selection and cursor at zero through the packaged worker. Removing the final byte caused the worker to reject the truncated session. In a separate worker test, the packaged speech example was decoded, trimmed to two seconds and reimported after mono and stereo Opus exports. Both returned 96,000 frames and the Khmer title. An independent FFmpeg decoder also confirmed the sample count for 12 mono and stereo silence tests with lengths of 1, 648, 649, 960, 96,000 and 96,649 frames.

The Windows comparison uses the [measured C# outputs](../web/windows-reference.json) for 26 effects across 31 cases. The browser compares frame counts and the root mean square level of each quarter of each channel with a 0.1 dB limit. The observed maximum was 0.082177 dB. These checks measure timing and levels. They do not establish sample equality for every setting or identical results on every device.

| Limit | Desktop | Browser |
| --- | --- | --- |
| Working audio | 4 GiB disk PCM ceiling with extra scratch space needed | 96 MiB per edit, about 4 minutes 22 seconds at 48 kHz stereo |
| Retained audio | Shared between current edit, clipboard, previews and history | 192 MiB across retained clips, subject to lower device limits |
| Recording | System permission and a supported input required | Secure browser context and microphone permission required |

## Phase 8 · Private build checks

The original [Windows checks](https://github.com/nimolweb/Audioeditor/actions/runs/49785854351), [shared platform tests](https://github.com/nimolweb/Audioeditor/actions/runs/49785854259) and [Rust audio foundation](https://github.com/nimolweb/Audioeditor/actions/runs/49785854291) passed at the desktop packaging commit. All five workflows also passed at the [web package revision](https://github.com/nimolweb/Audioeditor/commit/15b13bb25817afc01aecb7f954ca7128c78dc0ee), including the [three desktop targets](https://github.com/nimolweb/Audioeditor/actions/runs/49789292536). The [subsequent change](https://github.com/nimolweb/Audioeditor/commit/4d3a5955d9be0dd708f5b8dac1f56d9e59516adc) touched only the web test workflow. Its [duplicate desktop run](https://github.com/nimolweb/Audioeditor/actions/runs/49790209522) was waiting for an Apple Silicon runner when this report was written. The desktop results above come from the completed runs for the delivered source.

The [dependency review](https://github.com/nimolweb/Audioeditor/actions/runs/49785854358) identified no RustSec findings for the four reviewed lockfiles after upgrading serde_json from 1.0.149 to 1.0.157. The npm audit also reported zero vulnerabilities. This covers the recorded advisory database and dependency graph. Native binaries, codec implementations, model licensing and redistribution requirements still need separate review. The packages include component notices and dependency inventories.

[Package hashes](WAVECUT-PREVIEW-SHA256.txt) are for these exact preview bytes. The build and receiving environment each computed SHA-256. Transfer used encrypted short-lived artifacts because the repository is public. To reproduce the transfer in a separate checkout use a new recipient public key in ci/recipient.pem and keep the private key outside the repository. The bundled packages and local builds work independently of that transfer.

### Remaining limits

- Live microphones, speakers, device removal, interactive OS dialogs, Finder drag and drop and system security prompts still require physical testing. The tests use simulated audio, offline rendering, local sample files and hosted runners.
- URL import and software update controls remain disabled in this preview. No signing service, external update feed, release, public hosting or deployment was configured.
- Publication requires a separate decision, redistribution and licensing clearance, platform signing and notarization. Mobile work is outside this preview.
