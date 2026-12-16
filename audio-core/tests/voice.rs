use wavecut_audio_core::*;
use std::cell::Cell;

type Block = [f32; VOICE_FRAME];

// Deterministic two-frame delay halves the wet amplitude. This exercises
// alignment and clipping independently of any native model or fixture file.
struct Half([Block; 2]);
fn half() -> AudioResult<Half> { Ok(Half([[0.0; VOICE_FRAME]; 2])) }
impl RnNoiseChannel for Half {
    fn process(&mut self, input: &Block, out: &mut Block) -> AudioResult<()> {
        for i in 0..VOICE_FRAME {
            assert!((-32768.0..=32767.0).contains(&input[i]));
            out[i] = self.0[0][i] * 0.5;
        }
        self.0[0] = self.0[1];
        self.0[1] = *input;
        Ok(())
    }
}

fn source(n: usize) -> Vec<u8> {
    (0..n).flat_map(|i| [(i % 173) as f32 / 64.0, -(i as f32 % 113.0) / 64.0])
        .flat_map(f32::to_le_bytes).collect()
}

#[test]
fn streaming_alignment_strength_and_clipping() {
    let mut s = PcmStore::new(100_000).unwrap();
    let p = s.insert_pcm_le(&source(20000)).unwrap();
    let q = s.insert_pcm_le(&source(1000)).unwrap();
    let ct = CancelToken::default();
    let parts = [
        Part { start: 30, length: 239, ..q },
        Part { start: 1, length: 0, ..p },
        Part { start: 13, length: 19500, ..p },
    ];
    for n in [1, 479, 480, 481, 959, 960, 961, 8191, 8192, 8193, 19199, 19200, 19201, 19739] {
        let selection = s.segment(&parts, 0, n).unwrap();
        let before = s.samples(&selection).unwrap();
        for percent in [0.0, 37.5, 100.0] {
            let rendered = s.clean_voice(&selection, percent, &ct, half).unwrap();
            let actual = s.samples(&[rendered]).unwrap();
            assert_eq!(rendered.length, n);
            if percent == 0.0 { assert_eq!(actual, before); }
            let mix = (percent / 100.0) as f32;
            for (raw, cooked) in before.chunks_exact(4).zip(actual.chunks_exact(4)) {
                let x = f32::from_le_bytes(raw.try_into().unwrap());
                let expected = (1.0 - mix) * x + mix * x.clamp(-1.0, 32767.0 / 32768.0) * 0.5;
                assert_eq!(f32::from_le_bytes(cooked.try_into().unwrap()), expected);
            }
            s.release_except(&[p.id, q.id]).unwrap();
        }
        assert_eq!(s.samples(&selection).unwrap(), before);
    }
}

#[test]
fn rejects_invalid_requests_before_opening_channels() {
    let mut s = PcmStore::new(19).unwrap();
    let p = s.insert_pcm_le(&source(10)).unwrap();
    let ct = CancelToken::default();
    let never = || -> AudioResult<Half> { panic!("unexpected backend initialization") };
    for bad in [f64::NAN, f64::INFINITY, -0.01, 101.0] {
        assert_eq!(s.clean_voice(&[p], bad, &ct, never), Err(AudioError::InvalidEffect));
    }
    assert_eq!(s.clean_voice(&[], 50.0, &ct, never), Err(AudioError::Empty));
    assert_eq!(s.clean_voice(&[Part { start: 1, ..p }], 50.0, &ct, never), Err(AudioError::Range));
    assert_eq!(s.clean_voice(&[p], 50.0, &ct, never), Err(AudioError::Limit));
    ct.cancel();
    assert_eq!(s.clean_voice(&[p], 50.0, &ct, never), Err(AudioError::Cancelled));
    assert_eq!(s.used_frames(), 10);
}

struct Fault<'a>(&'a Cell<usize>, &'a CancelToken, AudioError);
impl RnNoiseChannel for Fault<'_> {
    fn process(&mut self, _: &Block, out: &mut Block) -> AudioResult<()> {
        self.0.set(self.0.get() + 1);
        out.fill(0.0);
        // First 8192 frames already staged. Fail mid-render on the next chunk.
        if self.0.get() == 43 {
            match self.2 {
                AudioError::Cancelled => self.1.cancel(),
                AudioError::NonFinite => out[17] = f32::INFINITY,
                other => return Err(other),
            }
        }
        Ok(())
    }
}

fn rollback(s: &mut PcmStore, check_files: impl Fn()) {
    let raw = source(24000);
    let p = s.insert_pcm_le(&raw).unwrap();
    for failure in [AudioError::Cancelled, AudioError::NonFinite, AudioError::Processing] {
        let calls = Cell::new(0);
        let ct = CancelToken::default();
        let result = s.clean_voice(&[p], 100.0, &ct, || Ok(Fault(&calls, &ct, failure)));
        assert_eq!(result, Err(failure));
        assert_eq!(calls.get(), 43);
        assert_eq!(s.used_frames(), p.length);
        assert_eq!(s.samples(&[p]).unwrap(), raw);
        check_files();
    }
    let q = s.clean_voice(&[p], 0.0, &CancelToken::default(), half).unwrap();
    assert_eq!(s.samples(&[q]).unwrap(), raw);
    assert_eq!(s.remaining_frames(), 0);
}

#[test]
fn rollback_in_memory() {
    rollback(&mut PcmStore::new(48000).unwrap(), || {});
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn disk_rollback_and_cleanup() {
    use std::fs;
    let root = std::env::temp_dir().join(format!("wavecut-voice-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    {
        let mut s = PcmStore::new_disk(&root, 48000).unwrap();
        rollback(&mut s, || {
            let dir = fs::read_dir(&root).unwrap().next().unwrap().unwrap().path();
            assert_eq!(fs::read_dir(dir).unwrap().count(), 1);
        });
    }
    fs::remove_dir(root).unwrap();
}
