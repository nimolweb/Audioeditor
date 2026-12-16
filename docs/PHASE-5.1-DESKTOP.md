# Wavecut 1.3.0 development build for Windows and macOS

This is the first Tauri desktop integration on `development/v1.3.0`. The [certified Windows 1.2.2 baseline](PHASE-4.8-CERTIFICATION.md) still builds through the existing PowerShell scripts. The desktop work lives in [src-tauri](../src-tauri). The original application, effects, themes and audio core are unchanged.

## Run from source

Use a native checkout on Windows x64 with the MSVC C++ build tools and WebView2, or on an Intel or Apple Silicon Mac with Xcode Command Line Tools. Install stable Rust, Git and Python 3. Use the architecture of the computer running the build. The runtime restore and first Cargo build need internet access. The editor processes audio locally.

From the repository root on macOS, run

```sh
cd src-tauri
python3 restore.py
python3 prepare.py
cargo run --locked
```

On Windows, run in a developer PowerShell

```powershell
Set-Location src-tauri
py -3 restore.py
py -3 prepare.py
cargo run --locked
```

Use **Try a sample** to open the included practice speech. Select a region and try **Reverse**, **Undo** and **Redo**. Open **View** to switch between Classic and Modern. Use **File → Save session as** to retain the audio, tags, selection and cursor in WCV1. Export writes a separate audio file. A saved session contains rendered audio. Its undo history is held while the editor is open.

Keep the generated `runtime` folder next to the executable. If shared frontend files change, run the preparation script again. It copies an explicit list of assets, inserts the desktop bridge before the editor, adapts Mac keyboard shortcuts and disables unavailable network controls. Preparation stops if a required source fragment changes unexpectedly. It never rewrites the original shared files.

## Desktop integration

- One local window can invoke `wavecut_request`. The host checks the window and origin and restricts navigation, pop-ups and permission requests. The webview receives no shell or filesystem plugin permissions. Microphone permission follows the system prompt.
- The host uses native file pickers, an optional absolute startup file, and single-use grants for native drops. Audio requests carry clip IDs and checked frame ranges. Display names are sanitized for save suggestions. The host checks file types and extensions, and uses the core's staged saves. Stable local directories and a trusted application installation are assumed. The checks do not provide isolation against another process replacing a file during use.
- Single-window requests run in order. Cancellation bypasses that queue and signals the current Rust job. Effects report processing milestones. Closing during a job requests cancellation and leaves the window open. Close again after the job stops. Dirty edits and active recordings require confirmation.
- A private disk-backed PCM store has a 4 GiB PCM ceiling. Encoded files, processing stages, recording files, peak caches and the final destination require additional space. Recording accepts finite stereo float32 blocks up to 8,192 frames at 48 kHz. The preview limit is six seconds per request. The UI retains the original 80 undo steps.
- The desktop supports local WCV1 sessions and the audio formats exercised below. The picker also accepts MP4 audio. Files outside the restricted local decoder list, including some formats accepted by the old Windows host, need separate coverage.

## Native dependencies

[Cargo.lock](../src-tauri/Cargo.lock) locks Tauri and its Rust dependencies. [runtime.json](../src-tauri/runtime.json) pins the downloaded archives and extracted runtime files. The host verifies the FFmpeg executable before use and verifies the Windows RNNoise DLL before loading it. No system FFmpeg or DLL search is used for those files.

The two macOS FFmpeg 7.1 binaries lack the Rubber Band filter. The [Mac build](../src-tauri/restore.py) compiles [Rubber Band 4.0](https://github.com/breakfastquay/rubberband/tree/1d95888bec3ae0a17c0c4af791810d5a63f6bc35) for pitch and pitch-preserving speed changes. Its stereo real-time processing stages bounded PCM and checks cancellation while processing. This implementation can differ numerically from Windows.

The Mac RNNoise wheel labeled universal contained only arm64 code. Both Mac builds now compile [Xiph RNNoise](https://github.com/xiph/rnnoise/tree/2e3c812c62c32b3ac486c3cd4f4894e6f57d45fd) for the host architecture and verify the 0.2 model archive against the SHA-256 in the pinned source. Windows uses the previously tested 64-bit DLL. The Windows and Mac implementations each use a fresh state per channel.

## Verification

After preparation, run the same checks from `src-tauri` with Node and Python available. Substitute `py -3` for `python3` on Windows if needed.

```sh
node --test ../tests/platform-adapter.test.cjs desktop.test.cjs
cargo test --locked --lib -- --nocapture
cargo build --locked --features native-smoke
python3 check.py
cargo build --locked
```

The smoke feature starts the editor with an automated UI exercise and exits. The final build removes that feature. Keep smoke builds out of distribution. The [desktop workflow](../.github/workflows/desktop.yml) runs on development pushes with read-only repository permissions.

## Remaining work before distribution

- Test the physical microphone, permission denial and device removal, audible playback, drag-and-drop, interactive open and save dialogs, overwrite confirmation and unsaved-change prompts. The automated recording input comes from PCM blocks. Offline Web Audio rendering does not exercise speakers.
- Review all effects against the Windows reference on both Mac architectures. The native format checks reopen the exported files and check length. They do not establish sample equality across platforms.
- Verify large files, workspace exhaustion, crash recovery, broader import formats, and OS resource limits. URL import and updates are disabled in this desktop build.
- Complete dependency and redistribution review, package the runtime and licenses, validate the final microphone usage declaration in a Mac app bundle, and test installers. This development build produces no signed or notarized release. Web and mobile are outside this step.
