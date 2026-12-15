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
    fs::write(root.join("rust.wavecut"),output).unwrap();
}
