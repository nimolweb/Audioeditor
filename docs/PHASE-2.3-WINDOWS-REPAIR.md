# Phase 2.3 — Windows repair and verification

Run 49636411850: 41 original files, five pinned dependencies, build, MP3 (including Unicode metadata), WAV/24-bit WAV, FLAC, RNNoise, update tests and both themes passed. AAC reported near NaN/Inf and stopped the audio test before OGG/Opus; ZIP verification failed because an expected canonical entry was missing. MSI and ZIP SHA-256 matched generated metadata, but contents were not yet fully certified.

Candidate: bound AAC/Vorbis/Opus encoder input after resampling and channel layout conversion using signed 32-bit PCM and convert back to the encoder float sample format. Retain MP3 fix, float32 editing and lossless formats; add finite and non-silent roundtrip checks for every format. Explicit forward-slash ZIP entry creation replaces legacy runtime-dependent path creation; exact entry and content checks remain. Local Linux FFmpeg smoke tests passed for AAC, Vorbis and Opus stereo and AAC mono. Windows validation remains required. Root cause of AAC and ZIP errors is not fully proven.

All 41 originals remain unchanged in backup/original-v1.2.2 and v1.2.2-source. Development has four reviewed source/build/test file deltas, pinned by Git blob ID. No deployment, artifact upload, release or mobile changes. Original dependency security and corresponding-source licensing remain release gates.
