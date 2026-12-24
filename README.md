# Wavecut Web

[Open Wavecut on GitHub Pages](https://nimolweb.github.io/Audioeditor/)

Wavecut 1.3.0 Preview 5 runs in a desktop browser. Choose **Try a sample** to start with the practice recording, or **Open audio** to edit a local file. Your files and recordings stay in your browser.

- Press **Record** to see the live waveform, recording time and moving red playhead. **Stop** keeps the take. In Multitrack, **Discard** removes the temporary recording lane. In Single track, use **×** to discard.
- Choose **Multitrack** and use **Add audio** to open several files. Drag across a waveform to select part of a track. Drag the clip title to move it. Drag a track’s lower edge to change its height.
- In either editor, open an effect and press **Preview**. Adjust the controls while it loops, use **Bypass** to compare, then choose **Apply** or **Cancel**.
- Choose **Save project** to keep an editable copy or **Export mix** for the combined audio. Save before clearing browser data. Microphone recording requires browser permission.

The browser preview allows 96 MiB of decoded stereo audio per edit, about 4 minutes 22 seconds at 48 kHz. For multitrack saving this limit applies to the combined audio. For mix export it includes silent gaps.

## Project files

GitHub Pages serves the static editor from the root of `main`. The WebAssembly audio tools are included here. The worker decompresses FFmpeg from `ffmpeg-core.bin` in the browser. After the first successful cache installation the same address can reopen offline in that browser profile.

[Preview 5 source and build scripts](https://github.com/nimolweb/Audioeditor/tree/ff080457f23136f9c27c54bf4138c1d1d091713f/web) · [Source and third-party notices](https://nimolweb.github.io/Audioeditor/sources.html) · [Development branch](https://github.com/nimolweb/Audioeditor/tree/development/v1.3.0)
