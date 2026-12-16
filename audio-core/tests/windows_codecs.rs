#![cfg(not(target_arch = "wasm32"))]
use std::{fs, path::{Path, PathBuf}, time::Duration};
use wavecut_audio_core::*;

const TITLE: &str = "Wave \"Test\" សាកល្បង";

fn settings(format: AudioFormat) -> EncodeOptions {
    EncodeOptions {
        format, rate: if format == AudioFormat::Opus { 48000 } else { 44100 },
        channels: 2, bitrate_kbps: 192,
        tags: CodecTags::from([("title".into(), TITLE.into()), ("artist".into(), "Wavecut".into())]),
    }
}

fn compare(actual: &[u8], reference: &[u8], original: &[u8]) -> f32 {
    assert_eq!(actual.len(), reference.len());
    assert_eq!(actual.len() % 8, 0);
    assert!(actual.len().abs_diff(original.len()) < 2200 * 8);
    fn sample(b: &[u8]) -> f32 {
        let x = f32::from_le_bytes(b.try_into().unwrap());
        assert!(x.is_finite());
        x
    }
    let rms = |bytes: &[u8]| (bytes.chunks_exact(4).map(|b| f64::from(sample(b)).powi(2)).sum::<f64>()
                                / (bytes.len()/4) as f64).sqrt();
    let level = rms(actual) / rms(original);
    assert!(level > 0.25 && level < 2.0);
    let max = actual.chunks_exact(4).zip(reference.chunks_exact(4))
        .map(|(x,y)| (sample(x) - sample(y)).abs()).fold(0.0f32, f32::max);
    assert!(max <= 2e-6, "codec max error {max}");
    max
}

fn files(path: &Path) -> usize { fs::read_dir(path).unwrap().count() }

