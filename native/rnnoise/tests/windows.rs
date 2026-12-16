use std::{cell::Cell, fs, path::Path};
use wavecut_audio_core::*;
use wavecut_rnnoise::Channel;

fn read(root: &Path, name: &str) -> Vec<u8> {
    fs::read(root.join(format!("{name}.pcm"))).unwrap()
}

fn decode(bytes: &[u8]) -> Vec<f32> {
    assert_eq!(bytes.len() % 8, 0);
    bytes.chunks_exact(4).map(|b| {
        let x = f32::from_le_bytes(b.try_into().unwrap());
        assert!(x.is_finite());
        x
    }).collect()
}

fn rms(x: &[f32], start: usize, n: usize) -> f64 {
    let sum = x[start * 2..(start + n) * 2].iter().map(|v| f64::from(*v).powi(2)).sum::<f64>();
    (sum / (n * 2) as f64).sqrt()
}

fn db(x: f64) -> f64 { 20.0 * (x + 1e-15).log10() }

// Keep the certified VoiceTests.cs thresholds. Measure the Rust result directly.
fn quality(root: &Path, output: &[f32]) {
    let speech = decode(&read(root, "speech"));
    let input = decode(&read(root, "noisy"));
    assert_eq!(speech.len(), output.len());
    assert_eq!(input.len(), output.len());
    let n = output.len() / 2;
    let tail = n - 60_000;
    let drop_db = db(rms(&input, tail, 48000) / rms(output, tail, 48000));
    assert!(drop_db > 10.0);
    let mut count = 0;
    let mut sum = 0.0;
    for i in (0..n - 4800).step_by(4800) {
        let reference = rms(&speech, i, 4800);
        if db(reference) >= -26.0 {
            sum += db(rms(output, i, 4800) / reference);
            count += 1;
        }
    }
    let change = sum / f64::from(count);
    assert!(count > 20 && change.abs() < 4.0);
    let mut lag = 0;
    let mut best = f64::NEG_INFINITY;
    for offset in -1400i32..=1400 {
        let mut correlation = 0.0;
        for i in (80000..230000).step_by(13) {
            correlation += f64::from(speech[2 * i] * output[2 * (i as i32 + offset) as usize]);
        }
        if correlation > best {
            lag = offset;
            best = correlation;
        }
    }
    assert!(lag.abs() < 3);
    println!("PASS voice quality noise_drop_db={drop_db:.3} speech_change_db={change:.3} blocks={count} lag_samples={lag}");
}

fn compare(root: &Path, disk: bool, s: &mut PcmStore, name: &str, parts: &[Part], percent: f64) {
    let expected = read(root, name);
    let q = s.clean_voice(parts, percent, &CancelToken::default(), Channel::new).unwrap();
    assert_eq!(q.length, s.length(parts).unwrap());
    let mut bytes = Vec::new();
    s.write_pcm(&[q], &mut bytes).unwrap();
    assert_eq!(bytes.len(), expected.len());
    let actual = decode(&bytes);
    let reference = decode(&expected);
    let max = actual.iter().zip(&reference).map(|(x,y)| (x - y).abs()).fold(0.0f32, f32::max);
    assert!(max <= 2e-6, "{name} error {max}");
    if percent == 0.0 {
        assert!(bytes == expected && bytes == s.samples(parts).unwrap());
    }
    if name == "full" { quality(root, &actual); }
    if let Some(side) = name.strip_prefix("side-") {
        let ch = side.parse::<usize>().unwrap();
        assert!(actual.chunks_exact(2).all(|f| f[1 - ch] == 0.0));
        assert!(actual.chunks_exact(2).any(|f| f[ch].abs() > 0.01));
    }
    println!("PASS voice {name} disk={disk} frames={} max_abs_error={max}", q.length);
}

// Generate a reproducible in-flight cancellation after a real model call.
struct Interrupt<'a>(Channel, &'a Cell<usize>, &'a CancelToken);
impl RnNoiseChannel for Interrupt<'_> {
    fn process(&mut self, x: &[f32; VOICE_FRAME], y: &mut [f32; VOICE_FRAME]) -> AudioResult<()> {
        self.0.process(x, y)?;
        self.1.set(self.1.get() + 1);
        if self.1.get() == 43 { self.2.cancel(); }
        Ok(())
    }
}

#[test]
fn windows_voice_parity() {
    let dir = std::env::var_os("WAVECUT_VOICE_DIR").expect("voice fixtures");
    let root = Path::new(&dir);
    for disk in [false, true] {
        let scratch = root.join(format!("scratch-{disk}"));
        fs::create_dir(&scratch).unwrap();
        let bytes = read(root, "noisy");
        let frames = (bytes.len() / 8) as u64;
        let mut s = if disk { PcmStore::new_disk(&scratch, 2 * frames) } else { PcmStore::new(2 * frames) }.unwrap();
        let p = s.insert_pcm_le(&bytes).unwrap();
        let parts = [Part { start: 72013, length: 19507, ..p }, Part { start: 113111, length: 92368, ..p }];
        let ct = CancelToken::default();
        assert_eq!(s.clean_voice(&[p, p], 100.0, &ct, Channel::new), Err(AudioError::Limit));
        let calls = Cell::new(0);
        assert_eq!(s.clean_voice(&[p], 100.0, &ct, || Ok(Interrupt(Channel::new()?, &calls, &ct))), Err(AudioError::Cancelled));
        assert_eq!(calls.get(), 43);
        assert_eq!(s.used_frames(), frames);
        if disk {
            let folder = fs::read_dir(&scratch).unwrap().next().unwrap().unwrap().path();
            assert_eq!(fs::read_dir(folder).unwrap().count(), 1);
        }
        println!("PASS voice cancellation during processing, quota and rollback disk={disk}");
        compare(root, disk, &mut s, "full", &[p], 100.0);
        s.release_except(&[p.id]).unwrap();
        for (name, percent) in [("mix", 37.5), ("dry", 0.0)] {
            compare(root, disk, &mut s, name, &parts, percent);
            s.release_except(&[p.id]).unwrap();
        }
        for length in [1, 479, 480, 481, 19199, 19200, 19201] {
            let part = Part { start: 96000, length, ..p };
            compare(root, disk, &mut s, &format!("edge-{length}"), &[part], 100.0);
            s.release_except(&[p.id]).unwrap();
        }
        let mut after = Vec::new();
        s.write_pcm(&[p], &mut after).unwrap();
        assert!(after == bytes);
        for ch in 0..2 {
            s.release_except(&[]).unwrap();
            let mono = s.insert_pcm_le(&read(root, &format!("input-{ch}"))).unwrap();
            compare(root, disk, &mut s, &format!("side-{ch}"), &[mono], 100.0);
        }
        drop(s);
        fs::remove_dir(scratch).unwrap();
    }
}
