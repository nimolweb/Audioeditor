//! Binding for the certified Windows x64 RNNoise 0.2 build only.
//! The trusted host must install the hash-verified DLL beside its executable.
#![deny(unsafe_op_in_unsafe_fn)]

#[cfg(not(all(target_os = "windows", target_arch = "x86_64", target_env = "msvc")))]
compile_error!("The pinned RNNoise build requires x86_64-pc-windows-msvc");

use std::{ffi::{c_int, c_void}, ptr::{self, NonNull}};
use wavecut_audio_core::{AudioError, AudioResult, RnNoiseChannel, VOICE_FRAME};

#[link(name = "rnnoise", kind = "raw-dylib")]
extern "C" {
    fn rnnoise_get_frame_size() -> c_int;
    fn rnnoise_create(model: *mut c_void) -> *mut c_void;
    fn rnnoise_process_frame(state: *mut c_void, out: *mut f32, input: *const f32) -> f32;
    fn rnnoise_destroy(state: *mut c_void);
}

pub struct Channel(NonNull<c_void>);

impl Channel {
    pub fn new() -> AudioResult<Self> {
        // SAFETY: the pinned library reports its required buffer size. A null
        // model requests the built-in weights. Reject null allocation results.
        unsafe {
            if rnnoise_get_frame_size() != VOICE_FRAME as c_int {
                return Err(AudioError::Unsupported);
            }
            NonNull::new(rnnoise_create(ptr::null_mut()))
                .map(Self)
                .ok_or(AudioError::Allocation)
        }
    }
}

impl RnNoiseChannel for Channel {
    fn process(&mut self, input: &[f32; VOICE_FRAME], out: &mut [f32; VOICE_FRAME]) -> AudioResult<()> {
        if input.iter().any(|v| !(-32768.0..=32767.0).contains(v)) {
            return Err(AudioError::InvalidPcm);
        }
        // SAFETY: unique live state, disjoint fixed-size buffers with the
        // verified frame length. RNNoise borrows them only during this call.
        let vad = unsafe {
            rnnoise_process_frame(self.0.as_ptr(), out.as_mut_ptr(), input.as_ptr())
        };
        if !vad.is_finite() || out.iter().any(|v| !v.is_finite()) {
            return Err(AudioError::NonFinite);
        }
        Ok(())
    }
}

impl Drop for Channel {
    fn drop(&mut self) {
        // SAFETY: the private state is uniquely owned and never cloned.
        unsafe { rnnoise_destroy(self.0.as_ptr()) }
    }
}
