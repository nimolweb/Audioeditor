//! Only resources in the trusted app installation can be used as native code.
//! The renderer cannot supply a library, a command line, or an executable path.
#[cfg(windows)]
use libloading::Library;
use sha2::{Digest, Sha256};
use std::{env::consts, ffi::{c_int, c_void}, fs, io, path::{Path, PathBuf}, ptr::NonNull};
use wavecut_audio_core::{AudioError, AudioResult, RnNoiseChannel, VOICE_FRAME};

fn checked(dir: &Path, name: &str) -> AudioResult<PathBuf> {
    let path = dir.join(name);
    let io_err = |_| AudioError::Io;
    if !dir.is_absolute() || !fs::symlink_metadata(dir).map_err(io_err)?.is_dir()
        || !fs::symlink_metadata(&path).map_err(io_err)?.is_file() {
        return Err(AudioError::Io);
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64", debug_assertions))]
    const PINS: &str = include_str!("../target/debug/runtime/runtime.json");
    #[cfg(all(target_os = "macos", target_arch = "x86_64", not(debug_assertions)))]
    const PINS: &str = include_str!("../target/release/runtime/runtime.json");
    #[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
    const PINS: &str = include_str!("../runtime.json");
    let pins: serde_json::Value = serde_json::from_str(PINS)
        .map_err(|_| AudioError::Unsupported)?;
    let target = format!("{}-{}", consts::OS, consts::ARCH);
    let digest = pins[&target][name][3].as_str().ok_or(AudioError::Unsupported)?;
    let mut file = fs::File::open(&path).map_err(io_err)?;
    let mut hasher = Sha256::new();
    io::copy(&mut file, &mut hasher).map_err(io_err)?;
    if format!("{:x}", hasher.finalize()) != digest {
        return Err(AudioError::Unsupported);
    }
    Ok(path)
}

pub fn ffmpeg(dir: &Path) -> AudioResult<PathBuf> {
    checked(dir, if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" })
}

type Create = unsafe extern "C" fn(*mut c_void) -> *mut c_void;
type Process = unsafe extern "C" fn(*mut c_void, *mut f32, *const f32) -> f32;
type Destroy = unsafe extern "C" fn(*mut c_void);

pub struct Voice {
    #[cfg(windows)]
    _library: Library,
    create: Create,
    process: Process,
    destroy: Destroy,
}

impl Voice {
    #[cfg(target_os = "macos")]
    pub fn open(_: &Path) -> AudioResult<Self> {
        // Both Mac architectures link the verified Xiph 0.2 model statically.
        extern "C" {
            fn rnnoise_get_frame_size() -> c_int;
            fn rnnoise_create(model: *mut c_void) -> *mut c_void;
            fn rnnoise_process_frame(state: *mut c_void, out: *mut f32, input: *const f32) -> f32;
            fn rnnoise_destroy(state: *mut c_void);
        }
        // SAFETY: no arguments, and the linked ABI uses an int count.
        if unsafe { rnnoise_get_frame_size() } != VOICE_FRAME as c_int {
            return Err(AudioError::Unsupported);
        }
        Ok(Self { create: rnnoise_create, process: rnnoise_process_frame, destroy: rnnoise_destroy })
    }

    #[cfg(windows)]
    pub fn open(dir: &Path) -> AudioResult<Self> {
        let path = checked(dir, "rnnoise.dll")?;
        let unsupported = |_| AudioError::Unsupported;
        // SAFETY: absolute hash-checked builds with the RNNoise C ABI. Retain the
        // library for all function pointers and borrow it for every live state.
        unsafe {
            let lib = Library::new(path).map_err(unsupported)?;
            let frames = lib.get::<unsafe extern "C" fn() -> c_int>(b"rnnoise_get_frame_size").map_err(unsupported)?;
            if frames() != VOICE_FRAME as c_int {
                return Err(AudioError::Unsupported);
            }
            Ok(Self {
                create: *lib.get::<Create>(b"rnnoise_create").map_err(unsupported)?,
                process: *lib.get::<Process>(b"rnnoise_process_frame").map_err(unsupported)?,
                destroy: *lib.get::<Destroy>(b"rnnoise_destroy").map_err(unsupported)?,
                _library: lib,
            })
        }
    }

    pub fn channel(&self) -> AudioResult<Channel<'_>> {
        // SAFETY: null selects the pinned library's built-in model.
        let state = unsafe { (self.create)(std::ptr::null_mut()) };
        Ok(Channel(self, NonNull::new(state).ok_or(AudioError::Allocation)?))
    }
}

pub struct Channel<'a>(&'a Voice, NonNull<c_void>);
impl Drop for Channel<'_> {
    fn drop(&mut self) {
        // SAFETY: exactly one owner per non-null state, with its library alive.
        unsafe { (self.0.destroy)(self.1.as_ptr()) }
    }
}
impl RnNoiseChannel for Channel<'_> {
    fn process(&mut self, input: &[f32; VOICE_FRAME], out: &mut [f32; VOICE_FRAME]) -> AudioResult<()> {
        if input.iter().any(|v| !(-32768.0..=32767.0).contains(v)) {
            return Err(AudioError::InvalidPcm);
        }
        // SAFETY: buffers are disjoint, with the verified frame size, and the
        // exclusive state and both buffers are live for this synchronous call.
        let vad = unsafe { (self.0.process)(self.1.as_ptr(), out.as_mut_ptr(), input.as_ptr()) };
        if !vad.is_finite() || !out.iter().all(|v| v.is_finite()) {
            return Err(AudioError::NonFinite);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_runtime_and_detect_substitutions() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/debug/runtime");
        let exe = ffmpeg(&root).unwrap();
        let info = std::process::Command::new(exe).args(["-hide_banner", "-filters"]).output().unwrap();
        assert!(info.status.success());
        let filters = String::from_utf8_lossy(&info.stdout);
        if cfg!(windows) { assert!(filters.contains("rubberband")); }
        for name in ["afftdn", "acompressor", "alimiter", "asoftclip"] {
            assert!(filters.contains(name), "Missing {name}");
        }
        let voice = Voice::open(&root).unwrap();
        let mut channel = voice.channel().unwrap();
        let mut out = [f32::NAN; VOICE_FRAME];
        channel.process(&[0.; VOICE_FRAME], &mut out).unwrap();
        let temp = tempfile::tempdir().unwrap();
        for name in ["ffmpeg", "ffmpeg.exe", "rnnoise.dll", "librnnoise.dylib"] {
            fs::write(temp.path().join(name), b"invalid").unwrap();
        }
        assert!(ffmpeg(temp.path()).is_err());
        #[cfg(windows)]
        assert!(Voice::open(temp.path()).is_err());
        #[cfg(target_os = "macos")]
        assert!(Voice::open(temp.path()).is_ok()); // no dylib is loaded
    }
}
