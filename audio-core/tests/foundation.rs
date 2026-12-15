use wavecut_audio_core::*;
fn pcm(frames:&[Frame])->Vec<u8> {
    frames.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()
}
fn demo()->(PcmStore,Part) {
    let mut s=PcmStore::new(1024).unwrap();
    let p=s.insert_pcm_le(&pcm(&[[0.25,-0.5],[-0.75,0.125],[0.5,-0.0],[1.5,-1.25]])).unwrap();
    (s,p)
}
#[test] fn exact_pcm_and_non_destructive_edits() {
    let (s,p)=demo();
    let a=s.segment(&[p],1,3).unwrap();
    assert_eq!(s.samples(&a).unwrap(),pcm(&[[-0.75,0.125],[0.5,-0.0]]));
    let b=s.replace(&[p],1,3,&a).unwrap();
    assert_eq!(s.samples(&b).unwrap(),s.samples(&[p]).unwrap());
    let c=s.replace(&[p],1,2,&[]).unwrap();
    assert_eq!(s.samples(&c).unwrap(),pcm(&[[0.25,-0.5],[0.5,-0.0],[1.5,-1.25]]));
    assert_eq!(s.length(&[p]).unwrap(),4);
}
#[test] fn multiple_sources_and_boundary_ranges() {
    let (mut s,p)=demo();
    let q=s.insert_pcm_le(&pcm(&[[0.75,0.25]])).unwrap();
    let parts=[p,q,p];
    let selected=s.segment(&parts,3,6).unwrap();
    assert_eq!(s.samples(&selected).unwrap(),pcm(&[[1.5,-1.25],[0.75,0.25],[0.25,-0.5]]));
    assert!(s.segment(&parts,5,5).unwrap().is_empty());
    assert_eq!(s.segment(&parts,6,5),Err(AudioError::Range));
    assert_eq!(s.replace(&parts,0,10,&[]),Err(AudioError::Range));
}
#[test] fn rejects_invalid_pcm_and_keeps_quota_transactional() {
    let mut s=PcmStore::new(2).unwrap();
    assert!(matches!(PcmStore::new(0),Err(AudioError::Limit)));
    assert!(matches!(PcmStore::new(MAX_STORE_FRAMES+1),Err(AudioError::Limit)));
    assert_eq!(s.insert_pcm_le(&[]),Err(AudioError::Empty));
    assert_eq!(s.insert_pcm_le(&[1,2,3]),Err(AudioError::InvalidPcm));
    for bad in [f32::NAN,f32::INFINITY,f32::NEG_INFINITY] {
        assert_eq!(s.insert_pcm_le(&pcm(&[[0.0,bad]])),Err(AudioError::NonFinite));
    }
    assert_eq!(s.used_frames(),0);
    let p=s.insert_pcm_le(&pcm(&[[0.0,0.0];2])).unwrap();
    assert_eq!(s.insert_pcm_le(&pcm(&[[1.0,0.0]])),Err(AudioError::Limit));
    s.release_except(&[]).unwrap();
    assert_eq!(s.used_frames(),0);
    assert_eq!(s.samples(&[p]),Err(AudioError::MissingClip));
    let q=s.insert_pcm_le(&pcm(&[[1.0,0.0]])).unwrap();
    assert_ne!(p.id,q.id);
}
#[test] fn release_preserves_kept_clips_and_rejects_forged_ranges() {
    let (mut s,p)=demo();
    s.release_except(&[p.id]).unwrap();
    assert_eq!(s.samples(&[Part{start:u64::MAX,length:1,..p}]),Err(AudioError::Range));
    assert_eq!(s.samples(&[Part{start:3,length:2,..p}]),Err(AudioError::Range));
    let mut out=Vec::new();
    assert_eq!(s.write_pcm(&[p,Part{start:5,..p}],&mut out),Err(AudioError::Range));
    assert!(out.is_empty());
}
#[test] fn detailed_peaks_match_zero_anchored_stereo() {
    let (s,p)=demo();
    assert_eq!(s.peaks(&[p],2).unwrap(),vec![[-0.75,0.25,-0.5,0.125],[0.0,1.5,-1.25,0.0]]);
    assert_eq!(s.peaks(&[],0).unwrap(),vec![[0.0;4]]);
    assert_eq!(s.peaks(&[],i32::MAX).unwrap().len(),10_000);
}
#[test] fn cached_peaks_include_full_source_blocks() {
    let mut s=PcmStore::new(2048).unwrap();
    let mut frames=vec![[0.1,-0.2];1024];
    frames[0]=[-0.9,0.8];
    let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
    let q=Part{start:1,length:900,..p};
    assert_eq!(s.peaks(&[q],1).unwrap(),vec![[-0.9,0.1,-0.2,0.8]]);
    assert_eq!(s.peaks(&[q],2).unwrap(),vec![[0.0,0.1,-0.2,0.0];2]);
}
#[test] fn preview_limit_and_streamed_pcm() {
    let mut s=PcmStore::new(MAX_SAMPLE_FRAMES+1).unwrap();
    let p=s.insert_pcm_le(&vec![0;((MAX_SAMPLE_FRAMES+1)*8) as usize]).unwrap();
    assert_eq!(s.samples(&[p]),Err(AudioError::Limit));
    let mut out=Vec::new();s.write_pcm(&[p],&mut out).unwrap();
    assert_eq!(out.len() as u64,(MAX_SAMPLE_FRAMES+1)*8);
}
#[test] fn wcv1_preserves_pcm_and_unicode_header() {
    let (s,p)=demo();
    let h=r#"{"tags":{"title":"សាកល្បង"},"positions":[1,3,2]}"#;
    let mut out=Vec::new();s.write_session(h,&[p],&mut out).unwrap();
    assert_eq!(&out[..4],b"WCV1");
    let view=inspect_session(&out).unwrap();assert_eq!(view.header,h);
    assert_eq!(view.pcm,s.samples(&[p]).unwrap());
    let mut dest=PcmStore::new(4).unwrap();
    let (h2,q)=dest.import_session(&out).unwrap();
    assert_eq!(h,h2);assert_eq!(dest.samples(&[q]).unwrap(),view.pcm);
}
#[test] fn malformed_sessions_and_nonfinite_payloads_rejected() {
    let (s,p)=demo();
    let mut good=Vec::new();s.write_session("{}",&[p],&mut good).unwrap();
    for len in 0..10 {assert!(inspect_session(&good[..len]).is_err());}
    let mut bad=good.clone();bad[0]=0;assert!(inspect_session(&bad).is_err());
    bad=good.clone();bad[4..8].copy_from_slice(&u32::MAX.to_le_bytes());assert!(inspect_session(&bad).is_err());
    bad=good.clone();bad[8]=0xff;assert!(inspect_session(&bad).is_err());
    assert!(inspect_session(&good[..good.len()-1]).is_err());
    bad=good.clone();bad[10..14].copy_from_slice(&f32::NAN.to_le_bytes());
    let mut dest=PcmStore::new(4).unwrap();
    assert_eq!(dest.import_session(&bad),Err(AudioError::NonFinite));
    assert_eq!(dest.used_frames(),0);
    let mut out=Vec::new();
    assert_eq!(s.write_session("[]",&[p],&mut out),Err(AudioError::Session));
    assert_eq!(s.write_session("{}",&[],&mut out),Err(AudioError::Empty));
    assert!(out.is_empty());
}
#[test] fn writer_errors_propagate() {
    struct Broken;
    impl std::io::Write for Broken {
        fn write(&mut self,_:&[u8])->std::io::Result<usize>{Err(std::io::ErrorKind::BrokenPipe.into())}
        fn flush(&mut self)->std::io::Result<()>{Ok(())}
    }
    let (s,p)=demo();
    assert_eq!(s.write_pcm(&[p],Broken),Err(AudioError::Io));
    assert_eq!(s.write_session("{}",&[p],Broken),Err(AudioError::Io));
}
