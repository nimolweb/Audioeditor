use wavecut_audio_core::*;
use std::io::{self,Read,Write};
fn pcm(frames:&[[f32;2]])->Vec<u8>{frames.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()}
#[test] fn typed_metadata_legacy_and_unicode(){
    let m=SessionMetadata::parse(r#"{"name":null,"part":null,"tags":{"title":"សាកល្បង \uD83D\uDE00","comment":"a\n\"b"},"positions":[1,3,2]}"#,4).unwrap();
    assert_eq!(m.tags["title"],"សាកល្បង 😀");assert_eq!(m.tags["comment"],"a\n\"b");
    assert_eq!(SessionMetadata::parse(&m.encode(4).unwrap(),4).unwrap(),m);
    assert_eq!(SessionMetadata::parse(r#"{"tags":null,"positions":null}"#,4).unwrap(),SessionMetadata::default());
}
#[test] fn reject_invalid_metadata(){
    for bad in [r#"{"tags":{"x":"a","x":"b"}}"#,r#"{"tags":{},"tags":{}}"#,r#"{"positions":[0,5,0]}"#,r#"{"positions":[2,1,0]}"#,r#"{"positions":[0,1,-1]}"#,r#"{"positions":[0,1,1.0]}"#,r#"{"positions":[00,1,0]}"#,r#"{"positions":[0,1,18446744073709551616]}"#,r#"{"tags":{"x":"\uD800"}}"#,r#"{"tags":{"x":"\uDC00"}}"#,r#"{"tags":{"x":"\u0000"}}"#,r#"{"tags":{"x":[]}}"#,r#"{"tags":{"x":null}}"#,r#"{"part":{"id":"x"}}"#,r#"{"unknown":0}"#,r#"{"tags":{},}"#,r#"{} {}"#]{
        assert!(SessionMetadata::parse(bad,4).is_err(),"{bad}");
    }
    let long=format!(r#"{{"tags":{{"x":"{}"}}}}"#,"a".repeat(16385));
    assert!(SessionMetadata::parse(&long,4).is_err());
}
#[test] fn typed_session_checks_before_registration(){
    let mut s=PcmStore::new(16).unwrap();
    let p=s.insert_pcm_le(&pcm(&[[0.5,-0.5];4])).unwrap();
    let mut m=SessionMetadata::default();m.positions=Some([1,4,2]);m.tags.insert("title".into(),"ខ្មែរ".into());
    let mut bytes=Vec::new();s.write_typed_session(&m,&[p],&mut bytes,&CancelToken::default()).unwrap();
    let mut d=PcmStore::new(16).unwrap();
    let (m2,p2)=d.import_typed_session(bytes.as_slice(),bytes.len() as u64,&CancelToken::default()).unwrap();
    assert_eq!(m,m2);assert_eq!(d.samples(&[p2]).unwrap(),s.samples(&[p]).unwrap());
    let mut invalid=bytes.clone();invalid[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
    assert!(d.import_typed_session(invalid.as_slice(),invalid.len() as u64,&CancelToken::default()).is_err());
    assert!(d.import_typed_session(&bytes[..bytes.len()-1],bytes.len() as u64,&CancelToken::default()).is_err());
    assert_eq!(d.used_frames(),4);
}
struct CancelRead<'a>{token:&'a CancelToken}
impl Read for CancelRead<'_>{fn read(&mut self,b:&mut[u8])->io::Result<usize>{b.fill(0);self.token.cancel();Ok(b.len())}}
struct CancelWrite<'a>{token:&'a CancelToken,bytes:usize}
impl Write for CancelWrite<'_>{fn write(&mut self,b:&[u8])->io::Result<usize>{self.bytes+=b.len();self.token.cancel();Ok(b.len())}fn flush(&mut self)->io::Result<()>{Ok(())}}
#[test] fn cooperative_cancellation(){
    let mut s=PcmStore::new(100_000).unwrap();
    let ct=CancelToken::default();assert_eq!(s.insert_pcm_reader(CancelRead{token:&ct},131072,&ct),Err(AudioError::Cancelled));assert_eq!(s.used_frames(),0);
    let p=s.insert_pcm_le(&vec![0;131072]).unwrap();
    let ct=CancelToken::default();let mut w=CancelWrite{token:&ct,bytes:0};
    assert_eq!(s.write_pcm_cancel(&[p],&mut w,&ct),Err(AudioError::Cancelled));assert_eq!(w.bytes,65536);
    assert_eq!(s.peaks_cancel(&[p],12,&ct),Err(AudioError::Cancelled));
}
#[cfg(not(target_arch="wasm32"))]
mod native {
    use super::*;
    use std::{fs,path::PathBuf,sync::atomic::{AtomicUsize,Ordering}};
    static N:AtomicUsize=AtomicUsize::new(0);
    struct Temp(PathBuf);
    impl Temp{fn new()->Self{
        loop{let p=std::env::temp_dir().join(format!("wavecut-test-{}-{}",std::process::id(),N.fetch_add(1,Ordering::Relaxed)));
            match fs::create_dir(&p){Ok(())=>return Self(p),Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,Err(e)=>panic!("{e}")}}
    }}
    impl Drop for Temp{fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
    fn entries(p:&std::path::Path)->usize{fs::read_dir(p).unwrap().count()}
    #[test] fn disk_memory_parity_and_release(){
        let root=Temp::new();let mut disk=PcmStore::new_disk(&root.0,4096).unwrap();let mut mem=PcmStore::new(4096).unwrap();
        let frames=(0..2048).map(|i|[(i%211-105) as f32/128.0,(i%137-68) as f32/128.0]).collect::<Vec<_>>();
        let bytes=pcm(&frames);let a=disk.insert_pcm_le(&bytes).unwrap();let b=mem.insert_pcm_le(&bytes).unwrap();
        let x=[Part{start:257,length:1200,..a},Part{start:13,length:600,..a}];let y=[Part{start:257,length:1200,..b},Part{start:13,length:600,..b}];
        assert_eq!(disk.samples(&x).unwrap(),mem.samples(&y).unwrap());
        for w in [1,2,20,10000]{assert_eq!(disk.peaks(&x,w).unwrap(),mem.peaks(&y,w).unwrap());}
        let q=disk.replace(&x,1,2,&x[1..]).unwrap();assert_eq!(disk.length(&q).unwrap(),2399);
        disk.release_except(&[]).unwrap();assert_eq!(disk.used_frames(),0);
        let dir=fs::read_dir(&root.0).unwrap().next().unwrap().unwrap().path();assert_eq!(entries(&dir),0);
        drop(disk);assert_eq!(entries(&root.0),0);
    }
    #[test] fn disk_failed_imports_cleanup_and_quota(){
        let root=Temp::new();let mut s=PcmStore::new_disk(&root.0,20_000).unwrap();
        let dir=fs::read_dir(&root.0).unwrap().next().unwrap().unwrap().path();
        let ct=CancelToken::default();assert_eq!(s.insert_pcm_reader(CancelRead{token:&ct},131072,&ct),Err(AudioError::Cancelled));
        assert_eq!(s.insert_pcm_reader(&[0u8;8][..],16,&CancelToken::default()),Err(AudioError::Io));
        assert_eq!(s.insert_pcm_le(&pcm(&[[0.0,f32::NAN]])),Err(AudioError::NonFinite));
        assert_eq!(s.insert_pcm_reader(io::repeat(0),160008,&CancelToken::default()),Err(AudioError::Limit));
        assert_eq!(entries(&dir),0);assert_eq!(s.used_frames(),0);
        #[cfg(unix)]{use std::os::unix::fs::PermissionsExt;assert_eq!(fs::metadata(&dir).unwrap().permissions().mode()&0o777,0o700);}
        drop(s);assert_eq!(entries(&root.0),0);
    }
    #[test] fn large_file_streamed_with_fixed_chunks(){
        let root=Temp::new();let mut s=PcmStore::new_disk(&root.0,10_000_000).unwrap();
        let size=64*1024*1024u64;
        struct Bounded;
        impl Read for Bounded{fn read(&mut self,b:&mut[u8])->io::Result<usize>{assert!(b.len()<=65536);b.fill(0);Ok(b.len())}}
        let p=s.insert_pcm_reader(Bounded,size,&CancelToken::default()).unwrap();
        assert_eq!(s.used_frames(),size/8);assert_eq!(s.samples(&[p]),Err(AudioError::Limit));
        struct Count(u64);
        impl Write for Count{fn write(&mut self,b:&[u8])->io::Result<usize>{assert!(b.len()<=65536);self.0+=b.len() as u64;Ok(b.len())}fn flush(&mut self)->io::Result<()>{Ok(())}}
        let mut out=Count(0);s.write_pcm(&[p],&mut out).unwrap();assert_eq!(out.0,size);
        assert_eq!(s.peaks(&[p],64).unwrap(),vec![[0.0;4];64]);
    }
    #[test] fn atomic_save_replace_cancel_and_cleanup(){
        let root=Temp::new();let mut s=PcmStore::new_disk(&root.0,64).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.25,-0.5];4])).unwrap();
        let file=root.0.join("saved.wavecut");fs::write(&file,b"previous").unwrap();
        let ct=CancelToken::default();ct.cancel();
        assert_eq!(s.save_session_atomic(&file,&SessionMetadata::default(),&[p],&ct),Err(AudioError::Cancelled));
        assert_eq!(fs::read(&file).unwrap(),b"previous");
        let mut bad=SessionMetadata::default();bad.positions=Some([0,5,0]);
        assert_eq!(s.save_session_atomic(&file,&bad,&[p],&CancelToken::default()),Err(AudioError::Session));
        assert_eq!(fs::read(&file).unwrap(),b"previous");assert_eq!(entries(&root.0),2);
        s.save_session_atomic(&file,&SessionMetadata::default(),&[p],&CancelToken::default()).unwrap();
        let len=fs::metadata(&file).unwrap().len();let (_,q)=s.import_typed_session(fs::File::open(&file).unwrap(),len,&CancelToken::default()).unwrap();
        assert_eq!(s.samples(&[q]).unwrap(),s.samples(&[p]).unwrap());assert_eq!(entries(&root.0),2);
        drop(s);assert_eq!(entries(&root.0),1);
    }
    #[cfg(unix)]
    #[test] fn rejects_symlink_parent_and_destination(){
        use std::os::unix::fs::symlink;
        let root=Temp::new();let real=root.0.join("real");fs::create_dir(&real).unwrap();
        let link=root.0.join("link");symlink(&real,&link).unwrap();assert!(PcmStore::new_disk(&link,10).is_err());
        let mut s=PcmStore::new_disk(&real,10).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.0,0.0]])).unwrap();
        let target=real.join("target");fs::write(&target,b"safe").unwrap();let l=real.join("out.wavecut");symlink(&target,&l).unwrap();
        assert_eq!(s.save_session_atomic(&l,&SessionMetadata::default(),&[p],&CancelToken::default()),Err(AudioError::Io));
        assert_eq!(fs::read(&target).unwrap(),b"safe");
    }
}
