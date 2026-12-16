//! Exercise the desktop protocol and the real platform runtimes. The input
//! directory is populated by tests/cases.cjs using the staged editor controls.
#![cfg(any(windows, target_os = "macos"))]
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{fs, path::{Path, PathBuf}, process::Command};
use wavecut_audio_core::CancelToken;
use wavecut_desktop::{editor::{Editor, Files}, protocol::Op, runtime};

struct Picker(Option<PathBuf>);
impl Files for Picker {
    fn open(&mut self, _: &[&str]) -> Option<PathBuf> { self.0.take() }
    fn save(&mut self, _: &str, _: &str) -> Option<PathBuf> { self.0.take() }
    fn take_grant(&mut self, _: Option<u32>) -> Option<PathBuf> { self.0.take() }
}

fn runtime_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("target/debug/runtime")
}

fn run(editor: &mut Editor, mut message: Value, file: Option<&Path>) -> Value {
    message["seq"] = json!(1);
    let (_, op) = Op::parse(&message.to_string()).unwrap();
    editor.execute(op, &mut Picker(file.map(Path::to_owned)), &CancelToken::default(), |_| {})
        .unwrap_or_else(|e| panic!("{} {} failed: {e:?}", message["op"], message["effect"]))
}

fn samples(editor: &mut Editor, clip: &Value) -> Vec<u8> {
    let data = run(editor, json!({"op":"pcm","parts":[clip]}), None);
    let bytes = STANDARD.decode(data.as_str().unwrap()).unwrap();
    assert_eq!(bytes.len() as u64, clip["length"].as_u64().unwrap() * 8);
    assert!(bytes.chunks_exact(4).all(|s| f32::from_le_bytes(s.try_into().unwrap()).is_finite()));
    bytes
}

#[test]
fn desktop_effects() {
    let dir = tempfile::tempdir().unwrap();
    let mut editor = Editor::new(dir.path(), runtime_dir()).unwrap();
    let input = Path::new("target/desktop-check");
    let cases: std::collections::BTreeMap<String, Value> =
        serde_json::from_slice(&fs::read(input.join("requests.json")).unwrap()).unwrap();
    assert_eq!(cases.len(), 31);
    let speech = run(&mut editor, json!({"op":"demo"}), None);
    assert_eq!(speech["part"]["id"], 1);
    run(&mut editor, json!({"op":"recStart"}), None);
    let tone = fs::read(input.join("calibration.pcm")).unwrap();
    for block in tone.chunks(65536) {
        run(&mut editor, json!({"op":"recBlock","data":STANDARD.encode(block)}), None);
    }
    let source = run(&mut editor, json!({"op":"recFinish"}), None);
    assert_eq!(source["id"], 2);
    let silent = run(&mut editor, json!({"op":"effect","effect":"silence","args":[1],"parts":[]}), None);
    assert_eq!(silent["id"], 3);
    let out = input.join("rendered");
    fs::create_dir_all(&out).unwrap();
    for (key, request) in cases {
        let clip = run(&mut editor, request, None);
        let data = samples(&mut editor, &clip);
        let name = format!("{key}.pcm");
        assert!(!data.is_empty());
        if key == "trimSilence" { assert_eq!(data.len(), 52800 * 8); }
        if matches!(key.as_str(), "silence" | "mute") { assert!(data.iter().all(|b| *b == 0)); }
        #[cfg(windows)]
        {
            let reference = fs::read(input.join("reference").join(&name)).unwrap();
            assert_eq!(data.len(), reference.len(), "{key} frame count");
            let mut max = 0f32;
            for (a,b) in data.chunks_exact(4).zip(reference.chunks_exact(4)) {
                let delta = (f32::from_le_bytes(a.try_into().unwrap()) -
                    f32::from_le_bytes(b.try_into().unwrap())).abs();
                assert!(delta.is_finite());
                max = max.max(delta);
            }
            println!("Windows reference {key} max_error={max}");
            assert!(max <= 2e-6, "{key}: {max}");
        }
        fs::write(out.join(name), data).unwrap();
    }
    assert!(samples(&mut editor, &source) == tone);
    println!("PASS all 31 render cases including every editor effect");
}

#[test]
fn original_picker_extensions() {
    let dir = tempfile::tempdir().unwrap();
    let mut editor = Editor::new(dir.path(), runtime_dir()).unwrap();
    let ffmpeg = runtime::ffmpeg(&runtime_dir()).unwrap();
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("app/Practice.flac");
    for (ext, codec) in [
        ("aac","aac"), ("aif","pcm_s16be"), ("aiff","pcm_s16be"), ("wma","wmav2"),
        ("webm","libopus"), ("mov","aac"), ("mkv","flac"), ("mp4","aac"),
    ] {
        let file = dir.path().join(format!("សាកល្បង.{ext}"));
        let status = Command::new(&ffmpeg)
            .args(["-nostdin","-hide_banner","-loglevel","error","-ss","2.5","-i"])
            .arg(&source).args(["-t","2","-vn","-c:a",codec]).arg(&file).status().unwrap();
        assert!(status.success(), "fixture {ext}");
        let doc = run(&mut editor, json!({"op":"open"}), Some(&file));
        let bytes = samples(&mut editor, &doc["part"]);
        assert!((bytes.len()/8).abs_diff(96000) <= 4800, "{ext} duration");
        assert!(bytes.chunks_exact(4).any(|s| f32::from_le_bytes(s.try_into().unwrap()).abs()>0.01));
        assert_eq!(doc["name"], format!("សាកល្បង.{ext}"));
        println!("PASS import {ext} frames={}", bytes.len()/8);
    }
}

#[test]
fn m4a_selection_reopens_at_sample_length() {
    let dir = tempfile::tempdir().unwrap();
    let mut editor = Editor::new(dir.path(), runtime_dir()).unwrap();
    let clip = run(&mut editor, json!({"op":"demo"}), None);
    for (channels, length) in [(1, 95971), (2, 96000)] {
        let path = dir.path().join(format!("តេស្ត-{channels}.m4a"));
        run(&mut editor, json!({
            "op":"export", "parts":[{"id":clip["part"]["id"],"start":120000,"length":length}],
            "name":"Test.wav", "tags":{"title":"សាកល្បង"}, "format":"m4a",
            "rate":48000, "channels":channels, "bitrate":128
        }), Some(&path));
        let reopened = run(&mut editor,json!({"op":"open"}),Some(&path));
        assert_eq!(reopened["part"]["length"],length);
        assert_eq!(reopened["tags"]["title"],"សាកល្បង");
        let pcm = samples(&mut editor, &reopened["part"]);
        assert!(pcm.chunks_exact(4).any(|s| f32::from_le_bytes(s.try_into().unwrap()).abs()>0.01));
        println!("PASS M4A {channels} channels {length} frames and Khmer metadata");
    }
}
