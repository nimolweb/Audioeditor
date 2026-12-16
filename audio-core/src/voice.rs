//! RNNoise 0.2 streaming contract for the pinned 48 kHz Windows model.
//! Native bindings stay outside this safe crate.
use super::{checked_frame, dsp::Cursor, AudioError, AudioResult, CancelToken, Part, PcmStore};

pub const VOICE_FRAME: usize = 480;
const LATENCY_BLOCKS: usize = 2;
type Block = [f32; VOICE_FRAME];

/// A fresh, independent mono state. Samples use signed 16-bit amplitude units.
/// Only use a backend with verified 960-sample latency and 480-sample frames.
pub trait RnNoiseChannel {
    fn process(&mut self, input: &Block, output: &mut Block) -> AudioResult<()>;
}

impl PcmStore {
    /// Render exactly the selection, carrying both states across part boundaries.
    /// The caller supplies a factory so cancellation and quota checks precede setup.
    pub fn clean_voice<C: RnNoiseChannel>(
        &mut self,
        parts: &[Part],
        percent: f64,
        ct: &CancelToken,
        mut open: impl FnMut() -> AudioResult<C>,
    ) -> AudioResult<Part> {
        ct.check()?;
        if !(0.0..=100.0).contains(&percent) {
            return Err(AudioError::InvalidEffect);
        }
        let frames = self.length(parts)?;
        self.check_insert(frames)?;
        let mut source = Cursor::new(parts, false);
        if percent == 0.0 {
            return self.build_clip(frames, ct, |store, _, out| source.fill(store, out));
        }

        let mix = (percent / 100.0) as f32;
        let mut state = [open()?, open()?];
        let mut dry = [[[0.0; VOICE_FRAME]; 2]; LATENCY_BLOCKS];
        let mut slot = 0;
        let mut skip = LATENCY_BLOCKS;
        let mut raw = [0u8; VOICE_FRAME * 8];
        let mut input = [[0.0; VOICE_FRAME]; 2];
        let mut wet = [0.0; VOICE_FRAME];
        let mut ready = [0u8; VOICE_FRAME * 8];
        let mut pos = ready.len();

        self.build_clip(frames, ct, |store, _, mut out| {
            while !out.is_empty() {
                if pos == ready.len() {
                    ct.check()?;
                    // The cursor zero pads the last partial frame and both flush
                    // blocks. Keep surplus output across 64 KiB store chunks.
                    source.fill(store, &mut raw)?;
                    for (i, bytes) in raw.chunks_exact(8).enumerate() {
                        let sample = checked_frame(bytes)?;
                        for ch in 0..2 {
                            input[ch][i] = (sample[ch] * 32768.0).clamp(-32768.0, 32767.0);
                        }
                    }
                    for ch in 0..2 {
                        ct.check()?;
                        wet.fill(f32::NAN);
                        state[ch].process(&input[ch], &mut wet)?;
                        ct.check()?;
                        for (i, &value) in wet.iter().enumerate() {
                            if !value.is_finite() {
                                return Err(AudioError::NonFinite);
                            }
                            let start = i * 8 + ch * 4;
                            let sample = (1.0 - mix) * dry[slot][ch][i] + mix * value / 32768.0;
                            ready[start..start + 4].copy_from_slice(&sample.to_le_bytes());
                            dry[slot][ch][i] = f32::from_le_bytes(raw[start..start + 4].try_into().unwrap());
                        }
                    }
                    slot = (slot + 1) % LATENCY_BLOCKS;
                    if skip != 0 {
                        skip -= 1;
                        continue;
                    }
                    pos = 0;
                }
                let count = out.len().min(ready.len() - pos);
                out[..count].copy_from_slice(&ready[pos..pos + count]);
                pos += count;
                out = &mut out[count..];
            }
            Ok(())
        })
    }
}
