# Wavecut Web preview

Extract the whole ZIP. With Python 3 installed, run `python3 serve.py` on macOS or `py -3 serve.py` on Windows in the extracted folder. Open http://127.0.0.1:8754/ in a current desktop browser. This serves static files on your own computer. Opening index.html directly will prevent workers and offline caching from working.

Choose Open or use the practice clip. Audio stays on your device. To keep your work, download a .wavecut session and verify it in Downloads. File → Save in this browser stores one local copy until you replace it, remove it or clear site data. The offline cache stores the editor and built-in example only. Load once with the server running before using it offline.

## Export for upload

Select **Export** or **Export mix**. Try **Speech · smallest** for spoken audio or **Speech · compatible** for an M4A file. Both combine left and right into mono. For music or mixed audio, keep stereo. Pick **Balanced** or **Music · high quality**. Enter a target size in decimal MB for M4A or Opus to calculate a bitrate. Estimated savings compare with a 48 kHz 16-bit stereo WAV. Actual size depends on the encoder and audio. If encoding exceeds the target, Wavecut stops before saving the upload copy.

Use **Preview** to listen to as much as 10 seconds of the encoded audio from the cursor or the beginning of the range. AAC and Opus are lossy. FLAC preserves the exported integer PCM without further codec loss. Select **Also export a stereo FLAC master** and confirm the second download to keep both. Keep your original file or a Wavecut project for exact floating-point audio and edits.

## Long recordings

Use a current desktop browser with local storage enabled. For a two-hour session at 48 kHz, allow about 2.8 GB of temporary space per stereo track, another 2.8 GB for the mix, plus space for exports and the saved project. Check your browser quota and free disk space before recording. Keep the tab open and prevent sleep. Temporary files are local and can be cleared on a later visit. Download and verify your project before closing or clearing browser data.

Record, open, play, cut, save and export long material in both editors. In the browser, process effects on selections of up to 4 minutes 22 seconds (96 MiB of decoded stereo audio). Edits that change the length may need a shorter selection. In-memory effects and small clips retained for undo share 192 MiB. For long sessions, use the project download instead of relying on browser storage alone.

For a development checkout use Rust with the wasm32-unknown-unknown target, Emscripten, Git, Node and Python 3. From web run npm ci --ignore-scripts, python3 deps.py, cargo build --locked --release --target wasm32-unknown-unknown, node verify.cjs and python3 build.py. The pinned package graph is included in DEPENDENCIES.json. This private preview has not been cleared for redistribution.

## Multitrack editing in Preview 6

Choose Multitrack in the header. An open single-track edit becomes the first track when you enter for the first time. Add audio can select several local files at once. Drag clip titles horizontally to position them or vertically to move them between tracks. Click inside a clip and press S to split it. Use the bottom edge of a track to adjust its height, or focus that edge and use the arrow keys. Double-click the edge to restore the default height.

Save project downloads a .wavecut file with all placed audio, names, clip offsets, track heights, pan, volume, solo and mute flags. Use Add audio to reopen a project on its own. Check the downloaded file before closing. Single-track browser storage is separate. Versions before Preview 3 lack the multitrack layout and may show the saved audio end to end. Reopen multitrack projects in Preview 6.

Export mix writes one audio file from the audible tracks. If the peak display shows clipping, lower track volumes before exporting. Track effects apply to the clips individually and can be undone until you close the project. Only the current edit goes into a saved project.

Drag over a waveform to select time on that track. Adjust either edge, double-click to select a clip or press Escape to clear the range. Cut and Delete close the gap on the selected track. Silence keeps timing intact. Trim keeps only the range and moves it to the beginning. Hover to see the pointer time, range and duration. Choose Full mix or Selected track above the timeline. Selected track reads the signal before mute, pan and volume. Drag the line below the charts to resize them. Use the waveform icon beside Silence to hide or restore the charts.

