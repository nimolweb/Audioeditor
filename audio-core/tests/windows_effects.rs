use wavecut_audio_core::*;
use std::{fs,path::PathBuf};
fn pcm(frames:&[Frame])->Vec<u8>{frames.iter().flatten().flat_map(|v|v.to_le_bytes()).collect()}
#[test]
#[ignore="requires actual certified Windows FFmpeg and C# outputs"]
fn certified_windows_effects(){
    let root=PathBuf::from(std::env::var_os("WAVECUT_GOLDEN_DIR").expect("golden fixture required"));
    for disk in [false,true]{
        let mut s=if disk{PcmStore::new_disk(&root,100_000).unwrap()}else{PcmStore::new(100_000).unwrap()};
        let bytes=fs::read(root.join("source.pcm")).unwrap();let p=s.insert_pcm_le(&bytes).unwrap();
        let parts=[Part{start:257,length:1200,..p},Part{start:13,length:600,..p}];let mix=[Part{start:25,length:1900,..p}];
        let mut check=|name:&str,e:BasicEffect,input:&[Part],mix:&[Part],exact:bool|{
            let q=s.apply_basic(input,e,mix,&CancelToken::default()).unwrap();
            let actual=s.samples(&[q]).unwrap();let expected=fs::read(root.join(format!("{name}.pcm"))).unwrap();
            assert_eq!(actual.len(),expected.len(),"{name} length");
            if exact{assert_eq!(actual,expected,"{name} exact bytes");}
            else{
                let mut max=0.0f32;
                for (a,b) in actual.chunks_exact(4).zip(expected.chunks_exact(4)){
                    let a=f32::from_le_bytes(a.try_into().unwrap());let b=f32::from_le_bytes(b.try_into().unwrap());
                    assert!(a.is_finite()&&b.is_finite());max=max.max((a-b).abs());
                }
                assert!(max<=2e-6,"{name} maximum sample error {max}");
            }
            println!("PASS {name} {}",if disk{"disk"}else{"memory"});
        };
        for (name,e) in [("mute",BasicEffect::Mute),("reverse",BasicEffect::Reverse),("invert",BasicEffect::Invert),("swap",BasicEffect::Swap),("mono",BasicEffect::Mono),("left",BasicEffect::Left),("right",BasicEffect::Right)]{check(name,e,&parts,&[],true);}
        check("gain",BasicEffect::Gain(6.0),&parts,&[],false);
        check("normalize",BasicEffect::Normalize(-3.0),&parts,&[],false);
        for (i,c) in [FadeCurve::Linear,FadeCurve::Smooth,FadeCurve::Exponential].into_iter().enumerate(){
            check(&format!("fadein{i}"),BasicEffect::FadeIn(c),&parts,&[],false);
            check(&format!("fadeout{i}"),BasicEffect::FadeOut(c),&parts,&[],false);
        }
        check("mix",BasicEffect::Mix(-6.0),&parts,&mix,false);
        check("silence",BasicEffect::Silence(0.01),&[],&[],true);
        // Release the closure borrow before registering the separate trim fixture.
        drop(check);
        let mut frames=vec![[0.0,0.0];1920];frames[0]=[0.5,-0.5];frames[1440]=[0.25,-0.25];
        let p=s.insert_pcm_le(&pcm(&frames)).unwrap();
        let q=s.apply_basic(&[Part{length:960,..p},Part{start:960,length:960,..p}],BasicEffect::TrimSilence{threshold_db:-42.0,minimum_ms:20.0,keep_ms:5.0},&[],&CancelToken::default()).unwrap();
        assert_eq!(s.samples(&[q]).unwrap(),fs::read(root.join("trim.pcm")).unwrap());
        println!("PASS trim {}",if disk{"disk"}else{"memory"});
    }
}
