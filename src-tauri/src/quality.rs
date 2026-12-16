//! Repeat the timing and noise limits from tests/VoiceTests.cs with each
//! desktop runtime. The input is the repository's practice speech plus noise.
use crate::runtime;
use std::{path::Path, time::Duration};
use wavecut_audio_core::{CancelToken, LocalCodecs, Part, PcmStore};

fn floats(store: &PcmStore, part: Part) -> Vec<f32> {
    let mut bytes = Vec::new();
    store.write_pcm(&[part], &mut bytes).unwrap();
    bytes.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect()
}

fn rms(pcm: &[f32], start: usize, n: usize) -> f64 {
    let energy = pcm[2*start..2*(start+n)].iter().map(|x| f64::from(*x).powi(2)).sum::<f64>();
    (energy / (2 * n) as f64).sqrt()
}

fn db(x: f64) -> f64 { 20. * x.max(1e-15).log10() }

#[test]
fn measure_native_voice_alignment_and_noise() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let runtime = root.join("target/debug/runtime");
    let voice = runtime::Voice::open(&runtime).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let codecs = LocalCodecs::new(&runtime::ffmpeg(&runtime).unwrap(), dir.path(),
        3_000_000, 4_000_000, Duration::from_secs(60)).unwrap();
    let ct = CancelToken::default();
    let mut store = PcmStore::new_disk(dir.path(), 10_000_000).unwrap();
    let (demo, _) = codecs.import(&mut store, &root.parent().unwrap().join("app/Practice.flac"), &ct).unwrap();
    let mut reference = vec![0.; 144_000];
    reference.extend(floats(&store, demo));
    reference.extend(vec![0.; 144_000]);
    let mut seed = 5285u32;
    let noisy: Vec<f32> = reference.iter().map(|&v| {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        v + 0.01 * 3f32.sqrt() * (2. * (seed as f32 / u32::MAX as f32) - 1.)
    }).collect();
    let bytes = noisy.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<_>>();
    let input = store.insert_pcm_le(&bytes).unwrap();
    let cleaned = store.clean_voice(&[input], 100., &ct, || voice.channel()).unwrap();
    let output = floats(&store, cleaned);
    assert_eq!(output.len(), reference.len());
    let tail = output.len()/2 - 60_000;
    let drop_db = db(rms(&noisy, tail, 48000) / rms(&output, tail, 48000).max(1e-15));
    let voiced: Vec<_> = (0..tail-4800).step_by(4800).filter_map(|start| {
        let level = rms(&reference, start, 4800);
        (db(level) >= -26.).then(|| db(rms(&output, start, 4800) / level))
    }).collect();
    let change = voiced.iter().sum::<f64>() / voiced.len() as f64;
    let mut best = (f64::NEG_INFINITY, 0i32);
    for offset in -1400i32..=1400 {
        let correlation = (80000..230000).step_by(13).map(|i|
            f64::from(reference[2*i] * output[2 * (i as i32 + offset) as usize])
        ).sum::<f64>();
        if correlation > best.0 { best = (correlation, offset); }
    }
    println!("Native voice: lag={} noise_drop_db={drop_db:.3} speech_change_db={change:.3} blocks={}", best.1, voiced.len());
    assert!(best.1.abs() < 3 && drop_db > 10. && change.abs() < 4. && voiced.len() > 20);
}
