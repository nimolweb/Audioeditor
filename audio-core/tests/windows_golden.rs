use wavecut_audio_core::*;
use std::{fs,path::PathBuf};
fn peak_bytes(p:&[Peak])->Vec<u8>{p.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()}
#[test]
#[ignore = "requires actual certified Windows C# fixture; run explicitly in Windows CI"]
fn certified_windows_golden() {
    let root=PathBuf::from(std::env::var_os("WAVECUT_GOLDEN_DIR").expect("golden fixture required"));
    let read=|name:&str|fs::read(root.join(name)).unwrap();
    let mut store=PcmStore::new(4096).unwrap();
    let source=store.insert_pcm_le(&read("source.pcm")).unwrap();
    let parts=[Part{start:257,length:1200,..source},Part{start:13,length:600,..source}];
    let samples=read("samples.pcm");
    assert_eq!(store.samples(&parts).unwrap(),samples);
    assert_eq!(peak_bytes(&store.peaks(&parts,20).unwrap()),read("detail.peaks"));
    assert_eq!(peak_bytes(&store.peaks(&parts,2).unwrap()),read("coarse.peaks"));
    let session=read("windows.wavecut");
    let (header,clip)=store.import_session(&session).unwrap();
    assert_eq!(store.samples(&[clip]).unwrap(),samples);
    let mut output=Vec::new();store.write_session(header,&parts,&mut output).unwrap();
    assert_eq!(output,session);
    // Native disk backend must match the actual C# fixtures, not just memory output.
    let mut disk=PcmStore::new_disk(&root,4096).unwrap();
    let source_bytes=read("source.pcm");
    let p=disk.insert_pcm_reader(source_bytes.as_slice(),source_bytes.len() as u64,&CancelToken::default()).unwrap();
    let dp=[Part{start:257,length:1200,..p},Part{start:13,length:600,..p}];
    assert_eq!(disk.samples(&dp).unwrap(),samples);
    assert_eq!(peak_bytes(&disk.peaks(&dp,20).unwrap()),read("detail.peaks"));
    assert_eq!(peak_bytes(&disk.peaks(&dp,2).unwrap()),read("coarse.peaks"));
    let (meta,q)=disk.import_typed_session(session.as_slice(),session.len() as u64,&CancelToken::default()).unwrap();
    assert_eq!(meta.tags["title"],"Wavecut សាកល្បង");
    assert_eq!(meta.positions,Some([5,50,7]));
    assert_eq!(disk.samples(&[q]).unwrap(),samples);
    disk.save_session_atomic(&root.join("rust.wavecut"),&meta,&dp,&CancelToken::default()).unwrap();
    println!("PASS disk PCM, both peak modes, typed WCV1 and atomic save against certified C# fixture");
}
