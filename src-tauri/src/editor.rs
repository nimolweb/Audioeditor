use crate::{effects::{self, Effect}, protocol::{self, Op, Slice}, runtime};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap, fs::{self, File}, io::{Seek, Write},
    path::{Path, PathBuf}, time::Duration,
};
use wavecut_audio_core::{
    AudioError as Error, AudioResult as Result, BasicEffect, CancelToken, EncodeOptions,
    LocalCodecs, NativeEffects, Part, PcmStore, SessionMetadata,
    MAX_DISK_FRAMES, MAX_PARTS, MAX_PEAK_WIDTH,
};

const TIMEOUT: Duration = Duration::from_secs(1800);
const INPUT_TYPES: &[&str] = &[
    "wavecut", "wav", "mp3", "flac", "m4a", "aac", "ogg", "opus",
    "aif", "aiff", "wma", "webm", "mp4", "mov", "mkv",
];

pub trait Files {
    fn open(&mut self, extensions: &[&str]) -> Option<PathBuf>;
    fn open_tracks(&mut self, extensions: &[&str]) -> Vec<PathBuf> {
        self.open(extensions).into_iter().collect()
    }
    fn take_tracks(&mut self, id: u32) -> Vec<PathBuf> {
        self.take_grant(Some(id)).into_iter().collect()
    }
    fn save(&mut self, name: &str, extension: &str) -> Option<PathBuf>;
    fn take_grant(&mut self, drop_id: Option<u32>) -> Option<PathBuf>;
}

pub struct Editor {
    store: PcmStore,
    handles: BTreeMap<u32, Part>,
    last: u32,
    recording: Option<(File, u64)>,
    runtime: PathBuf,
    // Drop PCM and recording files before removing their private parent.
    recovery: crate::recovery::Recovery,
    scratch: tempfile::TempDir,
}

fn io<T>(r: std::io::Result<T>) -> Result<T> { r.map_err(|_| Error::Io) }

fn valid_file(path: &Path, extensions: &[&str], saving: bool) -> Result<()> {
    if !path.is_absolute() || path.components().any(|c| c == std::path::Component::ParentDir) {
        return Err(Error::Io);
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        let mut components = path.components();
        match components.next() {
            Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) => {}
            _ => return Err(Error::Io),
        }
        if components.any(|p| p.as_os_str().to_string_lossy().contains(':')) {
            return Err(Error::Io);
        }
    }
    let ext = path.extension().and_then(|e| e.to_str()).ok_or(Error::Unsupported)?;
    if !extensions.iter().any(|s| ext.eq_ignore_ascii_case(s)) {
        return Err(Error::Unsupported);
    }
    if !io(fs::symlink_metadata(path.parent().ok_or(Error::Io)?))?.is_dir() {
        return Err(Error::Io);
    }
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_file() => Ok(()),
        Err(e) if saving && e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        _ => Err(Error::Io),
    }
}

fn basename(path: &Path) -> Result<String> {
    Ok(path.file_name().ok_or(Error::Io)?.to_string_lossy().into_owned())
}

fn suggestion(name: &str, ext: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |p| p.0);
    // Keep dependent vowels, subscripts and combining marks in Khmer names.
    let mut safe = String::new();
    for c in stem.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)
        || matches!(*c, '\u{1780}'..='\u{17dd}' | '\u{0300}'..='\u{036f}')).take(80) {
        if safe.len() + c.len_utf8() > 230 { break; }
        safe.push(c);
    }
    let stem = safe.trim();
    let upper = stem.to_ascii_uppercase();
    let device = matches!(upper.as_str(), "AUX" | "NUL" | "CON" | "PRN")
        || ["COM","LPT"].iter().any(|prefix| upper.strip_prefix(*prefix)
            .is_some_and(|s| matches!(s.as_bytes(), [b'1'..=b'9'])));
    let stem = if stem.is_empty() || device { "Audio" } else { stem };
    let suffix = if ext == "wavecut" { "" } else { "-edited" };
    format!("{stem}{suffix}.{ext}")
}

