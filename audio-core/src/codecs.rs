//! Local, host-granted files only. FFmpeg never receives a user-supplied path.
//! Inputs are copied once into private scratch and output is committed last.
use super::{
    directory, io, target_ok, wait_checked, AudioError, AudioResult, CancelToken, Command,
    DiskRoot, Duration, File, NativeEffects, Part, Path, PcmStore, Read, Stage, Stdio, Write, fs,
};
use std::collections::BTreeMap;
use std::path::PathBuf;

pub type CodecTags = BTreeMap<String, String>;
const KEYS: [&str; 7] = ["title", "artist", "album", "date", "genre", "track", "comment"];
const MAX_META: u64 = 1024 * 1024;
const MAX_BYTES: u64 = 4 * 1024 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AudioFormat { Wav16, Wav24, Mp3, Flac, M4a, Ogg, Opus }

impl AudioFormat {
    fn settings(self) -> (&'static str, &'static str, &'static str) {
        match self {
            Self::Wav16 => ("pcm_s16le", "wav", "wav"),
            Self::Wav24 => ("pcm_s24le", "wav", "wav"),
            Self::Mp3 => ("libmp3lame", "mp3", "mp3"),
            Self::Flac => ("flac", "flac", "flac"),
            Self::M4a => ("aac", "ipod", "m4a"),
            Self::Ogg => ("libvorbis", "ogg", "ogg"),
            Self::Opus => ("libopus", "opus", "opus"),
        }
    }
}

#[derive(Clone, Debug)]
pub struct EncodeOptions {
    pub format: AudioFormat,
    pub rate: u32,
    pub channels: u8,
    pub bitrate_kbps: u32,
    pub tags: CodecTags,
}

impl EncodeOptions {
    fn configure(&self, cmd: &mut Command, path: &Path) -> AudioResult<()> {
        let (codec, mux, ext) = self.format.settings();
        if !matches!(self.rate, 22050 | 32000 | 44100 | 48000 | 96000)
            || !matches!(self.channels, 1 | 2)
            || !path.extension().and_then(|e| e.to_str()).is_some_and(|s| s.eq_ignore_ascii_case(ext))
            || self.tags.len() > KEYS.len()
        {
            return Err(AudioError::InvalidEffect);
        }
        let rate = if self.format == AudioFormat::Opus { 48000 } else { self.rate };
        cmd.args(["-map", "0:a:0", "-c:a", codec, "-ac"]).arg(self.channels.to_string())
            .arg("-ar").arg(rate.to_string());
        match self.format {
            AudioFormat::Ogg => {
                let quality = ((f64::from(self.bitrate_kbps) - 64.0) / 32.0).clamp(1.0, 10.0);
                cmd.arg("-q:a").arg(quality.to_string());
            }
            AudioFormat::Mp3 | AudioFormat::M4a | AudioFormat::Opus => {
                cmd.arg("-b:a").arg(format!("{}k", self.bitrate_kbps.clamp(32, 320)));
            }
            _ => {}
        }
        for (k, v) in &self.tags {
            if !KEYS.contains(&k.as_str()) || v.contains('\0') || v.encode_utf16().take(1025).count() > 1024 {
                return Err(AudioError::InvalidEffect);
            }
            if !v.trim().is_empty() {
                cmd.arg("-metadata").arg(format!("{k}={v}"));
            }
        }
        if self.format == AudioFormat::M4a && rate == 48000 {
            cmd.args(["-movie_timescale", "48000"]);
        }
        cmd.args(["-f", mux]);
        Ok(())
    }
}

