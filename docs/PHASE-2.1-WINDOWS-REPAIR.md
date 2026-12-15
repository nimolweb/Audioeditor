# Phase 2.1 — Windows baseline repair

Run 49634129341: original source verification (41), dependency restore (5), and MSI/ZIP build passed. MP3 roundtrip failed with libmp3lame psymodel.c:576 assertion el >= 0. Subsequent test groups were skipped. The exact cause of the encoder assertion is not yet proven.

Candidate: explicitly request signed 32-bit planar PCM for LAME only, bounding the encoder input while preserving the editor's float32 data and other export codecs. The existing audio tests still exercise every format, MP3 metadata, sessions and effects. No tests are removed. Run all remaining test groups independently after build; explicitly check and print complete package hashes. No publication or artifact upload.

Original 41 source files remain on backup/original-v1.2.2 and v1.2.2-source (77156e129e3280094b35988838f040243285c737); development has one exact allowlisted source delta. The original pinned FFmpeg binary is retained for baseline testing only; security and GPL corresponding-source review remain release gates.

Certification pending Windows CI. Do not deploy, release, merge to main or begin mobile development.