impl Editor {
    pub fn new(parent: &Path, runtime: PathBuf) -> Result<Self> {
        let scratch = io(tempfile::Builder::new().prefix(crate::recovery::PREFIX).tempdir_in(parent))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            io(fs::set_permissions(scratch.path(), fs::Permissions::from_mode(0o700)))?;
        }
        Ok(Self {
            store: PcmStore::new_disk(scratch.path(), MAX_DISK_FRAMES)?,
            handles: BTreeMap::new(), last: 0, recording: None, runtime, recovery: io(crate::recovery::Recovery::new(scratch.path()))?, scratch,
        })
    }

    pub fn recording(&self) -> bool { self.recording.is_some() }

    fn register(&mut self, part: Part) -> Value {
        self.last += 1;
        self.handles.insert(self.last, part);
        json!({"id":self.last,"start":part.start,"length":part.length})
    }

    fn resolve(&self, slices: Vec<Slice>) -> Result<Vec<Part>> {
        if slices.len() > MAX_PARTS { return Err(Error::Limit); }
        let parts = slices.into_iter().map(|p| {
            let source = self.handles.get(&p.id).ok_or(Error::MissingClip)?;
            if p.length == 0 { return Err(Error::Range); }
            Ok(Part { id: source.id, start: p.start, length: p.length })
        }).collect::<Result<Vec<_>>>()?;
        self.store.length(&parts)?;
        Ok(parts)
    }

    fn codecs(&self) -> Result<LocalCodecs> {
        LocalCodecs::new(&runtime::ffmpeg(&self.runtime)?, self.scratch.path(),
            MAX_DISK_FRAMES, 4 * 1024 * 1024 * 1024, TIMEOUT)
    }

    fn import(&mut self, path: &Path, ct: &CancelToken) -> Result<Value> {
        valid_file(path, INPUT_TYPES, false)?;
        let name = basename(path)?;
        let (meta, part) = if name.to_ascii_lowercase().ends_with(".wavecut") {
            let f = io(File::open(path))?;
            let len = io(f.metadata())?.len();
            self.store.import_typed_session(f, len, ct)?
        } else {
            let (part, tags) = self.codecs()?.import_desktop(&mut self.store, path, ct)?;
            (SessionMetadata { tags, positions: None }, part)
        };
        Ok(json!({"part":self.register(part),"name":name,"tags":meta.tags,"positions":meta.positions}))
    }

    fn record_block(&mut self, data: &str, batch: bool) -> Result<()> {
        // Recorded blocks contain at most 8192 frames. The mix renderer can send 3 s.
        let limit: usize = if batch { 48000 * 3 * 8 } else { 65_536 };
        if data.is_empty() || data.len() > limit.div_ceil(3) * 4 { return Err(Error::Limit); }
        let buf = BASE64.decode(data).map_err(|_| Error::InvalidPcm)?;
        if buf.len() > limit || buf.len() % 8 != 0 || buf.chunks_exact(4).any(|b|
            !f32::from_le_bytes(b.try_into().unwrap()).is_finite()) {
            return Err(Error::InvalidPcm);
        }
        let (f, written) = self.recording.as_mut().ok_or(Error::InvalidPcm)?;
        let total = *written + buf.len() as u64;
        if total / 8 > self.store.remaining_frames() { return Err(Error::Limit); }
        io(f.write_all(&buf))?;
        *written = total;
        Ok(())
    }

    pub fn execute(&mut self, op: Op, files: &mut impl Files, ct: &CancelToken,
                   progress: impl Fn(u8)) -> Result<Value> {
        ct.check()?;
        if self.last == u32::MAX && op.job() { return Err(Error::Limit); }
        if self.recording() && op.job() && !matches!(op, Op::RecFinish {}) {
            return Err(Error::Processing);
        }
        match op {
            Op::CheckRecovery {} => return Ok(json!(io(self.recovery.scan())?)),
            Op::ClearSnapshot {} => io(self.recovery.clear())?,
            Op::ForgetRecovery {} => io(self.recovery.finish(false))?,
            Op::Recover {} => {
                if self.last != 0 {return Err(Error::Processing);}
                let file = self.recovery.previous().ok_or(Error::Io)?;
                let doc = self.import(&file,ct)?;
                if let Err(e) = self.recovery.finish(true) {
                    self.store.release_except(&[])?;
                    self.handles.clear();
                    self.last = 0;
                    return io(Err(e));
                }
                return Ok(doc);
            }
            Op::Snapshot { parts, tags, positions } => {
                let parts = self.resolve(parts)?;
                if self.store.length(&parts)? > MAX_DISK_FRAMES {return Err(Error::Limit);}
                let meta = SessionMetadata {tags, positions: Some(positions)};
                self.store.save_session_atomic(&self.recovery.snapshot, &meta, &parts, ct)?;
            }
            Op::Release { keep } => {
                if keep.len() > self.handles.len() { return Err(Error::Limit); }
                let retained = keep.iter().map(|k| self.handles.get(k)
                    .map(|p| (*k, *p)).ok_or(Error::MissingClip)).collect::<Result<BTreeMap<_, _>>>()?;
                self.store.release_except(&retained.values().map(|p| p.id).collect::<Vec<_>>())?;
                self.handles = retained;
            }
            Op::Pcm { parts } => {
                let pcm = self.store.samples(&self.resolve(parts)?)?;
                return Ok(Value::String(BASE64.encode(pcm)));
            }
            Op::Peaks { parts, width } => {
                if width == 0 || width as usize > MAX_PEAK_WIDTH { return Err(Error::Limit); }
                let peaks = self.store.peaks_cancel(&self.resolve(parts)?, width as i32, ct)?;
                let bytes: Vec<u8> = peaks.into_iter().flatten().flat_map(f32::to_le_bytes).collect();
                return Ok(Value::String(BASE64.encode(bytes)));
            }
            Op::RecStart {} => {
                if self.recording() { return Err(Error::Processing); }
                self.recording = Some((io(tempfile::tempfile_in(self.scratch.path()))?, 0));
            }
            Op::RecBlock { data, batch } => {
                if let Err(e) = self.record_block(&data, batch) {
                    self.recording = None;
                    return Err(e);
                }
            }
            Op::RecCancel {} => self.recording = None,
            Op::RecFinish {} => {
                let (mut f, len) = self.recording.take().ok_or(Error::Empty)?;
                io(f.rewind())?;
                let part = self.store.insert_pcm_reader(f, len, ct)?;
                return Ok(self.register(part));
            }
            Op::Demo {} => {
                let sample = self.scratch.path().join("Practice.flac");
                io(fs::write(&sample, include_bytes!("../../app/Practice.flac")))?;
                return self.import(&sample, ct);
            }
            Op::OpenTracks {} | Op::DropTracks { .. } => {
                let paths = match op {
                    Op::DropTracks { grant } => files.take_tracks(grant),
                    _ => files.open_tracks(INPUT_TYPES),
                };
                if paths.len() > 64 || self.last.checked_add(paths.len() as u32).is_none() {
                    return Err(Error::Limit);
                }
                // The UI releases any partially registered clips on error.
                let mut result = Vec::with_capacity(paths.len());
                for path in paths {
                    ct.check()?;
                    result.push(self.import(&path, ct)?);
                }
                return Ok(Value::Array(result));
            }
            Op::Open {} | Op::Startup {} | Op::Drop { .. } => {
                let selected = match op {
                    Op::Open {} => files.open(INPUT_TYPES),
                    Op::Drop { grant } => Some(files.take_grant(Some(grant)).ok_or(Error::Io)?),
                    _ => files.take_grant(None),
                };
                ct.check()?;
                if let Some(path) = selected { return self.import(&path, ct); }
            }
            Op::Effect { effect, args, parts, mix } => {
                let parts = self.resolve(parts)?;
                let mix = self.resolve(mix)?;
                if (effect == "mix") == mix.is_empty() { return Err(Error::InvalidEffect); }
                let effect = effects::parse(&effect, &args)?;
                progress(5);
                let part = match effect {
                    Effect::Basic(b) => {
                        if matches!(b, BasicEffect::Silence(_)) && !parts.is_empty() {
                            return Err(Error::InvalidEffect);
                        }
                        self.store.apply_basic(&parts, b, &mix, ct)?
                    }
                    #[cfg(target_os = "macos")]
                    Effect::Advanced(wavecut_audio_core::AdvancedEffect::Speed { factor, preserve_pitch: true }) =>
                        crate::stretch::render(&mut self.store, &parts, self.scratch.path(), 1. / factor, 1., ct)?,
                    #[cfg(target_os = "macos")]
                    Effect::Advanced(wavecut_audio_core::AdvancedEffect::Pitch { semitones }) =>
                        crate::stretch::render(&mut self.store, &parts, self.scratch.path(), 1., 2f64.powf(semitones / 12.), ct)?,
                    Effect::Advanced(a) => {
                        let native = NativeEffects::new(&runtime::ffmpeg(&self.runtime)?,
                            self.scratch.path(), MAX_DISK_FRAMES, TIMEOUT)?;
                        progress(15);
                        native.apply(&mut self.store, &parts, a, ct)?
                    }
                    Effect::Voice(percent) => {
                        let voice = runtime::Voice::open(&self.runtime)?;
                        progress(15);
                        self.store.clean_voice(&parts, percent, ct, || voice.channel())?
                    }
                };
                progress(100);
                return Ok(self.register(part));
            }
            Op::Save { parts, name, tags, positions } => {
                let parts = self.resolve(parts)?;
                let meta = SessionMetadata { tags, positions: Some(positions) };
                meta.validate(self.store.length(&parts)?)?;
                if let Some(path) = files.save(&suggestion(&name, "wavecut"), "wavecut") {
                    valid_file(&path, &["wavecut"], true)?;
                    self.store.save_session_atomic(&path, &meta, &parts, ct)?;
                    return Ok(Value::String(basename(&path)?));
                }
            }
            Op::Export { parts, name, tags, format, rate, channels, bitrate, preview, max_bytes } => {
                let parts = self.resolve(parts)?;
                let (format, ext) = protocol::format(&format).ok_or(Error::Unsupported)?;
                if !matches!(rate, 22050 | 32000 | 44100 | 48000) || !matches!(channels, 1 | 2)
                    || !(32..=320).contains(&bitrate)
                    || max_bytes.is_some_and(|n| !(1_000_000..=4_000_000_000).contains(&n)) {
                    return Err(Error::Unsupported);
                }
                let options = EncodeOptions { format, rate, channels, bitrate_kbps: bitrate, tags };
                if preview {
                    if self.store.length(&parts)? > 480_000 { return Err(Error::Limit); }
                    let dir = io(tempfile::tempdir_in(self.scratch.path()))?;
                    let temp = dir.path().join(format!("preview.{ext}"));
                    let codecs = self.codecs()?;
                    codecs.export(&self.store, &parts, &options, &temp, ct)?;
                    let (part, _) = codecs.import_desktop(&mut self.store, &temp, ct)?;
                    return Ok(self.register(part));
                }
                if let Some(path) = files.save(&suggestion(&name, ext), ext) {
                    valid_file(&path, &[ext], true)?;
                    // Enforce the upload ceiling before the atomic destination swap.
                    let encoder = LocalCodecs::new(&runtime::ffmpeg(&self.runtime)?, self.scratch.path(),
                        MAX_DISK_FRAMES, max_bytes.unwrap_or(4 * 1024 * 1024 * 1024), TIMEOUT)?;
                    encoder.export(&self.store, &parts, &options, &path, ct)?;
                    return Ok(Value::String(basename(&path)?));
                }
            }
            _ => return Err(Error::Unsupported),
        }
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Dialog(Option<PathBuf>);
    impl Files for Dialog {
        fn open(&mut self, _: &[&str]) -> Option<PathBuf> { self.0.take() }
        fn save(&mut self, name: &str, _: &str) -> Option<PathBuf> {
            assert!(!name.contains(['/', '\\', ':']));
            self.0.take()
        }
        fn take_grant(&mut self, _: Option<u32>) -> Option<PathBuf> { None }
    }

    fn editor(temp: &Path) -> Editor {
        Editor::new(temp, Path::new(env!("CARGO_MANIFEST_DIR")).join("target/debug/runtime")).unwrap()
    }

    fn send(editor: &mut Editor, mut req: Value, path: Option<&Path>) -> Result<Value> {
        if req["op"] != "release" { req["seq"] = json!(42); }
        let (_, op) = Op::parse(&req.to_string()).unwrap();
        editor.execute(op, &mut Dialog(path.map(Path::to_owned)), &CancelToken::default(), |_| {})
    }

    #[test]
    #[ignore = "runs against the packaged release runtime"]
    fn two_hour_record_and_export() {
        let root = tempfile::tempdir().unwrap();
        let runtime = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/release/runtime");
        let mut host = Editor::new(root.path(), runtime).unwrap();
        send(&mut host, json!({"op":"recStart"}), None).unwrap();
        // Accelerated silence through the same append path as the microphone.
        let frames = 48_000_u64 * 7200;
        let block = BASE64.encode(vec![0; 8192 * 8]);
        for _ in 0..frames/8192 { host.record_block(&block, false).unwrap(); }
        if frames%8192 != 0 {
            host.record_block(&BASE64.encode(vec![0; (frames%8192*8) as usize]), false).unwrap();
        }
        let part = send(&mut host,json!({"op":"recFinish"}),None).unwrap();
        assert_eq!(part["length"], frames);
        let end = json!({"id":part["id"],"start":frames-48000,"length":48000});
        let tail = send(&mut host,json!({"op":"pcm","parts":[end]}),None).unwrap();
        assert_eq!(BASE64.decode(tail.as_str().unwrap()).unwrap().len(),384000);
        let path = root.path().join("speech.m4a");
        let req = json!({"op":"export","parts":[part],"name":"speech","tags":{},
            "format":"m4a","channels":1,"rate":48000,"bitrate":48,"maxBytes":50000000});
        send(&mut host,req,Some(&path)).unwrap();
        assert!((1000..=50000000).contains(&fs::metadata(&path).unwrap().len()));
        let doc = send(&mut host,json!({"op":"open"}),Some(&path)).unwrap();
        assert!(doc["part"]["length"].as_u64().unwrap().abs_diff(frames)<2048);
        println!("PASS 2-hour recording, last-second read, AAC export under 50 MB and reopen");
    }

    #[test]
    fn localized_save_names() {
        assert_eq!(suggestion("សាកល្បង.wav", "wavecut"), "សាកល្បង.wavecut");
        assert_eq!(suggestion("../A:Test.wav", "flac"), "ATest-edited.flac");
        assert_eq!(suggestion("Com1.mp3", "wavecut"), "Audio.wavecut");
        assert!(suggestion(&"ក".repeat(100), "wavecut").len() <= 255);
    }

    #[test]
    fn rejected_files_leave_the_open_recording_and_destination_intact() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = editor(dir.path());
        let part = send(&mut host, json!({"op":"effect","effect":"silence","args":[1],"parts":[]}), None).unwrap();
        let path = dir.path().join("original.mkv");
        let contents = b"#EXTM3U\nmissing.wav\n";
        fs::write(&path, contents).unwrap();
        assert!(send(&mut host, json!({"op":"open"}), Some(&path)).is_err());
        let save = json!({"op":"save","parts":[part],"name":"original","positions":[0,0,0],"tags":{}});
        assert!(send(&mut host, save, Some(&path)).is_err());
        assert_eq!(fs::read(path).unwrap().as_slice(), contents);
        assert_eq!(host.store.used_frames(), 48000);
        let first = json!({"op":"pcm","parts":[{"id":part["id"],"start":0,"length":1}]});
        assert_eq!(send(&mut host, first, None).unwrap(), BASE64.encode([0u8; 8]));
    }

    #[test]
    fn recording_edit_reopen_release() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("sessions");
        fs::create_dir(&work).unwrap();
        let mut host = editor(&work);
        let path = dir.path().join("test.wavecut");
        let pcm = [0.25f32, -0.5, 1., -1.].into_iter().flat_map(f32::to_le_bytes).collect::<Vec<_>>();
        send(&mut host, json!({"op":"recStart"}), None).unwrap();
        send(&mut host, json!({"op":"recBlock","data":BASE64.encode(&pcm)}), None).unwrap();
        let part = send(&mut host, json!({"op":"recFinish"}), None).unwrap();
        let changed = send(&mut host, json!({"op":"effect","effect":"reverse","args":[],"parts":[part]}),None).unwrap();
        let ranges = json!([changed,part]);
        let req = json!({"op":"pcm","parts":ranges});
        let expected = [&pcm[8..], &pcm[..8], &pcm[..]].concat();
        assert_eq!(send(&mut host, req.clone(), None).unwrap(), BASE64.encode(expected));
        let peaks = send(&mut host, json!({"op":"peaks","parts":ranges,"width":4}),None).unwrap();
        assert_eq!(BASE64.decode(peaks.as_str().unwrap()).unwrap().len(), 64);
        let save = json!({"op":"save","parts":ranges,"tags":{"title":"សាកល្បង"},"positions":[1,4,0],"name":"../../x"});
        assert_eq!(send(&mut host, save.clone(), None).unwrap(), Value::Null);
        assert_eq!(send(&mut host, save, Some(&path)).unwrap(), "test.wavecut");
        let doc = send(&mut host, json!({"op":"open"}), Some(&path)).unwrap();
        assert_eq!(doc["tags"]["title"], "សាកល្បង");
        assert_eq!(doc["positions"], json!([1,4,0]));
        assert_eq!(send(&mut host, json!({"op":"pcm","parts":[doc["part"]]}),None).unwrap(),
            send(&mut host, req.clone(),None).unwrap());
        assert!(send(&mut host, json!({"op":"release","keep":[9900]}),None).is_err());
        assert_eq!(host.store.used_frames(), 8);
        send(&mut host, json!({"op":"release","keep":[]}),None).unwrap();
        assert_eq!(host.store.used_frames(), 0);
        assert!(send(&mut host, req, None).is_err());
        drop(host);
        assert_eq!(work.read_dir().unwrap().count(), 0);
    }

    #[test]
    fn reject_bad_blocks_and_cancel_without_leaks() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = editor(dir.path());
        for data in ["bad".to_string(), BASE64.encode([1; 7]), BASE64.encode([255; 8]), "A".repeat(88000)] {
            send(&mut host, json!({"op":"recStart"}), None).unwrap();
            assert!(send(&mut host, json!({"op":"recBlock","data":data}),None).is_err());
            assert!(!host.recording());
        }
        assert!(send(&mut host, json!({"op":"drop","grant":1}),None).is_err());
        let ct = CancelToken::default();
        let op = Op::Effect { effect:"silence".into(), args:vec![0.1], parts:vec![], mix:vec![] };
        assert_eq!(host.execute(op, &mut Dialog::default(), &ct, |_| ct.cancel()), Err(Error::Cancelled));
        assert_eq!(host.store.used_frames(), 0);
    }

    #[test]
    fn real_speech_effects_and_seven_exports() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = editor(dir.path());
        let doc = send(&mut host, json!({"op":"demo"}),None).unwrap();
        let mut part = doc["part"].clone();
        part["length"] = json!(96000);
        part["start"] = json!(120000);
        for (key,args,min,max) in [
            ("rnnoise", vec![100.], 96000, 96000),
            ("pitch", vec![2.], 80000, 112000),
            ("speed", vec![1.25,1.], 65000, 88000),
            ("compressor", vec![-18.,4.,10.,150.,3.], 96000, 96000),
        ] {
            let clip = send(&mut host, json!({"op":"effect","parts":[part],"effect":key,"args":args}),None)
                .unwrap_or_else(|e| panic!("{key} failed: {e:?}"));
            let n = clip["length"].as_u64().unwrap();
            assert!((min..=max).contains(&n), "{key} rendered {n}");
            let data = send(&mut host, json!({"op":"pcm","parts":[clip]}), None).unwrap();
            let pcm = BASE64.decode(data.as_str().unwrap()).unwrap();
            assert!(pcm.chunks_exact(4).any(|s| f32::from_le_bytes(s.try_into().unwrap()).abs() > 0.001));
            println!("PASS {key}: {n} frames");
        }
        for key in wavecut_audio_core::EXPORT_FORMATS {
            let ext = protocol::format(key).unwrap().1;
            let path = dir.path().join(format!("output-{key}.{ext}"));
            let req = json!({"op":"export","name":"practice","format":key,"rate":48000,
                "channels":2,"bitrate":192,"parts":[part],"tags":{"title":"សាកល្បង"}});
            let mut probe = req.clone();
            probe["preview"] = json!(true);
            if matches!(ext, "opus" | "m4a") { probe["bitrate"] = json!(41); probe["channels"] = json!(1); }
            let result = send(&mut host, probe, None).unwrap();
            assert!(result["length"].as_u64().unwrap().abs_diff(96000) < 2400);
            send(&mut host, req, Some(&path)).unwrap_or_else(|e| panic!("export {key}: {e:?}"));
            let reopened = send(&mut host, json!({"op":"open"}),Some(&path)).unwrap();
            let n = reopened["part"]["length"].as_u64().unwrap();
            assert!(n.abs_diff(96000) < 2400, "{key} reopened with {n}");
            println!("PASS {key} reopened: {n} frames");
        }
    }
}
