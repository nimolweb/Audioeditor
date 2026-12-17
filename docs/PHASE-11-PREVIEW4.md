# Phase 11 · Wavecut 1.3.0 Preview 4

Private development build for Windows x64, macOS 15 or later on Intel and Apple Silicon, and desktop browsers. [Source revision](https://github.com/nimolweb/Audioeditor/commit/ce259822c25811e6f00562b1a56bdca0647592f3) · [Package checksums](WAVECUT-PREVIEW4-SHA256.txt) · [Previous phase](PHASE-10-MULTITRACK.md)

## Editing

| Gesture or control | Result |
| --- | --- |
| Drag over the waveform | Select a time range on that track. Drag either bright edge to adjust it. The status bar shows start, end and duration. |
| Hover over a waveform | Read the time at the pointer to the nearest millisecond. A separate vertical line keeps the playhead in place. |
| Click or double-click a clip | A click sets the playhead. Double-clicking selects the clip's time span on that track. |
| Drag the title strip | Move a clip along the timeline or into another track. The bottom divider still resizes each track independently. |
| Cut or Delete | Close the gap on the selected track. Cut also copies the selected interval. Other tracks keep their timing. |
| Copy and Paste | Keep gaps and overlaps in a range. Paste replaces the highlighted interval or inserts at the playhead. |
| Trim or Silence | Trim keeps the selected range and moves it to the start of that track. Silence keeps the interval in place. |
| Effects | Process the selected time on that track. With no selection on that track, process the track's clips. Each intersecting clip is processed separately. |

Edits use integer frames at 48 kHz. A range includes its first frame and excludes the frame at its end. Effects that change duration, including reverb tails, can shift following material on the edited track. A longer project can also change the zoom in Fit view.

## Listen while adjusting an effect

In either editor, open an effect such as Reverb, choose **Preview** and adjust the controls. **Bypass** switches to the original and back. **Cancel** discards the preview. **Apply** processes the current settings. The preview loops the chosen audio. In multitrack it isolates the chosen track before the mixer controls.

The effect engine renders the chosen range in the background. Changes are queued so an outdated result cannot replace the latest settings. When the new audio is ready the player crossfades over 18 milliseconds. Small results use a looping buffer. Results longer than three seconds stream in blocks. Heavy processing and long selections can delay updates. Choose a short region for faster feedback and less temporary storage.

## Frequency and spectrum

The Frequency and Spectrum panels appear side by side above the multitrack timeline in both themes. Choose Full mix or Selected track. The selected-track signal is measured before mute, solo, volume and pan. The master view follows the mix. During effect preview the charts monitor the audio being previewed. Drag the divider below the panels or focus it and press the arrow keys. Double-click to restore the default height. The waveform icon beside Silence hides and restores the panels.

## Checks on the final build

| Check | Result |
| --- | --- |
| [Browser tests](https://github.com/nimolweb/Audioeditor/actions/runs/49967334186) | Chromium, Firefox, WebKit and Edge exercised offline reload, range selection, pointer timing, handle adjustment, Cut, Paste, Undo, double-click selection, clip movement, track sizing, effects, live slider changes and Bypass in both editors. Tests checked visible chart data and independent pointer targets in both themes. Chromium also tested Delete, Trim, Silence, multi-file import, project round trip and mix export. Safari 27.2 passed separate editing, theme, audio processing, Opus and workspace checks. |
| [Windows baseline](https://github.com/nimolweb/Audioeditor/actions/runs/49967334148), [shared interface](https://github.com/nimolweb/Audioeditor/actions/runs/49967334241) and [Rust engine](https://github.com/nimolweb/Audioeditor/actions/runs/49967334173) | All three workflows passed. The optimized Windows engine passed 52 tests and 24 voice comparisons. The legacy app source was preserved. |
| [Desktop checks](https://github.com/nimolweb/Audioeditor/actions/runs/49967334215) | Windows x64 and both Mac architectures each passed 16 Rust tests and a native webview test covering chart separation, selection, isolated Cut, Undo, track height and mixer controls. The [comparison job](https://github.com/nimolweb/Audioeditor/actions/runs/49967334215/job/154022938812) passed 31 cases per Mac architecture against Windows. All frame counts matched. The largest measured level difference was 0.08218 dB, below the 0.1 dB test limit. |
| [Packaging](https://github.com/nimolweb/Audioeditor/actions/runs/49967334288) | Windows passed per-user MSI installation, Start menu, launch, uninstall and portable ZIP checks. All 15 files matched. Both Mac disk images passed verification, mounting, copying, architecture, ad-hoc signature, launch and 17-file inventory comparisons. The downloaded packages matched all five SHA-256 values from the build logs. Both Mac audio helpers matched their recorded runtime digests. The Intel build recipe and all five source archive hashes were checked separately. |
| [Dependency review](https://github.com/nimolweb/Audioeditor/actions/runs/49965936066) and [inventory](https://github.com/nimolweb/Audioeditor/actions/runs/49965936133) | The dependency files were unchanged after these checks. The four Rust lockfiles and npm graph matched the inventory of 404 package versions. The private bundle includes 223 distinct archived notices and references for the 35 packages with no standalone notice in the scanned archives. |
| Local verification | 30 unit and integration tests passed. Simulated 1.5-second and 12.75-second loops checked playback position, pending slider changes, crossfades, Bypass and cleanup. The extracted Web package passed a loopback launch, 28 offline asset checks and sample comparisons on speech. The tests checked Cut and Paste, Silence, two reverb settings, Speed, unedited samples, analysis of speech and silence, 240,000 stereo sample values across two tracks, all seven export formats and 12 M4A timing cases. |

## Limits and installation

Open saved multitrack projects with Preview 4. Save regularly and retain the source files. Single-track recovery is separate. Browser edits and combined project audio for saving are limited to 96 MiB of decoded stereo audio, roughly 4 minutes 22 seconds. Downloaded mixes have the same limit including gaps. Retained buffers share a 192 MiB limit. The desktop version is more suitable for longer sessions.

Windows requires WebView2. The packages lack a Windows publisher signature and Apple notarization. The Mac apps use local ad-hoc signatures. Automated tests ran on hosted machines. A listening and microphone check on the user's device was reported for Preview 2 only. These checks do not establish physical device compatibility for Preview 4.

The build is for private testing. Public distribution, licensing clearance, publisher signing and notarization remain outside this handoff. No production site, updater, release or main-branch change was made.
