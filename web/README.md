# Wavecut Web preview

Extract the whole ZIP. With Python 3 installed, run `python3 serve.py` on macOS or `py -3 serve.py` on Windows in the extracted folder. Open http://127.0.0.1:8754/ in a current desktop browser. This serves static files on your own computer. Opening index.html directly will prevent workers and offline caching from working.

Choose Open or use the practice clip. Audio stays on your device. To keep your work, download a .wavecut session and verify it in Downloads. File → Save in this browser stores one local copy until you replace it, remove it or clear site data. The offline cache stores the editor and built-in example only. Load once with the server running before using it offline.

Each edit or decoded file can use 96 MiB of stereo PCM at 48 kHz, approximately 4 minutes 22 seconds. The clips retained for undo, previews and clipboard share 192 MiB. Browser memory limits may be lower. Save a session and reopen it to free undo history. Keep original recordings. Microphone access requires a secure origin and permission. Automatic updates and URL import are disabled.

For a development checkout use Rust with the wasm32-unknown-unknown target, Emscripten, Git, Node and Python 3. From web run npm ci --ignore-scripts, python3 deps.py, cargo build --locked --release --target wasm32-unknown-unknown, node verify.cjs and python3 build.py. The pinned package graph is included in DEPENDENCIES.json. This private preview has not been cleared for redistribution.

## Preview 2 device check

Choose Tools → Check audio devices. Start at low volume. Use Left and Right to check the default output. Click Test for 3 seconds and speak to check the microphone. A meter shows the input peak. Closing the panel or hiding the tab stops the test. The test never puts samples in your project. To verify a real recording, use a new session, record a short spoken phrase, stop and play it back.

At 48 kHz, new M4A exports use a sample-accurate movie clock. Wavecut removes any last-packet padding on import only when a single track has a matching clock and encoder delay. Other decoders may still expose padding. For lossless archives keep a session or WAV file.
