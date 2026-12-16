# Wavecut development builds

This is an internal, unpublished test build. The legacy Windows component inventory in Components.txt describes v1.2.2. The Tauri preview uses the Rust packages listed in dependencies.json, the Lucide icons, the exact FFmpeg executable in runtime.json, and RNNoise. On macOS it links Xiph RNNoise and Rubber Band from the revisions and model pinned in src-tauri/restore.py. See https://github.com/xiph/rnnoise and https://github.com/breakfastquay/rubberband.

The Mac build uses local ad-hoc signing. These packages do not carry a publisher signature or notarization. Before distributing, complete source, license, patent and notice review for each target, including GPL obligations, applicable model terms, build sources and dependency notices. This inventory does not grant distribution rights.
