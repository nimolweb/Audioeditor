use std::{fs, path::PathBuf, time::Duration};
use wavecut_audio_core::*;
use wavecut_rnnoise::Channel;

fn compare(a: &[u8], b: &[u8], tolerance: f32) -> f32 {
    assert_eq!(a.len(), 104576 * 8);
    assert_eq!(a.len(), b.len());
    let mut error = 0.0f32;
    let mut peak = 0.0f32;
    for (l, r) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        let x = f32::from_le_bytes(l.try_into().unwrap());
        let y = f32::from_le_bytes(r.try_into().unwrap());
        assert!(x.is_finite() && y.is_finite());
        peak = peak.max(x.abs());
        error = error.max((x - y).abs());
    }
    assert!(peak > 0.001 && peak < 1.0 && error <= tolerance, "peak={peak} error={error}");
    error
}

#[test]
fn complete_windows_edit() {
    let root = PathBuf::from(std::env::var_os("WAVECUT_CODEC_DIR").unwrap());
    let exe = PathBuf::from(std::env::var_os("WAVECUT_FFMPEG").unwrap());
    let reference = fs::read(root.join("engine-reference.pcm")).unwrap();
    let ct = CancelToken::default();
    let work = root.join("engine-scratch");
    fs::create_dir(&work).unwrap();
    let codec = LocalCodecs::new(&exe, &work, 500_000, 8_000_000, Duration::from_secs(30)).unwrap();
    let native = NativeEffects::new(&exe, &work, 500_000, Duration::from_secs(30)).unwrap();
    for backend in ["memory", "disk"] {
        let mut s = if backend == "disk" { PcmStore::new_disk(&work, 1_000_000) } else { PcmStore::new(1_000_000) }.unwrap();
        let (p, tags) = codec.import(&mut s, &root.join("original-flac.flac"), &ct).unwrap();
        let before = s.samples(&[p]).unwrap();
        let mut timeline = s.segment(&[p], 50000, 116559).unwrap();
        timeline.extend(s.segment(&[p], 206, 38223).unwrap());
        let first = s.apply_basic(&timeline, BasicEffect::Invert, &[], &ct).unwrap();
        let eq = AdvancedEffect::Eq10([0.0, 0.0, 2.0, -3.0, 5.0, 0.0, -4.0, 3.0, 0.0, 0.0]);
        let second = s.apply_advanced_shared(&[first], eq, &ct).unwrap();
        let compressor = AdvancedEffect::Compressor {
            threshold_db: -18.0, ratio: 4.0, attack_ms: 10.0, release_ms: 150.0, makeup_db: 3.0,
        };
        let third = native.apply(&mut s, &[second], compressor, &ct).unwrap();
        let result = s.clean_voice(&[third], 72.5, &ct, Channel::new).unwrap();
        let pcm = s.samples(&[result]).unwrap();
        let error = compare(&pcm, &reference, 2e-6);
        assert!(s.samples(&[p]).unwrap() == before);
        s.release_except(&[result.id]).unwrap();
        assert_eq!(s.used_frames(), 104576);

        let name = format!("pipeline-{backend}");
        let session = root.join(format!("{name}.wavecut"));
        let wav = root.join(format!("{name}.wav"));
        let metadata = SessionMetadata { tags: tags.clone(), positions: Some([19, 100000, 480]) };
        s.save_session_atomic(&session, &metadata, &[result], &ct).unwrap();
        let file = fs::File::open(&session).unwrap();
        let len = file.metadata().unwrap().len();
        let (read_meta, saved) = s.import_typed_session(file, len, &ct).unwrap();
        assert_eq!(read_meta, metadata);
        assert!(s.samples(&[saved]).unwrap() == pcm);
        assert_eq!(s.peaks(&[result], 173).unwrap(), s.peaks(&[saved], 173).unwrap());
        let params = EncodeOptions {
            format: AudioFormat::Wav24, rate: 48000, channels: 2, bitrate_kbps: 192, tags,
        };
        codec.export(&s, &[saved], &params, &wav, &ct).unwrap();
        let (exported, info) = codec.import(&mut s, &wav, &ct).unwrap();
        assert_eq!(info["title"], metadata.tags["title"]);
        let decoded = s.samples(&[exported]).unwrap();
        let quantization = compare(&decoded, &pcm, 1.0 / 8388608.0);
        fs::write(root.join(format!("{name}.pcm")), &pcm).unwrap();
        fs::write(root.join(format!("{name}-wav.pcm")), &decoded).unwrap();
        if backend == "disk" {
            for suffix in [".pcm", ".wavecut", "-wav.pcm"] {
                let read = |storage| fs::read(root.join(format!("pipeline-{storage}{suffix}"))).unwrap();
                assert!(read("memory") == read("disk"));
            }
        }
        s.release_except(&[]).unwrap();
        assert_eq!(s.used_frames(), 0);
        drop(s);
        assert_eq!(fs::read_dir(&work).unwrap().count(), 0);
        println!("PASS pipeline Rust {backend} frames=104576 max_error={error} wav24_error={quantization}");
    }
    fs::remove_dir(work).unwrap();
}