In either editor, open an effect, press Preview and adjust its settings while it loops. Bypass compares the original. Apply renders the latest settings. Cancel leaves the audio untouched. Multitrack preview isolates the chosen track and processes each intersecting clip independently. Large selections and heavy effects take longer to update and need extra working memory. For long files, preview a short selection first.

## Device check

Choose Tools → Check audio devices. Start at low volume. Use Left and Right to check the default output. Click Test for 3 seconds and speak to check the microphone. A meter shows the input peak. Closing the panel or hiding the tab stops the test. The test never puts samples in your project. To verify a real recording, use a new session, record a short spoken phrase, stop and play it back.

At 48 kHz, new M4A exports use a sample-accurate movie clock. Wavecut removes any last-packet padding on import only when a single track has a matching clock and encoder delay. Other decoders may still expose padding. For lossless archives keep a session or WAV file.

## Live recording in Preview 6

Press R and allow microphone access. Watch the two channels and the red playhead as you record. The main waveform follows the latest audio after 27 seconds and the overview shows the full take. Stop inserts the recording at the cursor or replaces the selected range. The × button discards the take.

In Multitrack, Record opens a temporary lane at the playhead. Stop keeps it as a new track and Discard leaves the project unchanged. Undo removes a saved take from the timeline. Save your work before closing.

## Vocal Studio

For a song, load the backing in Multitrack and put the playhead where the vocal should begin. Open **Vocal Studio → Record**, choose your input and select **Start take**. If the browser hides device names until you allow access, first select the Samson Q2U as your system input. Use headphones for **Play tracks**. Turn on **Monitor** only if you need software monitoring. If you already hear your microphone directly, leave Monitor off to avoid hearing it twice. Software monitoring can have device-dependent latency. After stopping, check the timing and move the new clip by its title if needed. Recording saves a dry take to a new lane in Multitrack or appends it in Single track.

Select your vocal track or highlight a phrase. Try **Radio Pop**, **Worship Lead**, **Classical** or **Podcast**. **Set input** estimates gain using up to 12 seconds from the preview start. Pick a strong phrase for this step. Adjust **Tone**, **Dynamics** and **Space & level** during preview. Compare **Original** and **Processed**. **In mix** adds the other audible tracks. Save your settings with **Save preset** on this device.

**Apply** renders the selected audio and **Undo** restores it. In Multitrack, each clip retains its length and position. Delay and reverb end at clip or selection boundaries. A looped preview or overlapping clips can sound different around those edges. Keep a separate dry project before exporting. These 20 starting points can shape a voice recorded on a Q2U or another mic. They cannot repair a clipped take or remove room reflections.

### Mic modeling and vocal mixing

The two switches in Vocal Studio work independently. **Mic modeling** comes first. Choose a microphone in the menu above the presets. The source is your existing recording or the dry input you choose under **Record**. The seven tonal profiles are designed for a Samson Q2U. Their names describe the intended sound. They are original approximations, with no manufacturer affiliation or measured capsule emulation.

- Choose **Original · Samson Q2U** or switch off **Mic modeling** to hear your usual vocal mix.
- Turn off **Vocal mixing** to hear only the mic profile. Try the U87 for balanced mids, the ELA M 251 for an airy lead, or the SM7B for a smoother top end.
- Adjust **Intensity** from 0 to 100%. **Shape** opens low richness, clarity, air, tube warmth and sibilance controls. **Match level** automatically balances each profile against the input before mixing. It starts on. The vocal mixer can still change output volume.
- **Back to mix** returns to the 20 vocal presets. Choosing or saving a vocal preset leaves microphone settings separate. A different microphone loads its own tone settings and keeps your intensity and level matching choice.
- **Original** and **Processed** compare the dry audio with all enabled stages. **Apply** writes the enabled stages to the selected audio as a single undoable edit. Applying twice stacks the processing. The mic controls stay available in this session. Keep a dry copy of your project for future adjustments.
