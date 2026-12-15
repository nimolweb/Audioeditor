#![cfg(not(target_arch="wasm32"))]
use wavecut_audio_core::*;
use std::{fs,path::PathBuf,time::Duration};
fn cases()->[(&'static str,AdvancedEffect);12]{[
    ("compressor",AdvancedEffect::Compressor{threshold_db:-18.0,ratio:4.0,attack_ms:10.0,release_ms:150.0,makeup_db:3.0}),
    ("limiter",AdvancedEffect::Limiter{ceiling_db:-6.0,attack_ms:5.0,release_ms:60.0}),
    ("eq10",AdvancedEffect::Eq10([0.0,0.0,2.0,-3.0,5.0,0.0,-4.0,3.0,0.0,0.0])),
    ("eq20",AdvancedEffect::Eq20([0.0,0.0,0.0,0.0,1.0,0.0,0.0,-2.0,4.0,0.0,0.0,0.0,-3.0,0.0,2.0,0.0,0.0,0.0,0.0,0.0])),
    ("parametric",AdvancedEffect::Parametric([EqBand{hz:120.0,gain_db:3.0,q:0.8},EqBand{hz:1000.0,gain_db:-5.0,q:1.5},EqBand{hz:6500.0,gain_db:4.0,q:1.0}])),
    ("delay",AdvancedEffect::Delay{ms:280.0,amount:35.0}),
    ("reverb",AdvancedEffect::Reverb{seconds:1.4,amount:23.0}),
    ("distortion",AdvancedEffect::Distortion{drive_db:14.0,output_db:-6.0}),
    ("speed-follow",AdvancedEffect::Speed{factor:1.1,preserve_pitch:false}),
    ("speed-preserve",AdvancedEffect::Speed{factor:1.1,preserve_pitch:true}),
    ("pitch",AdvancedEffect::Pitch{semitones:2.0}),
    ("denoise",AdvancedEffect::Denoise{reduction_db:12.0,floor_db:-48.0,low_cut_hz:75.0}),
]}
fn compare(name:&str,actual:&[u8],expected:&[u8],tol:f32){
    assert_eq!(actual.len(),expected.len(),"{name} length");
    let mut max=0.0f32;let mut energy=0.0f64;
    for (a,b) in actual.chunks_exact(4).zip(expected.chunks_exact(4)){
        let a=f32::from_le_bytes(a.try_into().unwrap());let b=f32::from_le_bytes(b.try_into().unwrap());
        assert!(a.is_finite()&&b.is_finite());max=max.max((a-b).abs());energy+=f64::from(a)*f64::from(a);
    }
    assert!(energy>0.0,"{name} silent");
    assert!(max<=tol,"{name} max error {max} > {tol}");
    println!("PASS {name} max_abs_error={max}");
}
#[test]
#[ignore="requires actual certified Windows FFmpeg and C# advanced outputs"]
fn certified_windows_advanced(){
    let root=PathBuf::from(std::env::var_os("WAVECUT_GOLDEN_DIR").expect("fixture directory"));
    let exe=PathBuf::from(std::env::var_os("WAVECUT_FFMPEG").expect("pinned FFmpeg"));
    let native=NativeEffects::new(&exe,&root,400_000,Duration::from_secs(60)).unwrap();
    let bytes=fs::read(root.join("advanced-source.pcm")).unwrap();
    for disk in [false,true]{
        let mut s=if disk{PcmStore::new_disk(&root,4_000_000).unwrap()}else{PcmStore::new(4_000_000).unwrap()};
        let p=s.insert_pcm_le(&bytes).unwrap();
        let parts=[Part{length:23999,..p},Part{start:23999,length:24001,..p}];
        for (name,effect) in cases(){
            let expected=fs::read(root.join(format!("advanced-{name}.pcm"))).unwrap();
            let q=native.apply(&mut s,&parts,effect,&CancelToken::default()).unwrap();
            compare(&format!("{name} native disk={disk}"),&s.samples(&[q]).unwrap(),&expected,2e-6);
            if effect.shared_supported(){
                let q=s.apply_advanced_shared(&parts,effect,&CancelToken::default()).unwrap();
                // independent double-precision biquad calculation may differ slightly from FFmpeg.
                let tol=if matches!(effect,AdvancedEffect::Eq10(_)|AdvancedEffect::Eq20(_)|AdvancedEffect::Parametric(_)){5e-4}else{3e-6};
                compare(&format!("{name} shared disk={disk}"),&s.samples(&[q]).unwrap(),&expected,tol);
            }
            s.release_except(&[p.id]).unwrap();
        }
        let before=s.used_frames();let entries=fs::read_dir(&root).unwrap().count();
        let capped=NativeEffects::new(&exe,&root,48000,Duration::from_secs(60)).unwrap();
        assert_eq!(capped.apply(&mut s,&parts,AdvancedEffect::Delay{ms:280.0,amount:35.0},&CancelToken::default()),Err(AudioError::Limit));
        let ct=CancelToken::default();ct.cancel();
        assert_eq!(native.apply(&mut s,&parts,AdvancedEffect::Pitch{semitones:2.0},&ct),Err(AudioError::Cancelled));
        assert_eq!(s.used_frames(),before);assert_eq!(fs::read_dir(&root).unwrap().count(),entries);
        assert_eq!(s.samples(&[p]).unwrap(),bytes);
    }
}
