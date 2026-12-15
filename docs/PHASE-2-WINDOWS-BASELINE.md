# Phase 2 — Windows baseline (not certified)

Original baseline: `77156e129e3280094b35988838f040243285c737`. The backup and source tag must remain at this commit.
Remote main has unrelated placeholder history and is intentionally not changed.
Import only the original backup, source tag and development branch; CI verifies against the backup and tag.
The CI workflow is prepared locally; no Windows jobs have run.

## Verified locally
- 41 original files match the uploaded Wavecut-Source.zip byte for byte.
- All four original release SHA-256 values match SHA256SUMS.txt.
- Five original Windows dependency binaries in deps.zip match the portable ZIP.
- Original source and dependency hash manifests provide fail-closed CI checks.

## CI plan
The branch-scoped workflow restores the four pinned upstream archives using
restore.ps1, verifies the five extracted binary hashes, then runs the original
build, AudioTests, RNNoise, update, simulated WebView2 UI and package checks.
No artifacts are uploaded (the repository is public), no release or deployment
is configured. Windows runtime, GUI, network restore and MSI checks are pending.
Fresh installer hashes need not equal historic hashes; package payload and
new manifest hashes must agree.

## Security and licensing gates
- FFmpeg 7.1 (imageio-ffmpeg 0.6.0) is a historical baseline, not approved for
  untrusted media or public release. Upstream 7.1.1/7.1.2 contain later security
  fixes including CVE-2025-0518 and CVE-2025-1594. Assess actual build exposure.
  https://ffmpeg.org/security.html
- Original FFmpeg is GPLv3+ according to licenses/Components.txt. Obtain exact
  corresponding source and build instructions for the binary and included
  libraries before distribution; upstream FFmpeg tarball alone is insufficient.
  https://ffmpeg.org/legal.html
- WiX 3.14.1 is historical and WiX 3 is out of community support. Plan migration.
  https://github.com/wixtoolset/wix3/blob/master/Readme.md
- RNNoise/pyrnnoise 0.4.6 and WebView2 SDK 1.0.3405.78: retain original notices
  and hash pins; review provenance, transitive native libraries and runtime
  patch status before release. No live upstream archive retrieval performed.
- Unsigned original installer and hash-only update metadata are not publisher
  authentication. Require signing and trusted update metadata before release.
- Full vulnerability assessment, hardware recording, actual install/uninstall,
  and license clearance are outstanding. No dependency upgrades in baseline.
