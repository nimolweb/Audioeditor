//! Reproducible differential tests. All inputs are bounded, with fixed seeds.
use wavecut_audio_core::*;

struct Seed(u64);
impl Seed {
    fn pick(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 32) as usize) % n
    }
}

#[test]
fn timeline_matches_byte_splices() {
    let mut rng = Seed(0x4c495045);
    let mut store = PcmStore::new(16384).unwrap();
    let source: Vec<u8> = (0..8192).flat_map(|i| [(i as f32) / 8192.0, -(i as f32) / 4096.0])
        .flat_map(f32::to_le_bytes).collect();
    let p = store.insert_pcm_le(&source).unwrap();
    let mut parts = vec![p];
    let mut raw = source.clone();
    for _ in 0..512 {
        let n = raw.len() / 8;
        let a = rng.pick(n + 1);
        let b = a + rng.pick(n + 1 - a);
        let length = rng.pick(256) + 1;
        let first = rng.pick(8193 - length);
        let insert = Part { start: first as u64, length: length as u64, ..p };
        let previous = parts;
        parts = store.replace(&previous, a as u64, b as u64, &[insert]).unwrap();
        assert!(store.samples(&previous).unwrap() == raw);
        raw.splice(a * 8..b * 8, source[first * 8..(first + length) * 8].iter().copied());
        assert!(store.samples(&parts).unwrap() == raw);
        assert_eq!(store.used_frames(), p.length);
    }
}

#[test]
fn mutated_typed_sessions_are_transactional() {
    let mut rng = Seed(0x57435631);
    let mut store = PcmStore::new(128).unwrap();
    let source: Vec<u8> = (0..32).flat_map(|i| ((i as f32)/32.0).to_le_bytes()).collect();
    let p = store.insert_pcm_le(&source).unwrap();
    let ct = CancelToken::default();
    let mut valid = Vec::new();
    let mut meta = SessionMetadata { positions: Some([1, 14, 7]), ..Default::default() };
    meta.tags.insert("title".into(), "Wavecut សាកល្បង".into());
    store.write_typed_session(&meta, &[p], &mut valid, &ct).unwrap();
    let mut accepted = 0;
    for i in 0..4096 {
        let mut input = valid.clone();
        let mutations = 1 + rng.pick(5);
        for _ in 0..mutations {
            let at = rng.pick(input.len());
            input[at] ^= 1 << rng.pick(8);
        }
        if i % 5 == 0 { input.truncate(rng.pick(input.len())); }
        match store.import_typed_session(input.as_slice(), input.len() as u64, &ct) {
            Ok((m, q)) => {
                accepted += 1;
                m.validate(q.length).unwrap();
                let view = inspect_session(&input).unwrap();
                assert_eq!(m, SessionMetadata::parse(view.header, q.length).unwrap());
                assert_eq!(store.used_frames(), p.length + q.length);
                let bytes = store.samples(&[q]).unwrap();
                assert_eq!(bytes, view.pcm);
                assert!(bytes.chunks_exact(4).all(|b| f32::from_le_bytes(b.try_into().unwrap()).is_finite()));
                store.release_except(&[p.id]).unwrap();
            }
            Err(_) => assert_eq!(store.used_frames(), p.length),
        }
        assert_eq!(store.samples(&[p]).unwrap(), source);
    }
    assert!(accepted > 0 && accepted < 4096);
}
