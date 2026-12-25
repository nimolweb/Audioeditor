# Wavecut Web

[Open Wavecut on GitHub Pages](https://nimolweb.github.io/Audioeditor/)

Wavecut 1.3.0 Preview 7 runs in a desktop browser. Choose **Try a sample** to start with the practice recording, or **Open audio** to edit a local file. Your files and recordings stay in your browser.

- Press **Record** to see the live waveform, recording time and moving red playhead. **Stop** keeps the take. In Multitrack, **Discard** removes the temporary recording lane. In Single track, use **×** to discard.
- Choose **Multitrack** and use **Add audio** to open several files. Drag across a waveform to select part of a track. Drag the clip title to move it. Drag a track’s lower edge to change its height.
- In either editor, open an effect and press **Preview**. Adjust the controls while it loops, use **Bypass** to compare, then choose **Apply** or **Cancel**.
- Choose **Save project** to keep an editable copy or **Export mix** for the combined audio. Save before clearing browser data. Microphone recording requires browser permission.

## Vocal Studio

For a song, load the backing in Multitrack and put the playhead where the vocal should begin. Open **Vocal Studio → Record**, choose your input and select **Start take**. If the browser hides device names until you allow access, first select the Samson Q2U as your system input. Use headphones for **Play tracks**. Turn on **Monitor** only if you need software monitoring. If you already hear your microphone directly, leave Monitor off to avoid hearing it twice. Software monitoring can have device-dependent latency. After stopping, check the timing and move the new clip by its title if needed. Recording saves a dry take to a new lane in Multitrack or appends it in Single track.

Select your vocal track or highlight a phrase. Try **Radio Pop**, **Worship Lead**, **Classical** or **Podcast**. **Set input** estimates gain using up to 12 seconds from the preview start. Pick a strong phrase for this step. Adjust **Tone**, **Dynamics** and **Space & level** during preview. Compare **Original** and **Processed**. **In mix** adds the other audible tracks. Save your settings with **Save preset** on this device.

**Apply** renders the selected audio and **Undo** restores it. In Multitrack, each clip retains its length and position. Delay and reverb end at clip or selection boundaries. A looped preview or overlapping clips can sound different around those edges. Keep a separate dry project before exporting. These 20 starting points can shape a voice recorded on a Q2U or another mic. They cannot repair a clipped take or remove room reflections.

## Export for upload

Select **Export** or **Export mix**. Try **Speech · smallest** for spoken audio or **Speech · compatible** for an M4A file. Both combine left and right into mono. For music or mixed audio, keep stereo. Pick **Balanced** or **Music · high quality**. Enter a target size in decimal MB for M4A or Opus to calculate a bitrate. Estimated savings compare with a 48 kHz 16-bit stereo WAV. Actual size depends on the encoder and audio. If encoding exceeds the target, Wavecut stops before saving the upload copy.

Use **Preview** to listen to as much as 10 seconds of the encoded audio from the cursor or the beginning of the range. AAC and Opus are lossy. FLAC preserves the exported integer PCM without further codec loss. Select **Also export a stereo FLAC master** and confirm the second download to keep both. Keep your original file or a Wavecut project for exact floating-point audio and edits.

## Long recordings

Use a current desktop browser with local storage enabled. For a two-hour session at 48 kHz, allow about 2.8 GB of temporary space per stereo track, another 2.8 GB for the mix, plus space for exports and the saved project. Check your browser quota and free disk space before recording. Keep the tab open and prevent sleep. Temporary files are local and can be cleared on a later visit. Download and verify your project before closing or clearing browser data.

Record, open, play, cut, save and export long material in both editors. In the browser, process effects on selections of up to 4 minutes 22 seconds (96 MiB of decoded stereo audio). Edits that change the length may need a shorter selection. In-memory effects and small clips retained for undo share 192 MiB. For long sessions, use the project download instead of relying on browser storage alone.

## Project files

GitHub Pages serves the static editor from the root of `main`. The WebAssembly audio tools are included here. The worker decompresses FFmpeg from `ffmpeg-core.bin` in the browser. After the first successful cache installation the same address can reopen offline in that browser profile.

[Preview 7 source and build scripts](https://github.com/nimolweb/Audioeditor/tree/358e42efc96b2127642207da3e39e5d7f079e78a/web) · [Source and third-party notices](https://nimolweb.github.io/Audioeditor/sources.html) · [Development branch](https://github.com/nimolweb/Audioeditor/tree/development/v1.3.0)
