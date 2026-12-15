use wavecut_audio_core::*;
fn pcm(frames:&[Frame])->Vec<u8>{frames.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()}
fn sample(s:&PcmStore,p:Part)->Vec<f32>{s.samples(&[p]).unwrap().chunks_exact(4).map(|b|f32::from_le_bytes(b.try_into().unwrap())).collect()}
fn apply(s:&mut PcmStore,p:Part,e:AdvancedEffect)->Part{s.apply_advanced_shared(&[p],e,&CancelToken::default()).unwrap()}
#[test] fn typed_validation_and_filters(){
    let e=AdvancedEffect::Compressor{threshold_db:-18.0,ratio:4.0,attack_ms:10.0,release_ms:150.0,makeup_db:3.0};
    assert_eq!(e.compatibility_filter(48000).unwrap(),"acompressor=threshold=0.125892541:ratio=4:attack=10:release=150:makeup=1.412537545");
    assert_eq!(AdvancedEffect::Speed{factor:1.1,preserve_pitch:false}.compatibility_filter(48000).unwrap(),"asetrate=52800,aresample=48000");
    assert_eq!(AdvancedEffect::Denoise{reduction_db:12.0,floor_db:-48.0,low_cut_hz:75.0}.compatibility_filter(48000).unwrap(),"highpass=f=75,apad=pad_len=1200,afftdn=nr=12:nf=-48:gs=5,atrim=start_sample=1200:end_sample=49200");
    for e in [AdvancedEffect::Eq10([f64::NAN;10]),AdvancedEffect::Delay{ms:0.0,amount:1.0},AdvancedEffect::Pitch{semitones:13.0},AdvancedEffect::Speed{factor:f64::INFINITY,preserve_pitch:true},AdvancedEffect::Reverb{seconds:7.0,amount:23.0},AdvancedEffect::Limiter{ceiling_db:1.0,attack_ms:5.0,release_ms:60.0}]{assert_eq!(e.validate(),Err(AudioError::InvalidEffect));}
    assert!(e.compatibility_filter(0).is_err());
}
#[test] fn echo_tail_and_stereo(){
    let mut s=PcmStore::new(2000).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.5,0.0];2])).unwrap();
    let q=apply(&mut s,p,AdvancedEffect::Delay{ms:10.0,amount:50.0});assert_eq!(q.length,482);
    let x=sample(&s,q);assert_eq!(x[0],0.5);assert_eq!(x[960],0.25);assert_eq!(x[962],0.25);
    assert!(x.iter().skip(1).step_by(2).all(|v|*v==0.0));
}
#[test] fn reverb_and_distortion(){
    let mut s=PcmStore::new(400_000).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.5,-0.25]])).unwrap();
    let q=apply(&mut s,p,AdvancedEffect::Reverb{seconds:1.4,amount:23.0});
    assert_eq!(q.length,1+1576*48);
    let x=sample(&s,q);assert!((x[0]-0.455).abs()<1e-6);assert!(x[2..].iter().any(|v|*v!=0.0));
    let q=apply(&mut s,p,AdvancedEffect::Distortion{drive_db:0.0,output_db:0.0});
    let x=sample(&s,q);assert!((x[0]-0.5f32.tanh()).abs()<1e-6);assert!((x[1]-(-0.25f32).tanh()).abs()<1e-6);
}
#[test] fn eq_flat_and_frequency_response(){
    let mut s=PcmStore::new(200_000).unwrap();
    let frames=(0..48000).map(|i|[(2.0*std::f32::consts::PI*1000.0*i as f32/48000.0).sin()*0.1,0.0]).collect::<Vec<_>>();
    let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
    let q=apply(&mut s,p,AdvancedEffect::Eq20([0.0;20]));assert_eq!(s.samples(&[q]).unwrap(),pcm(&frames));
    let q=apply(&mut s,p,AdvancedEffect::Parametric([EqBand{hz:1000.0,gain_db:6.0,q:1.0},EqBand{hz:120.0,gain_db:0.0,q:1.0},EqBand{hz:6500.0,gain_db:0.0,q:1.0}]));
    let x=sample(&s,q);let peak=x[48000..].iter().fold(0.0f32,|a,v|a.max(v.abs()));assert!((peak-0.1*10f32.powf(6.0/20.0)).abs()<0.001);
    assert!(x.iter().skip(1).step_by(2).all(|v|*v==0.0));
}
#[test] fn quota_cancel_and_unsupported(){
    let mut s=PcmStore::new(10).unwrap();let p=s.insert_pcm_le(&pcm(&[[0.2,0.0]])).unwrap();
    let ct=CancelToken::default();
    assert_eq!(s.apply_advanced_shared(&[p],AdvancedEffect::Delay{ms:10.0,amount:35.0},&ct),Err(AudioError::Limit));
    assert_eq!(s.apply_advanced_shared(&[p],AdvancedEffect::Pitch{semitones:2.0},&ct),Err(AudioError::Unsupported));
    ct.cancel();assert_eq!(s.apply_advanced_shared(&[p],AdvancedEffect::Eq10([0.0;10]),&ct),Err(AudioError::Cancelled));assert_eq!(s.used_frames(),1);
}
#[test] fn invalid_or_overflowed_audio_not_registered(){
    let mut s=PcmStore::new(10).unwrap();let p=s.insert_pcm_le(&pcm(&[[f32::MAX,0.0]])).unwrap();
    assert_eq!(s.apply_advanced_shared(&[p],AdvancedEffect::Distortion{drive_db:36.0,output_db:0.0},&CancelToken::default()),Err(AudioError::NonFinite));assert_eq!(s.used_frames(),1);
}

#[test] fn mixed_eq_chain_preserves_flat_band_rounding(){
    let mut s=PcmStore::new(150_000).unwrap();
    let frames=(0..48000).map(|i|{
        let e=if i<12000{0.08}else if i<36000{0.7}else{0.025};
        [(e*(2.0*std::f64::consts::PI*440.0*i as f64/48000.0).sin()) as f32,0.0]
    }).collect::<Vec<_>>();
    let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
    let mut gains=[0.0;20];gains[4]=1.0;gains[7]=-2.0;gains[8]=4.0;
    let q=apply(&mut s,p,AdvancedEffect::Eq20(gains));
    let out=sample(&s,q);
    assert_eq!(q.length,p.length);
    assert!(out.iter().all(|v|v.is_finite()));
    assert!(out.iter().skip(1).step_by(2).all(|v|*v==0.0));
    assert_ne!(s.samples(&[q]).unwrap(),s.samples(&[p]).unwrap());
}
