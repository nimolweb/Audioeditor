//! The arm64 macOS FFmpeg has no rubberband filter. Use the upstream C API with
//! the same stereo, real-time mode and ratios as the FFmpeg 7.1 filter.
use std::{ffi::c_void, io::{Read, Seek, Write}, path::Path, ptr::NonNull};
use wavecut_audio_core::{AudioError, AudioResult, CancelToken, Part, PcmStore, MAX_DISK_FRAMES};

type State = *mut c_void;
extern "C" {
    fn rubberband_new(rate: u32, channels: u32, flags: i32, time: f64, pitch: f64) -> State;
    fn rubberband_delete(state: State);
    fn rubberband_get_samples_required(state: State) -> u32;
    fn rubberband_process(state: State, input: *const *const f32, samples: u32, end: i32);
    fn rubberband_available(state: State) -> i32;
    fn rubberband_retrieve(state: State, output: *const *mut f32, count: u32) -> u32;
}

struct Stretcher(NonNull<c_void>);
impl Drop for Stretcher {
    fn drop(&mut self) {
        // SAFETY: the state is owned exclusively from creation until this drop.
        unsafe { rubberband_delete(self.0.as_ptr()) }
    }
}

pub fn render(store: &mut PcmStore, parts: &[Part], scratch: &Path, time: f64, pitch: f64,
              ct: &CancelToken) -> AudioResult<Part> {
    use AudioError::{Io, Limit, Processing};
    let mut left = store.length(parts)?;
    if left == 0 || left > MAX_DISK_FRAMES || !(0.25..=4.0).contains(&time)
        || !(0.5..=2.0).contains(&pitch) {
        return Err(Limit);
    }
    let mut input = tempfile::tempfile_in(scratch).map_err(|_| Io)?;
    let mut output = tempfile::tempfile_in(scratch).map_err(|_| Io)?;
    store.write_pcm_cancel(parts, &mut input, ct)?;
    input.rewind().map_err(|_| Io)?;
    // SAFETY: fixed 48 kHz stereo, real-time flag, validated finite ratios.
    let state = Stretcher(NonNull::new(unsafe { rubberband_new(48000, 2, 1, time, pitch) }).ok_or(Processing)?);
    let ptr = state.0.as_ptr();
    // SAFETY: state remains live and is never shared.
    let block = unsafe { rubberband_get_samples_required(ptr) } as usize;
    if !(1..=65536).contains(&block) { return Err(Processing); }
    let mut bytes = vec![0; block * 8];
    let mut l = vec![0f32; block];
    let mut r = vec![0f32; block];
    let mut total = 0;
    while left > 0 {
        ct.check()?;
        let n = left.min(block as u64) as usize;
        input.read_exact(&mut bytes[..n*8]).map_err(|_| Io)?;
        for (i, frame) in bytes[..n*8].chunks_exact(8).enumerate() {
            l[i] = f32::from_le_bytes(frame[..4].try_into().unwrap());
            r[i] = f32::from_le_bytes(frame[4..].try_into().unwrap());
        }
        left -= n as u64;
        // SAFETY: two disjoint buffers, each of at least n frames. No pointers
        // are retained by the synchronous, single-threaded library.
        unsafe {
            rubberband_process(ptr, [l.as_ptr(), r.as_ptr()].as_ptr(), n as u32, i32::from(left == 0));
        }
        loop {
            ct.check()?;
            // SAFETY: same unique state and two valid output buffers of block frames.
            let available = unsafe { rubberband_available(ptr) };
            if available <= 0 { break; }
            let take = block.min(available as usize);
            let got = unsafe {
                rubberband_retrieve(ptr, [l.as_mut_ptr(), r.as_mut_ptr()].as_ptr(), take as u32)
            } as usize;
            if got == 0 || got > take { return Err(Processing); }
            total += got as u64;
            if total > store.remaining_frames() { return Err(Limit); }
            for (i, frame) in bytes[..got*8].chunks_exact_mut(8).enumerate() {
                frame[..4].copy_from_slice(&l[i].to_le_bytes());
                frame[4..].copy_from_slice(&r[i].to_le_bytes());
            }
            output.write_all(&bytes[..got*8]).map_err(|_| Io)?;
        }
    }
    output.rewind().map_err(|_| Io)?;
    store.insert_pcm_reader(output, total * 8, ct)
}