// FFmetadata uses backslash quoting, including escaped physical line breaks.
// Stop at chapter/stream sections and keep just the editor's seven inert fields.
fn tags(text: &str) -> AudioResult<CodecTags> {
    let mut result = CodecTags::new();
    let mut line = String::new();
    let mut escaped = false;
    for ch in text.chars().chain(std::iter::once('\n')) {
        if ch == '\r' { continue; }
        if escaped {
            line.push(ch);
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '\n' {
            if line.starts_with('[') { break; }
            if let Some((key, value)) = line.split_once('=') {
                let key = key.to_ascii_lowercase();
                if KEYS.contains(&key.as_str()) {
                    if value.len() > 16_384 || value.contains('\0') { return Err(AudioError::Limit); }
                    result.entry(key).or_insert_with(|| value.to_owned());
                }
            }
            line.clear();
        } else {
            line.push(ch);
        }
    }
    Ok(result)
}

fn granted(path: &Path) -> AudioResult<()> {
    if !path.is_absolute() || path.file_name().is_none() { return Err(AudioError::Io); }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        // Reject UNC/device namespaces before touching the filesystem. Hosts
        // must still exclude mapped network drives from the granted roots.
        let mut parts = path.components();
        match parts.next() {
            Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) => {}
            _ => return Err(AudioError::Io),
        }
        if parts.any(|p| p.as_os_str().to_string_lossy().contains(':')) {
            return Err(AudioError::Io);
        }
    }
    directory(path.parent().ok_or(AudioError::Io)?)?;
    target_ok(path)
}

fn copy_checked(mut src: File, dest: &mut File, cap: u64, ct: &CancelToken) -> AudioResult<u64> {
    let size = io(src.metadata())?.len();
    if size > cap { return Err(AudioError::Limit); }
    if size == 0 { return Err(AudioError::Empty); }
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0;
    loop {
        ct.check()?;
        let n = io(src.read(&mut buf))?;
        if n == 0 { break; }
        total += n as u64;
        if total > size { return Err(AudioError::Limit); }
        io(dest.write_all(&buf[..n]))?;
    }
    if total != size { return Err(AudioError::Io); }
    Ok(total)
}

// Always a fixed name within a newly created, host-private operation directory.
struct Output(PathBuf, u64);
impl Output {
    fn add(cmd: &mut Command, root: &DiskRoot, name: &str, cap: u64) -> Self {
        let path = root.0.join(name);
        // Ask for one byte beyond the limit to distinguish exact fits from
        // truncated files. A final mux packet can exceed -fs. Recheck after exit.
        cmd.arg("-fs").arg((cap + 1).to_string()).arg(&path);
        Self(path, cap)
    }
    fn check(&self) -> AudioResult<()> {
        match fs::symlink_metadata(&self.0) {
            Ok(meta) if !meta.is_file() => Err(AudioError::Io),
            Ok(meta) if meta.len() > self.1 => Err(AudioError::Limit),
            Ok(_) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(AudioError::Io),
        }
    }
}

impl Drop for Output {
    fn drop(&mut self) { let _ = fs::remove_file(&self.0); }
}

pub struct LocalCodecs {
    native: NativeEffects,
    max_bytes: u64,
}

impl LocalCodecs {
    /// Bootstrap supplies verified FFmpeg and a trusted private scratch parent.
    /// Encoded input/output and decoded PCM have independent limits.
    pub fn new(exe: &Path, parent: &Path, max_frames: u64, max_bytes: u64, timeout: Duration) -> AudioResult<Self> {
        if !(1..=MAX_BYTES).contains(&max_bytes) { return Err(AudioError::Limit); }
        Ok(Self { native: NativeEffects::new(exe, parent, max_frames, timeout)?, max_bytes })
    }

