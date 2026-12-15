//! Typed advanced effects. Shared DSP uses ordinary audio equations; the native
//! compatibility path uses the original application's fixed FFmpeg filters.
use super::*;
use std::f64::consts::{PI,LN_2};

#[derive(Debug,Clone,Copy,PartialEq)]
pub struct EqBand {pub hz:f64,pub gain_db:f64,pub q:f64}
#[derive(Debug,Clone,Copy,PartialEq)]
pub enum AdvancedEffect {
    Compressor{threshold_db:f64,ratio:f64,attack_ms:f64,release_ms:f64,makeup_db:f64},
    Limiter{ceiling_db:f64,attack_ms:f64,release_ms:f64},
    Eq10([f64;10]), Eq20([f64;20]), Parametric([EqBand;3]),
    Delay{ms:f64,amount:f64}, Reverb{seconds:f64,amount:f64},
    Distortion{drive_db:f64,output_db:f64},
    Speed{factor:f64,preserve_pitch:bool}, Pitch{semitones:f64},
    Denoise{reduction_db:f64,floor_db:f64,low_cut_hz:f64},
}
const HZ10:[u32;10]=[31,63,125,250,500,1000,2000,4000,8000,16000];
const HZ20:[u32;20]=[31,44,63,88,125,177,250,354,500,707,1000,1414,2000,2828,4000,5657,8000,11314,16000,20000];
const TAPS:[u32;22]=[19,31,43,61,87,113,167,223,277,349,419,503,599,709,823,953,1091,1279,1427,1637,1901,2251];
fn valid(v:f64,lo:f64,hi:f64)->AudioResult<()>{
    if v.is_finite()&&v>=lo&&v<=hi{Ok(())}else{Err(AudioError::InvalidEffect)}
}
fn db(x:f64)->f64{10f64.powf(x/20.0)}
// Numeric formatting matches the original invariant decimal format to 9 places.
fn num(x:f64)->String{
    let s=format!("{x:.9}");
    let s=s.trim_end_matches('0').trim_end_matches('.');
    if s=="-0"||s.is_empty(){"0".into()}else{s.into()}
}
impl AdvancedEffect {
    pub fn validate(self)->AudioResult<()>{
        match self{
            Self::Compressor{threshold_db,ratio,attack_ms,release_ms,makeup_db}=>{
                valid(threshold_db,-48.0,0.0)?;valid(ratio,1.0,20.0)?;
                valid(attack_ms,0.1,100.0)?;valid(release_ms,5.0,1000.0)?;valid(makeup_db,0.0,24.0)
            },
            Self::Limiter{ceiling_db,attack_ms,release_ms}=>{
                valid(ceiling_db,-18.0,0.0)?;valid(attack_ms,0.1,80.0)?;valid(release_ms,1.0,1000.0)
            },
            Self::Eq10(a)=>{for v in a{valid(v,-18.0,18.0)?;}Ok(())},
            Self::Eq20(a)=>{for v in a{valid(v,-18.0,18.0)?;}Ok(())},
            Self::Parametric(a)=>{for b in a{valid(b.hz,20.0,20000.0)?;valid(b.gain_db,-18.0,18.0)?;valid(b.q,0.1,10.0)?;}Ok(())},
            Self::Delay{ms,amount}=>{valid(ms,10.0,2000.0)?;valid(amount,1.0,90.0)},
            Self::Reverb{seconds,amount}=>{valid(seconds,0.2,6.0)?;valid(amount,1.0,70.0)},
            Self::Distortion{drive_db,output_db}=>{valid(drive_db,0.0,36.0)?;valid(output_db,-24.0,0.0)},
            Self::Speed{factor,..}=>valid(factor,0.25,4.0),
            Self::Pitch{semitones}=>valid(semitones,-12.0,12.0),
            Self::Denoise{reduction_db,floor_db,low_cut_hz}=>{
                valid(reduction_db,1.0,40.0)?;valid(floor_db,-80.0,-20.0)?;valid(low_cut_hz,20.0,300.0)
            },
        }
    }
    pub fn shared_supported(self)->bool{
        matches!(self,Self::Eq10(_)|Self::Eq20(_)|Self::Parametric(_)|Self::Delay{..}|Self::Reverb{..}|Self::Distortion{..})
    }
    /// Generated only from finite bounded numbers and fixed filter names.
    /// Do not expose a raw filter string as a host command.
    pub fn compatibility_filter(self,frames:u64)->AudioResult<String>{
        self.validate()?;
        if frames==0||frames>MAX_TIMELINE_FRAMES{return Err(AudioError::Range);}
        let filter=match self{
            Self::Compressor{threshold_db,ratio,attack_ms,release_ms,makeup_db}=>format!("acompressor=threshold={}:ratio={}:attack={}:release={}:makeup={}",num(db(threshold_db)),num(ratio),num(attack_ms),num(release_ms),num(db(makeup_db))),
            Self::Limiter{ceiling_db,attack_ms,release_ms}=>format!("alimiter=limit={}:attack={}:release={}:level=0:latency=1",num(db(ceiling_db)),num(attack_ms),num(release_ms)),
            Self::Eq10(a)=>eq_filter(&HZ10,&a,"1"),
            Self::Eq20(a)=>eq_filter(&HZ20,&a,"0.5"),
            Self::Parametric(a)=>a.iter().map(|b|format!("equalizer=f={}:t=q:w={}:g={}",num(b.hz),num(b.q),num(b.gain_db))).collect::<Vec<_>>().join(","),
            Self::Delay{ms,amount}=>format!("aecho=1:1:{}:{}",num(ms),num(amount/100.0)),
            Self::Reverb{seconds,amount}=>{
                let delays=TAPS.iter().map(|t|num((f64::from(*t)*seconds/2.0).round_ties_even())).collect::<Vec<_>>().join("|");
                let decays=TAPS.iter().map(|t|num(amount/135.0*(-f64::from(*t)/435.0).exp())).collect::<Vec<_>>().join("|");
                format!("aecho=1:0.91:{delays}:{decays}")
            },
            Self::Distortion{drive_db,output_db}=>format!("volume={}dB,asoftclip=type=tanh:output={}",num(drive_db),num(db(output_db))),
            Self::Speed{factor,preserve_pitch:true}=>format!("rubberband=tempo={}",num(factor)),
            Self::Speed{factor,preserve_pitch:false}=>format!("asetrate={},aresample=48000",num((48000.0*factor).round_ties_even())),
            Self::Pitch{semitones}=>format!("rubberband=pitch={}",num(2f64.powf(semitones/12.0))),
            Self::Denoise{reduction_db,floor_db,low_cut_hz}=>format!("highpass=f={},apad=pad_len=1200,afftdn=nr={}:nf={}:gs=5,atrim=start_sample=1200:end_sample={}",num(low_cut_hz),num(reduction_db),num(floor_db),frames+1200),
        };
        Ok(filter)
    }
}
fn eq_filter(hz:&[u32],g:&[f64],width:&str)->String{
    hz.iter().zip(g).map(|(h,v)|format!("equalizer=f={h}:t=o:w={width}:g={}",num(*v))).collect::<Vec<_>>().join(",")
}
// Standard direct-form I recurrence, with single-precision coefficients and
// history matching the legacy PCM filter precision. See FFmpeg 7.1 equalizer
// documentation: https://ffmpeg.org/ffmpeg-filters.html#equalizer
#[derive(Clone,Copy)]
struct Biquad {b:[f32;3],a:[f32;2],state:[[f32;4];2]}
impl Biquad{
    fn peak(hz:f64,gain:f64,width:f64,octave:bool)->Self{
        let w=2.0*PI*hz/f64::from(SAMPLE_RATE);
        let sin=w.sin();let cos=w.cos();
        let alpha=if octave{sin*(LN_2/2.0*width*w/sin).sinh()}else{sin/(2.0*width)};
        let amp=10f64.powf(gain/40.0);let a0=1.0+alpha/amp;
        Self{b:[((1.0+alpha*amp)/a0) as f32,(-2.0*cos/a0) as f32,((1.0-alpha*amp)/a0) as f32],a:[(-2.0*cos/a0) as f32,((1.0-alpha/amp)/a0) as f32],state:[[0.0;4];2]}
    }
    fn frame(&mut self,f:Frame)->Frame{
        let mut out=[0.0;2];
        for ch in 0..2{
            let [x1,x2,y1,y2]=self.state[ch];
            let delayed_input=x2*self.b[2]+x1*self.b[1];
            let feedforward=delayed_input+f[ch]*self.b[0];
            let y=(feedforward-y2*self.a[1])-y1*self.a[0];
            self.state[ch]=[f[ch],x1,y,y1];
            out[ch]=y;
        }
        out
    }
}
struct Echo{ring:Vec<Frame>,taps:Vec<(usize,f32)>,gain:f64,index:usize}
impl Echo{
    fn new(taps:Vec<(usize,f32)>,gain:f64)->AudioResult<Self>{
        let size=taps.iter().map(|p|p.0).max().ok_or(AudioError::InvalidEffect)?;
        if size==0||size>324_144{return Err(AudioError::Limit);}
        let mut ring=allocated(size)?;ring.resize(size,[0.0;2]);
        Ok(Self{ring,taps,gain,index:0})
    }
    fn frame(&mut self,f:Frame)->Frame{
        let mut y=[f64::from(f[0]),f64::from(f[1])];let size=self.ring.len();
        for &(delay,amount) in &self.taps{
            let p=self.ring[(self.index+size-delay)%size];
            for ch in 0..2{y[ch]+=f64::from(p[ch]*amount);}
        }
        self.ring[self.index]=f;self.index=(self.index+1)%size;
        [(y[0]*self.gain).clamp(-1.0,1.0) as f32,(y[1]*self.gain).clamp(-1.0,1.0) as f32]
    }
}
fn samples_ms(ms:f64)->usize{((ms as f32*48000.0)/1000.0) as usize}
enum Shared{Eq(Vec<Biquad>),Echo(Echo),Distortion(f32,f32)}
impl Shared{
    fn new(e:AdvancedEffect)->AudioResult<Self>{
        Ok(match e{
            AdvancedEffect::Eq10(a)=>Self::Eq(if a.iter().all(|g|*g==0.0){Vec::new()}else{HZ10.iter().zip(a).map(|(&h,g)|Biquad::peak(h as f64,g,1.0,true)).collect()}),
            AdvancedEffect::Eq20(a)=>Self::Eq(if a.iter().all(|g|*g==0.0){Vec::new()}else{HZ20.iter().zip(a).map(|(&h,g)|Biquad::peak(h as f64,g,0.5,true)).collect()}),
            AdvancedEffect::Parametric(a)=>Self::Eq(if a.iter().all(|b|b.gain_db==0.0){Vec::new()}else{a.iter().map(|b|Biquad::peak(b.hz,b.gain_db,b.q,false)).collect()}),
            AdvancedEffect::Delay{ms,amount}=>Self::Echo(Echo::new(vec![(samples_ms(ms),(amount/100.0) as f32)],1.0)?),
            AdvancedEffect::Reverb{seconds,amount}=>{
                let taps=TAPS.iter().map(|&t|(samples_ms((t as f64*seconds/2.0).round_ties_even()),(amount/135.0*(-(t as f64)/435.0).exp()) as f32)).collect();
                Self::Echo(Echo::new(taps,f64::from(0.91f32))?)
            },
            AdvancedEffect::Distortion{drive_db,output_db}=>Self::Distortion(db(drive_db) as f32,db(output_db) as f32),
            _=>return Err(AudioError::Unsupported),
        })
    }
    fn tail(&self)->u64{match self{Self::Echo(e)=>e.ring.len() as u64,_=>0}}
    fn frame(&mut self,mut f:Frame)->AudioResult<Frame>{
        match self{
            Self::Eq(filters)=>for filter in filters{f=filter.frame(f);if f.iter().any(|v|!v.is_finite()){return Err(AudioError::NonFinite);}},
            Self::Echo(e)=>f=e.frame(f),
            Self::Distortion(d,o)=>for v in &mut f{
                let x=*v**d;
                if !x.is_finite(){return Err(AudioError::NonFinite);}
                *v=x.tanh()**o;
            },
        }
        if f.iter().any(|v|!v.is_finite()){return Err(AudioError::NonFinite);}Ok(f)
    }
}
impl PcmStore {
    /// Shared DSP, including WASM-compatible memory path; complex effects return Unsupported.
    pub fn apply_advanced_shared(&mut self,parts:&[Part],effect:AdvancedEffect,ct:&CancelToken)->AudioResult<Part>{
        ct.check()?;effect.validate()?;
        let n=self.length(parts)?;if n==0{return Err(AudioError::Empty);}
        let mut state=Shared::new(effect)?;
        let output=n.checked_add(state.tail()).ok_or(AudioError::Overflow)?;
        if output>MAX_TIMELINE_FRAMES{return Err(AudioError::Limit);}
        let mut cursor=super::dsp::Cursor::new(parts,false);
        self.build_clip(output,ct,|s,_,out|{
            cursor.fill(s,out)?;
            for b in out.chunks_exact_mut(8){
                let f=state.frame(checked_frame(b)?)?;
                b[..4].copy_from_slice(&f[0].to_le_bytes());b[4..8].copy_from_slice(&f[1].to_le_bytes());
            }
            Ok(())
        })
    }
}
