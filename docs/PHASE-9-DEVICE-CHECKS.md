# Wavecut 1.3.0 Preview 2

This private build follows the [first eight phases](PHASE-8-PREVIEW.md). The [source revision](https://github.com/nimolweb/Audioeditor/commit/c6e735c4ac345493566be72a40a9760c05ad7aff) is on `development/v1.3.0`. Use the [Preview 2 SHA-256 list](WAVECUT-PREVIEW2-SHA256.txt) to verify a download. The earlier preview has a separate checksum list.

## Getting started

| Device | Choose | First launch |
| --- | --- | --- |
| Mac with an Apple chip | macOS-arm64 DMG | Drag Wavecut Preview to Applications, then open it from there. |
| Mac with an Intel processor | macOS-x86_64 DMG | Use the same steps with the Intel image. |
| Windows x64 | MSI | Install for the current account, then open Wavecut Preview from Start. |
| Windows x64 portable | Windows-x64 ZIP | Extract the complete folder and keep the runtime folder beside Wavecut.exe. |
| Browser | Web ZIP | Extract the ZIP and run `python3 serve.py` on Mac or `py -3 serve.py` on Windows with Python 3 installed. |

Mac users can find the processor under Apple menu → About This Mac. Both Mac builds require macOS 15 or newer. Windows uses WebView2. The installers use the existing preview name. Keep a copy of the earlier installer if you want to go back. System policy may block these unsigned Windows packages and ad-hoc signed Mac applications. These previews have no Apple notarization or verified publisher signature.

The web launcher opens [the local editor](http://127.0.0.1:8754/). Allow the offline cache to finish before stopping the local server. If the previous version is cached, close all editor tabs and reopen the launcher. Keep a separate downloaded session before clearing site data. The browser accepts up to 96 MiB per edit or decoded file, roughly 4 minutes 22 seconds of 48 kHz stereo. Retained clips share a 192 MiB limit. Use the desktop app for longer sessions.

## What's new

- **Tools → Check audio devices** works before opening a file. Opening the panel does not request microphone access. The two speaker buttons play separate short noise bursts at a reduced level. The microphone check uses the recorder's AudioWorklet, displays the input peak and discards each block. It never inserts test audio into the timeline or sends it to storage. Closing the panel or hiding the page stops the check.
- **Permission recovery** releases the recording controls after 30 seconds if access goes unanswered. A late permission grant releases the stream. When the input disconnects during a recording, Wavecut tries to finish the take and asks you to review it. Check the result before discarding any source audio.
- **M4A timing** uses a 48 kHz movie clock for 48 kHz exports. The shared Rust reader checks for one track, compatible clocks, an encoder delay of 1,024 frames and less than a packet of padding. With conflicting timing it keeps the decoded length. This corrects the previous two-second example from 96,256 to 96,000 frames. Older files, different rates and external players can still expose padding. AAC remains lossy.

## Checks to perform on the actual device

1. Start with a low volume. In **Tools → Check audio devices** choose Left and Right. Confirm where each sound is heard using stereo speakers or headphones.
2. Select **Test for 3 seconds**. Allow microphone access and speak. Check that the level moves, the result appears and the system microphone indicator clears. Try Stop test partway through another check.
3. In a new session, use **Record** to capture a short spoken phrase. Stop, play it back, then save as a new .wavecut session. Reopen it and check the beginning and the end.
4. Drop a copy of a local file onto the editor. Try an edit, cancel closing without saving, then save to a separate file. Confirm that the original remains intact. Test any USB or Bluetooth devices that you rely on.

These are the checks that still require a person at the computer. The automated results below cannot confirm how the speakers sound, actual microphone quality, physical unplug behavior or what operating system dialogs appear on a particular computer.

## Verification results

| Check | Evidence |
| --- | --- |
| [Original Windows 1.2.2](https://github.com/nimolweb/Audioeditor/actions/runs/49845545550) | Baseline engine, interface, updates and both original package inventories passed. |
| [Shared contract](https://github.com/nimolweb/Audioeditor/actions/runs/49845545437) and [Rust engine](https://github.com/nimolweb/Audioeditor/actions/runs/49845545404) | Linux debug and optimized checks passed. The optimized Windows suite passed 52 tests with zero ignored. Both stores passed cancellation and original-engine readback. |
| [Dependency review](https://github.com/nimolweb/Audioeditor/actions/runs/49845545509) | Zero reported vulnerabilities in four Rust lockfiles and the npm graph at the time of testing. This check does not cover every native component or establish redistribution rights. |
| [Desktop](https://github.com/nimolweb/Audioeditor/actions/runs/49845545498) | Windows x64, Intel Mac and Apple Silicon each passed native interface checks, 16 Rust tests and 31 effects cases. The [Mac comparisons](https://github.com/nimolweb/Audioeditor/actions/runs/49845545498/job/153607869718) matched all Windows frame counts with a maximum measured level difference of 0.08218 dB. Both the 95,971-frame mono and 96,000-frame stereo M4A files reopened at their exact lengths with Khmer titles on all three targets. |
| [Installers](https://github.com/nimolweb/Audioeditor/actions/runs/49845545328) | Windows MSI installation, Start menu launch and uninstall passed. The MSI matched all 15 portable files. Both Mac disk images passed verification, read-only mounting, copy, ad-hoc signature, architecture and 17-file inventory checks. Both copied applications launched. |
| [Browsers](https://github.com/nimolweb/Audioeditor/actions/runs/49845545420) | Chromium 141, Firefox 142, WebKit 26 and Edge 159 passed session reimport, two themes and offline reload after shutdown. Chromium passed all 31 effect comparisons across 26 effects with maximum measured level difference of 0.082177 dB. All seven formats reopened at 96,000 frames. Safari 27.2 on an Intel Mac verified the same asset fingerprint, theme changes, trim, undo, redo, voice processing and mono Opus with Khmer metadata. |

The Chromium test exercised both speaker controls and a simulated microphone through the real worklet. The test verified automatic release, retry, Stop test, panel close and subsequent ordinary recording. The four [device lifecycle tests](../tests/device-check.test.cjs) also check silent input, clipping, permission denial, late grants and disconnection. Run them from a development checkout with `node --test tests/device-check.test.cjs`.

After transfer, the extracted web package served all 22 cached assets and the service worker. Its cache revision was `284b6837d2d49f0b`. The [packaged worker tests](../tests/web-preview.cjs) verified exact WCV1 audio bytes and Khmer metadata, ten mono and stereo M4A lengths, repeated export, contradictory duration data, Opus speech and 12 independent FFmpeg duration checks. To repeat them, verify the Web ZIP, extract it, change into Wavecut-Web and run the test script by its absolute path with Node 24 and FFmpeg installed.

The Windows ZIP also passed an independent executable architecture check, runtime digest comparison and dependency inventory check. Both received disk images have valid UDIF trailers and readable block indexes. All five downloaded SHA-256 values match the build logs. The earlier preview files also still match their original checksums.

Some Mac jobs waited in the queue and were cancelled before starting. The reruns used the same source. The earlier [pending Apple Silicon check](https://github.com/nimolweb/Audioeditor/actions/runs/49790209522) from the previous preview also finished successfully.

## Scope

This is a private test build. The application uses local files and has no active URL import or automatic update feed. No public release, hosting, deployment, merge into main or mobile development is included. Public distribution still needs separate approval, platform signing, notarization and review of component licenses, model terms and distribution obligations.
