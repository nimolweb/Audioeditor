#![cfg(any(windows, target_os = "macos"))]
use std::{path::{Path,PathBuf},process::Command,fs};
use serde_json::{Value,json};
use wavecut_desktop::{editor::{Editor,Files},protocol::Op};
use wavecut_audio_core::{CancelToken,AudioResult,AudioError,PcmStore,BasicEffect};

struct NoDialogs;
impl Files for NoDialogs {
    fn open(&mut self,_:&[&str])->Option<PathBuf>{panic!()}
    fn save(&mut self,_:&str,_:&str)->Option<PathBuf>{panic!()}
    fn take_grant(&mut self,_:Option<u32>)->Option<PathBuf>{panic!()}
}
fn editor(root:&Path)->Editor {Editor::new(root,root.to_owned()).unwrap()}
fn call(e:&mut Editor,mut v:Value)->AudioResult<Value>{
    v["seq"]=json!(42);
    let (_,op)=Op::parse(&v.to_string()).unwrap();
    e.execute(op,&mut NoDialogs,&CancelToken::default(),|_|{})
}
fn snapshot(e:&mut Editor) {
    let p=call(e,json!({"op":"effect","effect":"silence","parts":[],"args":[1]})).unwrap();
    let v=json!({"op":"snapshot","parts":[p],"tags":{"title":"សាកល្បង"},"positions":[7,47,0]});
    call(e,v.clone()).unwrap();
    let mut bad=v;
    bad["positions"]=json!([1,999999,0]);
    assert!(call(e,bad).is_err());
}
#[test]
fn abrupt_exit() {
    let Some(root)=std::env::var_os("WAVECUT_CRASH_FIXTURE") else {return};
    let mut e=editor(Path::new(&root));
    snapshot(&mut e);
    std::process::exit(37);
}
#[test]
fn recover_only_unlocked_and_committed() {
    let dir=tempfile::tempdir().unwrap();
    let root=dir.path();
    let mut a=editor(root);
    snapshot(&mut a);
    let query=json!({"op":"checkRecovery"});
    let mut b=editor(root);
    assert_eq!(call(&mut b,query.clone()).unwrap(),false);
    let child=Command::new(std::env::current_exe().unwrap()).args(["--exact","abrupt_exit"])
        .env("WAVECUT_CRASH_FIXTURE",root).status().unwrap();
    assert_eq!(child.code(),Some(37));
    assert_eq!(call(&mut b,query.clone()).unwrap(),true);
    assert_eq!(call(&mut a,query.clone()).unwrap(),false);
    let doc=call(&mut b,json!({"op":"recover"})).unwrap();
    assert_eq!(doc["part"]["length"],48000);
    assert_eq!(doc["positions"],json!([7,47,0]));
    assert_eq!(doc["tags"]["title"],"សាកល្បង");
    call(&mut b,json!({"op":"clearSnapshot"})).unwrap();
    drop(a);drop(b);
    assert_eq!(root.read_dir().unwrap().count(),0);
    println!("PASS real process exit, locked sessions, atomic recovery and cleanup");
}
#[test]
fn bounded_disk_timeline() {
    let dir=tempfile::tempdir().unwrap();
    let ct=CancelToken::default();
    let n=48000*720;
    let mut s=PcmStore::new_disk(dir.path(),n).unwrap();
    let part=s.apply_basic(&[],BasicEffect::Silence(720.),&[],&ct).unwrap();
    assert_eq!(s.used_frames(),n);
    assert_eq!(s.apply_basic(&[part],BasicEffect::Reverse,&[],&ct),Err(AudioError::Limit));
    let timeline=vec![part;16];
    assert!(s.length(&timeline).unwrap()*8>u32::MAX as u64);
    let peaks=s.peaks_cancel(&[part],128,&ct).unwrap();
    assert_eq!(peaks.len(),128);
    assert!(s.samples(&timeline).is_err());
    let dest=dir.path().join("keep.wavecut");
    fs::write(&dest,b"keep").unwrap();
    ct.cancel();
    let meta=wavecut_audio_core::SessionMetadata{tags:Default::default(),positions:None};
    assert_eq!(s.save_session_atomic(&dest,&meta,&[part],&ct),Err(AudioError::Cancelled));
    assert_eq!(fs::read(dest).unwrap(),b"keep");
    s.release_except(&[]).unwrap();
    assert_eq!(s.used_frames(),0);
    println!("PASS 276480000 bytes of physical PCM, 4423680000-byte virtual edit, quota, cancellation and cleanup");
}
