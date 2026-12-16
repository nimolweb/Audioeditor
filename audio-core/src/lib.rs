//! Shared audio foundation; the production desktop still uses the certified C# engine.
#![forbid(unsafe_code)]
use std::ops::Range;
mod pcm;
mod session;
mod metadata;
mod aac_length;
pub use aac_length::m4a_frames;
#[cfg(not(target_arch = "wasm32"))]
mod disk;
pub use metadata::*;
#[cfg(not(target_arch = "wasm32"))]
pub use disk::{MAX_DISK_FRAMES,NativeEffects};
#[cfg(not(target_arch = "wasm32"))]
pub use disk::codecs::{AudioFormat, CodecTags, EncodeOptions, LocalCodecs};
pub use pcm::*;
pub use session::*;

pub const SAMPLE_RATE: u32 = 48_000;
pub const CHANNELS: u32 = 2;
pub const FRAME_BYTES: u64 = 8;
pub const SESSION_MAGIC: [u8; 4] = *b"WCV1";
pub const UNDO_LIMIT: usize = 80;
pub const EXPORT_FORMATS: [&str; 7] = ["wav", "wav24", "mp3", "flac", "m4a", "ogg", "opus"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeError { OutsideClip, Overflow }

/// Convert a frame range to a byte range without unchecked additions or multiplication.
pub fn pcm_byte_range(clip_frames: u64, start: u64, length: u64) -> Result<Range<u64>, RangeError> {
    let end = start.checked_add(length).ok_or(RangeError::Overflow)?;
    if end > clip_frames { return Err(RangeError::OutsideClip); }
    let first = start.checked_mul(FRAME_BYTES).ok_or(RangeError::Overflow)?;
    let last = end.checked_mul(FRAME_BYTES).ok_or(RangeError::Overflow)?;
    Ok(first..last)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn contract() {
        assert_eq!(FRAME_BYTES, u64::from(CHANNELS) * 4);
        assert_eq!(SAMPLE_RATE, 48_000);
        assert_eq!(SESSION_MAGIC, *b"WCV1");
        assert_eq!(EXPORT_FORMATS.len(), 7);
    }
    #[test] fn valid_ranges() {
        assert_eq!(pcm_byte_range(100, 10, 20), Ok(80..240));
        assert_eq!(pcm_byte_range(100, 100, 0), Ok(800..800));
    }
    #[test] fn rejects_outside() {
        assert_eq!(pcm_byte_range(100, 90, 11), Err(RangeError::OutsideClip));
        assert_eq!(pcm_byte_range(100, 101, 0), Err(RangeError::OutsideClip));
    }
    #[test] fn rejects_overflow() {
        assert_eq!(pcm_byte_range(u64::MAX, u64::MAX, 1), Err(RangeError::Overflow));
        assert_eq!(pcm_byte_range(u64::MAX, u64::MAX, 0), Err(RangeError::Overflow));
    }
}
