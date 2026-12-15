# Phase 4.3 — Storage and typed session certification (closed)

Tested commit: `6328495495cea8d5a5be59b1d33eb6442ee4a3f2`. All required workflows passed December 15, 2026 UTC (December 16 Cambodia time):
- [Shared platform and Rust — 49645323988](https://github.com/nimolweb/Audioeditor/actions/runs/49645323988), job 152903047308.
- [Rust storage and golden compatibility — 49645323849](https://github.com/nimolweb/Audioeditor/actions/runs/49645323849), job 152903047038.
- [Windows regression — 49645323867](https://github.com/nimolweb/Audioeditor/actions/runs/49645323867), job 152903046678.

## Verified scope

- 23 Rust tests on Linux, 22 on Windows, seven JavaScript adapter tests, offline locked compilation; all passed. Linux adds the Unix symlink rejection test.
- Disk/memory parity, 64 MiB PCM streamed in requests no larger than 64 KiB, quota checks, cancellation, temporary file cleanup, typed metadata including Khmer, malformed metadata and truncated input rejection, atomic session replacement and prior destination preservation on tested failures.
- Actual certified C# golden fixture explicitly executed on Windows: PCM and both peak modes matched, typed WCV1 import and Rust atomic save succeeded; C# verified reopened PCM, metadata and selection. Golden test is intentionally ignored in generic runs and explicitly exercised in the fixture job.
- Windows regression: 41 original files and five dependency hashes verified, 27 audio, 18 RNNoise, 18 update and 87 UI check records passed. All seven audio formats and both themes. MSI and portable ZIP each verified 30 files; metadata hashes matched.
- The earlier Rust ownership compile error at commit 9d529c2512a89551b8ae20a7ca879aeb0cdff6e7 was resolved by the mutable reborrow in the tested commit. No further fixes required.

## Unpublished Windows package SHA-256

```
D483FC24DEA1BDE7177AA65D71BB890DB9977E42A7790CB639BD63D8C76D37C7  Wavecut-Setup-x64.msi
7A90F21EB74DDF9BB8E97C9DD860F50FD65CC3AA3DFC4600C62F7AE67791C62C  Wavecut-Portable-x64.zip
013FF22E6055FAB501211941251DB76B194CE43B88914AA676F28D35F309E16D  wavecut-update.json
```

Hashes verified by CI, not independently downloaded and rehashed. No artifact upload or release.

## Preservation and limitations

65 of 69 files from the Phase 4.2 certification tree remain byte-identical; four reviewed Rust files changed, four files added. Existing Windows application and certified history unchanged. Main, original backup and tag verified unchanged. No release, deployment or mobile development.

Certification covers the tested storage/session scope, not production security or crash durability. Host-provided private Windows ACLs and trusted paths, abnormal termination cleanup, directory durability, larger-file performance, macOS and actual WASM builds, broader historical session metadata compatibility and parser review remain future gates. The 4 GiB disk limit is a configured ceiling, not a measured full-capacity test. No external Rust dependencies. Nonfatal checkout Node 20 deprecation warning remains.

Phase 4.3 is closed. Phase 4 overall remains open; basic DSP is next, subject to separate continuation. Documentation-only record intentionally skips redundant CI.
