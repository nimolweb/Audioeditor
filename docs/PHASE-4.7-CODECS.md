# Phase 4.7 — Local import and export

The native Rust adapter accepts only host-granted local files. It transcodes WAV 16-bit and 24-bit, MP3, FLAC, M4A AAC, Ogg Vorbis and Opus with the pinned Windows FFmpeg. PCM entering the store must pass the existing stereo float32 validation at 48 kHz. Export settings follow the Windows rate and channel choices, including 48 kHz Opus and the original Vorbis quality and bitrate rules.

The seven editor tags are passed as separate process arguments. Export rejects unknown keys, embedded nulls and values above 1,024 UTF-16 units. Import reads allowlisted text from bounded FFmetadata and ignores chapter metadata. Format-specific tag support depends on the muxer.

## Storage and process lifecycle

- The host grants stable, private directories, an authenticated executable and exclusive access to the selected regular files. An input is copied to a unique private directory. FFmpeg receives fixed options, local file protocol and restricted demuxers. The user-facing destination is never passed to the child.
- Encoded file sizes and PCM frames are capped separately. FFmpeg receives a file-size stop and the parent checks file sizes during processing and after exit. A final packet or container trailer can briefly exceed the scratch limit. Oversized output cannot be committed. Hosts must reserve space for input, temporary output and the same-directory commit copy. Individual FFmpeg allocations are limited to 64 MiB. OS limits for total child memory and disk use remain host responsibilities.
- A shared wait loop handles child exit, cancellation and timeout. It kills and waits for the direct child before releasing scratch on error. The timeout covers the process, excluding staging and filesystem stalls. Export syncs a same-directory temporary file before rename. The original destination remains intact on processing failure or cancellation before commit.
- Windows tests compare all seven original exports and Rust re-encodes against decoded C# PCM on memory and disk. They check exact reference lengths, maximum sample error 2e-6, the original RMS and duration bounds, quoted Unicode metadata and reopening Rust exports in C#. They exercise mono audio, rejection and rollback, and interrupt a real paced FFmpeg process after observing output.

This is engine work. Host path grants, OS isolation, release packaging, browser codecs and UI wiring are outside this phase. The existing Windows application is unchanged.
