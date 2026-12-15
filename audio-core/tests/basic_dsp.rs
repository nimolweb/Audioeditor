use wavecut_audio_core::*;
fn pcm(frames:&[Frame])->Vec<u8>{frames.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()}
fn values(s:&PcmStore,p:Part)->Vec<f32>{s.samples(&[p]).unwrap().chunks_exact(4).map(|b|f32::from_le_bytes(b.try_into().unwrap())).collect()}
fn close(actual:&[f32],expected:&[f32]){assert_eq!(actual.len(),expected.len());for (a,b) in actual.iter().zip(expected){assert!((a-b).abs()<0.00001,"{a} != {b}");}}
fn apply(s:&mut PcmStore,parts:&[Part],e:BasicEffect)->Part{s.apply_basic(parts,e,&[],&CancelToken::default()).unwrap()}
#[test] fn gain_normalization_and_polarity(){
    let mut s=PcmStore::new(100).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.25,-0.5],[0.125,0.0]])).unwrap();
    let q=apply(&mut s,&[p],BasicEffect::Gain(6.020599913279624));close(&values(&s,q),&[0.5,-1.0,0.25,0.0]);
    let q=apply(&mut s,&[p],BasicEffect::Normalize(0.0));close(&values(&s,q),&[0.5,-1.0,0.25,0.0]);
    let q=apply(&mut s,&[p],BasicEffect::Invert);close(&values(&s,q),&[-0.25,0.5,-0.125,0.0]);
    assert_eq!(s.samples(&[p]).unwrap(),pcm(&[[0.25,-0.5],[0.125,0.0]]));
}
#[test] fn channels_and_balance(){
    let mut s=PcmStore::new(50).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.5,-0.25]])).unwrap();
    for (e,want) in [(BasicEffect::Swap,[-0.25,0.5]),(BasicEffect::Mono,[0.125,0.125]),(BasicEffect::Left,[0.5,0.5]),(BasicEffect::Right,[-0.25,-0.25]),(BasicEffect::Balance(1.0),[0.0,-0.25]),(BasicEffect::Balance(-1.0),[0.5,0.0]),(BasicEffect::Balance(0.0),[0.5,-0.25])]{
        let q=apply(&mut s,&[p],e);close(&values(&s,q),&want);
    }
}
#[test] fn all_fades_and_single_frame(){
    let mut s=PcmStore::new(100).unwrap();let p=s.insert_pcm_le(&pcm(&[[1.0,-1.0];3])).unwrap();
    for (c,mid,edge) in [(FadeCurve::Linear,0.5,0.0),(FadeCurve::Smooth,0.5f32.sqrt(),0.0),(FadeCurve::Exponential,10f32.powf(-2.5),0.00001)]{
        let q=apply(&mut s,&[p],BasicEffect::FadeIn(c));close(&values(&s,q),&[edge,-edge,mid,-mid,1.0,-1.0]);
        let q=apply(&mut s,&[p],BasicEffect::FadeOut(c));close(&values(&s,q),&[1.0,-1.0,mid,-mid,edge,-edge]);
    }
    let q=apply(&mut s,&[Part{length:1,..p}],BasicEffect::FadeIn(FadeCurve::Linear));close(&values(&s,q),&[0.0,0.0]);
}
#[test] fn reverse_across_chunks_and_ordered_ranges(){
    let frames=(0..17001).map(|i|[i as f32/17001.0,-(i as f32)/17001.0]).collect::<Vec<_>>();
    let mut s=PcmStore::new(100_000).unwrap();let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
    let parts=[Part{start:50,length:16000,..p},Part{start:1,length:900,..p}];
    let q=apply(&mut s,&parts,BasicEffect::Reverse);
    let mut expected=frames[50..16050].to_vec();expected.extend_from_slice(&frames[1..901]);expected.reverse();
    assert_eq!(s.samples(&[q]).unwrap(),pcm(&expected));
    let r=apply(&mut s,&[q],BasicEffect::Reverse);assert_eq!(s.samples(&[r]).unwrap(),s.samples(&parts).unwrap());
}
#[test] fn mix_unequal_lengths_and_unclipped_float(){
    let mut s=PcmStore::new(100).unwrap();let a=s.insert_pcm_le(&pcm(&[[0.75,-0.75];2])).unwrap();let b=s.insert_pcm_le(&pcm(&[[0.5,0.25];3])).unwrap();
    let q=s.apply_basic(&[a],BasicEffect::Mix(0.0),&[b],&CancelToken::default()).unwrap();
    close(&values(&s,q),&[1.25,-0.5,1.25,-0.5,0.5,0.25]);
}
#[test] fn silence_mute_and_trim_across_parts(){
    let mut s=PcmStore::new(20000).unwrap();let mut frames=vec![[0.0,0.0];1920];
    frames[0]=[0.5,-0.5];frames[1440]=[0.25,-0.25];
    let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
    let q=apply(&mut s,&[p],BasicEffect::Mute);assert!(values(&s,q).iter().all(|v|*v==0.0));
    let q=apply(&mut s,&[],BasicEffect::Silence(0.01));assert_eq!(q.length,480);assert!(values(&s,q).iter().all(|v|*v==0.0));
    let parts=[Part{length:960,..p},Part{start:960,length:960,..p}];
    let q=apply(&mut s,&parts,BasicEffect::TrimSilence{threshold_db:-42.0,minimum_ms:20.0,keep_ms:5.0});
    let mut expected=frames[..720].to_vec();expected.extend_from_slice(&frames[1440..]);assert_eq!(s.samples(&[q]).unwrap(),pcm(&expected));
}
#[test] fn invalid_effects_quota_and_finite_output(){
    let mut s=PcmStore::new(4).unwrap();let p=s.insert_pcm_le(&pcm(&[[f32::MAX,0.0]])).unwrap();
    let ct=CancelToken::default();
    for e in [BasicEffect::Gain(f64::NAN),BasicEffect::Normalize(1.0),BasicEffect::Balance(2.0),BasicEffect::Silence(-1.0)]{assert_eq!(s.apply_basic(&[p],e,&[],&ct),Err(AudioError::InvalidEffect));}
    assert_eq!(s.apply_basic(&[p],BasicEffect::Gain(36.0),&[],&ct),Err(AudioError::NonFinite));
    assert_eq!(s.used_frames(),1);
    let q=s.insert_pcm_le(&pcm(&[[0.0,0.0]])).unwrap();assert_eq!(s.apply_basic(&[q],BasicEffect::Normalize(0.0),&[],&ct),Err(AudioError::Silent));
    assert_eq!(s.apply_basic(&[p,p,p],BasicEffect::Mute,&[],&ct),Err(AudioError::Limit));
    ct.cancel();assert_eq!(s.apply_basic(&[p],BasicEffect::Reverse,&[],&ct),Err(AudioError::Cancelled));assert_eq!(s.used_frames(),2);
}
#[cfg(not(target_arch="wasm32"))]
#[test] fn disk_chunk_processing_and_rollback(){
    use std::fs;
    let root=std::env::temp_dir().join(format!("wavecut-dsp-test-{}",std::process::id()));fs::create_dir(&root).unwrap();
    struct Cleanup(std::path::PathBuf);impl Drop for Cleanup{fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
    let _cleanup=Cleanup(root.clone());
    let mut s=PcmStore::new_disk(&root,1_000_000).unwrap();
    let p=s.insert_pcm_reader(std::io::repeat(0),2_000_000,&CancelToken::default()).unwrap();
    let q=apply(&mut s,&[p],BasicEffect::Reverse);assert_eq!(q.length,p.length);assert_eq!(s.peaks(&[q],20).unwrap(),vec![[0.0;4];20]);
    let bad=s.insert_pcm_le(&pcm(&[[f32::MAX,0.0]])).unwrap();let before=s.used_frames();
    let dir=fs::read_dir(&root).unwrap().next().unwrap().unwrap().path();let count=fs::read_dir(&dir).unwrap().count();
    assert_eq!(s.apply_basic(&[bad],BasicEffect::Gain(36.0),&[],&CancelToken::default()),Err(AudioError::NonFinite));
    assert_eq!(s.used_frames(),before);assert_eq!(fs::read_dir(&dir).unwrap().count(),count);
    drop(s);assert_eq!(fs::read_dir(&root).unwrap().count(),0);
}