#[test]
#[ignore = "requires the pinned Windows FFmpeg and certified C# fixtures"]
fn windows_codec_roundtrips() {
    let root = PathBuf::from(std::env::var_os("WAVECUT_CODEC_DIR").unwrap());
    let exe = PathBuf::from(std::env::var_os("WAVECUT_FFMPEG").unwrap());
    let source = fs::read(root.join("source.pcm")).unwrap();
    let ct = CancelToken::default();
    let work = root.join("transient");
    fs::create_dir(&work).unwrap();
    let make = |frames, bytes| LocalCodecs::new(&exe, &work, frames, bytes, Duration::from_secs(60)).unwrap();
    let codec = make(1_000_000, 16 * 1024 * 1024);
    for backend in ["memory", "disk"] {
        let mut s = if backend == "disk" { PcmStore::new_disk(&work, 1_000_000) } else { PcmStore::new(1_000_000) }.unwrap();
        let p = s.insert_pcm_le(&source).unwrap();
        let parts = [Part { length: 17_013, ..p }, Part { start: 17_013, length: p.length - 17_013, ..p }];
        let baseline = files(&work);
        for (name, fmt) in [
            ("wav", AudioFormat::Wav16), ("wav24", AudioFormat::Wav24), ("mp3", AudioFormat::Mp3),
            ("flac", AudioFormat::Flac), ("m4a", AudioFormat::M4a), ("ogg", AudioFormat::Ogg), ("opus", AudioFormat::Opus),
        ] {
            let ext = if name == "wav24" { "wav" } else { name };
            let expected = fs::read(root.join(format!("ref-{name}.pcm"))).unwrap();
            let (imported, tags) = codec.import(&mut s, &root.join(format!("original-{name}.{ext}")), &ct)
                .unwrap_or_else(|e| panic!("{name} original import {e:?}"));
            let err_in = compare(&s.samples(&[imported]).unwrap(), &expected, &source);
            assert_eq!(tags.get("title").map(String::as_str), Some(TITLE), "{name} input title");
            assert_eq!(tags["artist"], "Wavecut");
            let opts = settings(fmt);
            let path = root.join(format!("{backend}-{name}.{ext}"));
            fs::write(&path, b"old").unwrap();
            let len = codec.export(&s, &parts, &opts, &path, &ct)
                .unwrap_or_else(|e| panic!("{name} export {e:?}"));
            assert_eq!(fs::metadata(&path).unwrap().len(), len);
            let (roundtrip, tags) = codec.import(&mut s, &path, &ct)
                .unwrap_or_else(|e| panic!("{name} roundtrip {e:?}"));
            assert_eq!(tags.get("title").map(String::as_str), Some(TITLE), "{name} output title");
            assert_eq!(tags["artist"], "Wavecut");
            let actual = s.samples(&[roundtrip]).unwrap();
            let err_out = compare(&actual, &expected, &source);
            fs::write(root.join(format!("{backend}-{name}.pcm")), &actual).unwrap();
            println!("PASS codec parity {backend} {name} frames={} in={err_in} out={err_out}", roundtrip.length);
            s.release_except(&[p.id]).unwrap();
            assert_eq!(files(&work), baseline);
            assert_eq!(s.used_frames(), p.length);
        }

        let old = root.join("preserve.wav");
        fs::write(&old, b"old").unwrap();
        let wav = settings(AudioFormat::Wav16);
        let capped = make(1_000_000, 1000);
        let input = root.join("original-wav.wav");
        let before = files(&root);
        assert_eq!(capped.export(&s, &parts, &wav, &old, &ct), Err(AudioError::Limit));
        assert_eq!(capped.import(&mut s, &input, &ct), Err(AudioError::Limit));
        assert_eq!(make(1024, 16_000_000).import(&mut s, &input, &ct), Err(AudioError::Limit));
        assert!(codec.import(&mut s, &old, &ct).is_err());
        assert!(codec.import(&mut s, Path::new("https://example.invalid/x"), &ct).is_err());
        let cancelled = CancelToken::default();
        cancelled.cancel();
        assert_eq!(codec.export(&s, &parts, &wav, &old, &cancelled), Err(AudioError::Cancelled));
        assert_eq!(codec.import(&mut s, &input, &cancelled), Err(AudioError::Cancelled));
        assert_eq!(fs::read(&old).unwrap(), b"old");
        assert_eq!(s.samples(&[p]).unwrap(), source);
        assert_eq!(s.used_frames(), p.length);
        assert_eq!(files(&root), before);
        assert_eq!(files(&work), baseline);
        println!("PASS codec quotas, invalid data, rollback and cleanup {backend}");

        // Exercise the public API as well as the low-level paced child test.
        // A nonempty encoded output identifies the active encoder, excluding staging.
        let interrupt = CancelToken::default();
        let long = make(8_000_000, 16_000_000);
        let target = root.join("keep.opus");
        fs::write(&target, b"previous export").unwrap();
        let started = files(&root);
        let done = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|scope| {
            use std::sync::atomic::Ordering;
            let observer = scope.spawn(|| {
                let start = std::time::Instant::now();
                while !done.load(Ordering::Acquire) && start.elapsed() < Duration::from_secs(60) {
                    for entry in fs::read_dir(&work).unwrap().flatten() {
                        let path = entry.path().join("encoded.bin");
                        if fs::metadata(path).is_ok_and(|m| m.len() > 0) {
                            interrupt.cancel();
                            return true;
                        }
                    }
                    std::thread::sleep(Duration::from_millis(2));
                }
                false
            });
            let result = long.export(&s, &[p; 32], &settings(AudioFormat::Opus), &target, &interrupt);
            done.store(true, Ordering::Release);
            assert!(observer.join().unwrap(), "did not observe encoded data");
            assert_eq!(result, Err(AudioError::Cancelled));
        });
        assert_eq!(fs::read(&target).unwrap(), b"previous export");
        assert_eq!(files(&root), started);
        assert_eq!(files(&work), baseline);
        assert_eq!(s.samples(&[p]).unwrap(), source);
        println!("PASS codec active export cancelled after encoded data, destination intact {backend}");

        // Stereo values on an exact int16 grid catch channel mixups and range reordering.
        let exact: Vec<u8> = (0..4800).flat_map(|i| [
            ((i % 211 - 105) * 128) as f32 / 32768.0,
            ((i % 137 - 68) * 192) as f32 / 32768.0,
        ]).flat_map(f32::to_le_bytes).collect();
        let part = s.insert_pcm_le(&exact).unwrap();
        let ranges = [Part { start: 700, length: 1700, ..part }, Part { start: 12, length: 1100, ..part }];
        let mut lossless = settings(AudioFormat::Wav16);
        lossless.rate = 48000;
        codec.export(&s, &ranges, &lossless, &old, &ct).unwrap();
        let (reopened, _) = make(2800, 16_000_000).import(&mut s, &old, &ct).unwrap();
        assert_eq!(reopened.length, 2800);
        assert!(s.samples(&[reopened]).unwrap() == s.samples(&ranges).unwrap());
        s.release_except(&[p.id]).unwrap();
        println!("PASS codec exact-fit WAV ordered stereo PCM {backend}");

        let mut mono = settings(AudioFormat::Wav24);
        mono.rate = 32000;
        mono.channels = 1;
        mono.tags.insert("comment".into(), "a=b;#\\quote".into());
        codec.export(&s, &parts, &mono, &old, &ct).unwrap();
        let (q,t) = codec.import(&mut s, &old, &ct).unwrap();
        let b = s.samples(&[q]).unwrap();
        assert_eq!(q.length, p.length);
        assert!(b.chunks_exact(8).all(|v| v[..4] == v[4..]));
        assert_eq!(t["comment"], mono.tags["comment"]);
        println!("PASS codec mono 32 kHz and escaped metadata {backend}");
        drop(s);
        assert_eq!(files(&work), 0);
    }
    fs::remove_dir(work).unwrap();
}