    fn command(&self, root: &DiskRoot) -> Command {
        let mut cmd = Command::new(&self.native.exe);
        cmd.current_dir(&root.0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-n", "-xerror",
                   "-max_alloc", "67108864", "-protocol_whitelist", "file"]);
        #[cfg(windows)] {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        cmd
    }

    fn run(&self, cmd: &mut Command, outputs: &[&Output], ct: &CancelToken) -> AudioResult<()> {
        ct.check()?;
        let mut child = io(cmd.spawn())?;
        wait_checked(&mut child, self.native.timeout, ct, || {
            for output in outputs { output.check()?; }
            Ok(())
        })
    }

    /// The native host must authorize a stable local regular file.
    pub fn import(&self, store: &mut PcmStore, source: &Path, ct: &CancelToken) -> AudioResult<(Part, CodecTags)> {
        self.decode(store, source, ct, false)
    }

    /// The desktop picker also accepts local AAC, AIFF, ASF and Matroska audio.
    /// Keep the default importer narrow and do not enable playlists or network protocols.
    pub fn import_desktop(&self, store: &mut PcmStore, source: &Path, ct: &CancelToken) -> AudioResult<(Part, CodecTags)> {
        self.decode(store, source, ct, true)
    }

    fn decode(&self, store: &mut PcmStore, source: &Path, ct: &CancelToken, desktop: bool) -> AudioResult<(Part, CodecTags)> {
        ct.check()?;
        granted(source)?;
        let frames = self.native.max_frames.min(store.remaining_frames());
        if frames == 0 { return Err(AudioError::Limit); }
        let root = DiskRoot::new(&self.native.parent)?;
        let mut input = Stage::new(&root.0)?;
        copy_checked(io(File::open(source))?, input.file.as_mut().ok_or(AudioError::Io)?, self.max_bytes, ct)?;
        drop(input.file.take());
        let mut cmd = self.command(&root);
        let formats = if desktop {
            "wav,mp3,flac,ogg,mov,mp4,m4a,3gp,3g2,mj2,aac,aiff,asf,matroska,webm"
        } else {
            "wav,mp3,flac,ogg,mov,mp4,m4a,3gp,3g2,mj2"
        };
        cmd.args(["-format_whitelist", formats, "-i"])
            .arg(&input.path)
            .args(["-map", "0:a:0", "-vn", "-sn", "-dn", "-c:a", "pcm_f32le", "-ar", "48000", "-ac", "2", "-f", "f32le"]);
        let pcm = Output::add(&mut cmd, &root, "decoded.pcm", frames * 8);
        cmd.args(["-map_metadata", "0", "-map_metadata", "0:s:a:0", "-map_chapters", "-1", "-f", "ffmetadata"]);
        let meta = Output::add(&mut cmd, &root, "tags.txt", MAX_META);
        self.run(&mut cmd, &[&pcm, &meta], ct)?;
        let metadata = tags(&io(fs::read_to_string(&meta.0))?)?;
        let file = io(File::open(&pcm.0))?;
        let len = io(file.metadata())?.len();
        if len % 8 != 0 { return Err(AudioError::InvalidPcm); }
        let exact = crate::m4a_frames(io(File::open(&input.path))?, len / 8);
        let part = store.insert_pcm_reader(file, exact * 8, ct)?;
        Ok((part, metadata))
    }

    /// Only replace the authorized destination after a complete encode, bounded
    /// copy, data sync and final cancellation check, all under exclusive host access.
    pub fn export(&self, store: &PcmStore, parts: &[Part], options: &EncodeOptions,
                  destination: &Path, ct: &CancelToken) -> AudioResult<u64> {
        ct.check()?;
        granted(destination)?;
        let n = store.length(parts)?;
        if n == 0 { return Err(AudioError::Empty); }
        if n > self.native.max_frames { return Err(AudioError::Limit); }
        let root = DiskRoot::new(&self.native.parent)?;
        let mut input = Stage::new(&root.0)?;
        let mut cmd = self.command(&root);
        cmd.args(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]).arg(&input.path);
        options.configure(&mut cmd, destination)?;
        store.write_pcm_cancel(parts, input.file.as_mut().ok_or(AudioError::Io)?, ct)?;
        drop(input.file.take());
        let out = Output::add(&mut cmd, &root, "encoded.bin", self.max_bytes);
        self.run(&mut cmd, &[&out], ct)?;
        ct.check()?;
        let mut stage = Stage::new(destination.parent().ok_or(AudioError::Io)?)?;
        let mut file = stage.file.take().ok_or(AudioError::Io)?;
        let size = copy_checked(io(File::open(&out.0))?, &mut file, self.max_bytes, ct)?;
        io(file.sync_all())?;
        drop(file);
        granted(destination)?;
        ct.check()?;
        io(fs::rename(&stage.path, destination))?;
        stage.committed = true;
        Ok(size)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metadata_quoting_and_limits() {
        let m = tags(";FFMETADATA1\ntitle=សាកល្បង\\=1\\;\\#\\\\\nARTIST=name\\\ncontinued\nurl=ignored\n[CHAPTER]\ntitle=other").unwrap();
        assert_eq!(m["title"], "សាកល្បង=1;#\\");
        assert_eq!(m["artist"], "name\ncontinued");
        assert_eq!(m.len(), 2);
        assert_eq!(tags(&format!("title={}", "a".repeat(16385))), Err(AudioError::Limit));
    }

    #[test]
    fn invalid_settings() {
        let mut opts = EncodeOptions { format: AudioFormat::Wav16, rate: 48000, channels: 2, bitrate_kbps: 192, tags: CodecTags::new() };
        let bad = |o: &EncodeOptions, p: &str| o.configure(&mut Command::new("unused"), Path::new(p)).is_err();
        assert!(bad(&opts, "x.mp3"));
        opts.channels = 3;
        assert!(bad(&opts, "x.wav"));
        opts.channels = 1;
        opts.rate = 12345;
        assert!(bad(&opts, "x.wav"));
        opts.rate = 44100;
        for (k,v) in [("url", "no".into()), ("title", "a\0b".into()), ("artist", "a".repeat(1025))] {
            opts.tags = CodecTags::from([(k.into(), v)]);
            assert!(bad(&opts, "x.wav"));
        }
    }

    #[cfg(windows)]
    #[test]
    fn reject_network_namespace_and_alternate_stream() {
        for p in [r"\\invalid.invalid\share\file.wav", r"\\?\UNC\invalid.invalid\share\file.wav",
                  r"\\.\PhysicalDrive0", r"C:\folder\file:stream.wav", r"C:\folder:stream\file.wav"] {
            assert_eq!(granted(Path::new(p)), Err(AudioError::Io));
        }
    }

    #[cfg(unix)]
    #[test]
    fn local_paths_only() {
        let dir = std::env::temp_dir().join(format!("wavecut-codecs-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let link = dir.join("alias.wav");
        std::os::unix::fs::symlink(dir.join("source.wav"), &link).unwrap();
        assert!(granted(&link).is_err());
        assert!(granted(Path::new("https://example.invalid/x")).is_err());
        fs::remove_file(link).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    #[ignore = "requires pinned Windows FFmpeg and spoken reference"]
    fn active_ffmpeg_cancel_and_timeout() {
        use std::time::Instant;
        let parent = PathBuf::from(std::env::var_os("WAVECUT_CODEC_DIR").unwrap());
        let exe = PathBuf::from(std::env::var_os("WAVECUT_FFMPEG").unwrap());
        let codec = LocalCodecs::new(&exe, &parent, 500_000, 8_000_000, Duration::from_secs(15)).unwrap();
        let before = fs::read_dir(&parent).unwrap().count();
        for cancel in [true, false] {
            let ct = CancelToken::default();
            let root = DiskRoot::new(&parent).unwrap();
            let mut cmd = codec.command(&root);
            // Pace the real input so the test can witness active output before
            // asking the shared native wait loop to interrupt this process.
            cmd.args(["-re", "-f", "f32le", "-ar", "48000", "-ac", "2", "-i"])
                .arg(parent.join("source.pcm")).args(["-flush_packets", "1", "-f", "f32le"]);
            let out = Output::add(&mut cmd, &root, "active.pcm", 2_000_000);
            let mut child = cmd.spawn().unwrap();
            let start = Instant::now();
            let mut saw_audio = false;
            let timeout = if cancel { Duration::from_secs(10) } else { Duration::from_millis(1600) };
            let result = wait_checked(&mut child, timeout, &ct, || {
                if fs::metadata(&out.0).is_ok_and(|m| m.len() > 0) {
                    saw_audio = true;
                    if cancel { ct.cancel(); }
                }
                Ok(())
            });
            let status = child.try_wait().unwrap().expect("process must be reaped");
            assert!(saw_audio && !status.success());
            assert_eq!(result, Err(if cancel { AudioError::Cancelled } else { AudioError::Timeout }));
            assert!(start.elapsed() < Duration::from_secs(5));
            println!("PASS ffmpeg active {result:?}, output observed and process reaped");
            drop(out);
            drop(root);
            assert_eq!(fs::read_dir(&parent).unwrap().count(), before);
        }
    }
}
