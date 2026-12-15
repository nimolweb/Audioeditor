//! Basic effects with bounded buffers, immutable inputs and transactional output.
use super::*;

#[derive(Debug,Clone,Copy)]
pub enum FadeCurve { Linear, Smooth, Exponential }
#[derive(Debug,Clone,Copy)]
pub enum BasicEffect {
    Gain(f64), Normalize(f64), Mute, Reverse, FadeIn(FadeCurve), FadeOut(FadeCurve),
    Invert, Swap, Mono, Left, Right, Balance(f64), Mix(f64), Silence(f64),
    TrimSilence { threshold_db:f64, minimum_ms:f64, keep_ms:f64 },
}

fn param(v:f64,lo:f64,hi:f64)->AudioResult<f64>{
    if v.is_finite()&&v>=lo&&v<=hi {Ok(v)}else{Err(AudioError::InvalidEffect)}
}
fn db(v:f64)->f64{10f64.powf(v/20.0)}
fn scale(x:f32,k:f64)->f32{(f64::from(x)*k) as f32}
fn curve(c:FadeCurve,x:f64)->f64{
    match c {
        FadeCurve::Linear=>x,
        FadeCurve::Smooth=>(x*std::f64::consts::FRAC_PI_2).sin(),
        // FFmpeg afade exp: -100 dB at the quiet end.
        FadeCurve::Exponential=>((x-1.0)*5.0*std::f64::consts::LN_10).exp(),
    }
}
fn put(b:&mut[u8],f:Frame){
    b[..4].copy_from_slice(&f[0].to_le_bytes());b[4..8].copy_from_slice(&f[1].to_le_bytes());
}

// Cursor traverses ordered source ranges without rescanning the timeline for each chunk.
pub(super) struct Cursor<'a>{parts:&'a[Part],index:usize,used:u64,reverse:bool}
impl<'a> Cursor<'a>{
    pub(super) fn new(parts:&'a[Part],reverse:bool)->Self{Self{parts,index:0,used:0,reverse}}
    pub(super) fn fill(&mut self,s:&PcmStore,mut out:&mut[u8])->AudioResult<()>{
        // For mix, a shorter input contributes zero after EOF.
        out.fill(0);
        while !out.is_empty()&&self.index<self.parts.len(){
            let p=self.parts[if self.reverse{self.parts.len()-1-self.index}else{self.index}];
            let (clip,_)=s.checked(p)?;
            let n=(p.length-self.used).min((out.len()/8) as u64);
            if n==0{self.index+=1;self.used=0;continue;}
            let start=if self.reverse{p.start+p.length-self.used-n}else{p.start+self.used};
            let bytes=n as usize*8;
            clip.data.read(start*8,&mut out[..bytes])?;
            if self.reverse {
                // Reverse stereo frames, not individual samples or channels.
                for i in 0..n as usize/2 {
                    let j=n as usize-1-i;
                    for k in 0..8{out.swap(i*8+k,j*8+k);}
                }
            }
            self.used+=n;
            if self.used==p.length{self.index+=1;self.used=0;}
            out=&mut out[bytes..];
        }
        Ok(())
    }
}

impl PcmStore {
    /// Materialize a new clip. Original inputs and timeline remain unchanged.
    /// No clipping is applied: finite float32 values above unity are preserved.
    pub fn apply_basic(&mut self,parts:&[Part],effect:BasicEffect,mix:&[Part],ct:&CancelToken)->AudioResult<Part>{
        ct.check()?;
        let n=self.length(parts)?;
        if !matches!(effect,BasicEffect::Mix(_))&&!mix.is_empty(){return Err(AudioError::InvalidEffect);}
        if let BasicEffect::Silence(seconds)=effect{
            let frames=(param(seconds,0.01,3600.0)?*f64::from(SAMPLE_RATE)) as u64;
            return self.build_clip(frames,ct,|_,_,out|{out.fill(0);Ok(())});
        }
        if n==0{return Err(AudioError::Empty);}
        if let BasicEffect::TrimSilence{threshold_db,minimum_ms,keep_ms}=effect{
            let threshold=db(param(threshold_db,-80.0,-10.0)?);
            let min=(param(minimum_ms,20.0,4000.0)?*48.0) as u64;
            let keep=((param(keep_ms,0.0,1000.0)?*48.0) as u64).min(min);
            let retained=self.silence_ranges(parts,threshold,min,keep,ct)?;
            let length=self.length(&retained)?;
            let mut cursor=Cursor::new(&retained,false);
            return self.build_clip(length,ct,|s,_,out|cursor.fill(s,out));
        }
        let mix_len=self.length(mix)?;
        let output_len=if matches!(effect,BasicEffect::Mix(_)){n.max(mix_len)}else{n};
        self.check_insert(output_len)?;
        let factor=match effect{
            BasicEffect::Gain(v)=>db(param(v,-36.0,36.0)?),
            BasicEffect::Normalize(v)=>{
                let target=db(param(v,-24.0,0.0)?);
                let mut cursor=Cursor::new(parts,false);
                let mut buf=[0u8;CHUNK_BYTES];
                let mut left=n;
                let mut peak=0.0f64;
                while left>0 {
                    ct.check()?;
                    let k=left.min((CHUNK_BYTES/8) as u64);
                    cursor.fill(self,&mut buf[..k as usize*8])?;
                    for b in buf[..k as usize*8].chunks_exact(8){
                        let f=checked_frame(b)?;
                        peak=peak.max(f64::from(f[0]).abs()).max(f64::from(f[1]).abs());
                    }
                    left-=k;
                }
                if peak<1e-10{return Err(AudioError::Silent);}
                target/peak
            },
            BasicEffect::Mix(v)=>db(param(v,-48.0,12.0)?),
            BasicEffect::Balance(v)=>param(v,-1.0,1.0)?,
            _=>1.0
        };
        let mut source=Cursor::new(parts,matches!(effect,BasicEffect::Reverse));
        let mut other=Cursor::new(mix,false);
        let mut aux=[0u8;CHUNK_BYTES];
        self.build_clip(output_len,ct,|s,offset,out|{
            if matches!(effect,BasicEffect::Mute){out.fill(0);return Ok(());}
            source.fill(s,out)?;
            if matches!(effect,BasicEffect::Mix(_)){other.fill(s,&mut aux[..out.len()])?;}
            for (i,b) in out.chunks_exact_mut(8).enumerate(){
                let [l,r]=checked_frame(b)?;
                let index=offset+i as u64;
                let f=match effect{
                    BasicEffect::Gain(_)|BasicEffect::Normalize(_)=>[scale(l,factor),scale(r,factor)],
                    BasicEffect::Invert=>[-l,-r],
                    BasicEffect::Swap=>[r,l],
                    BasicEffect::Mono=>{let m=l*0.5+r*0.5;[m,m]},
                    BasicEffect::Left=>[l,l],
                    BasicEffect::Right=>[r,r],
                    BasicEffect::Balance(_)=>[scale(l,1.0-factor.max(0.0)),scale(r,1.0+factor.min(0.0))],
                    BasicEffect::FadeIn(c)|BasicEffect::FadeOut(c)=>{
                        let x=index as f64/(n-1).max(1) as f64;
                        let k=curve(c,if matches!(effect,BasicEffect::FadeOut(_)){1.0-x}else{x});
                        [scale(l,k),scale(r,k)]
                    },
                    BasicEffect::Mix(_)=>{
                        let [a,b]=checked_frame(&aux[i*8..i*8+8])?;
                        [l+scale(a,factor),r+scale(b,factor)]
                    },
                    _=>[l,r]
                };
                if f.iter().any(|v|!v.is_finite()){return Err(AudioError::NonFinite);}
                put(b,f);
            }
            Ok(())
        })
    }

    // Match legacy TrimSilence: classify 480-frame blocks separately per Part;
    // a quiet run can cross part boundaries. Keep its leading frames if long.
    fn silence_ranges(&self,parts:&[Part],threshold:f64,min:u64,keep:u64,ct:&CancelToken)->AudioResult<Vec<Part>>{
        let total=self.length(parts)?;
        let mut out=Vec::new();
        let mut quiet=0u64;
        let mut offset=0u64;
        let mut retained_start=0u64;
        let mut buf=[0u8;480*8];
        // Emit timeline spans with a monotonic cursor; bound metadata growth.
        let mut part_index=0usize;
        let mut part_offset=0u64;
        let mut emit=|start:u64,end:u64|->AudioResult<()>{
            if start>=end{return Ok(());}
            while part_index<parts.len(){
                let p=parts[part_index];
                let next=part_offset+p.length;
                if next<=start{part_index+=1;part_offset=next;continue;}
                let lo=start.max(part_offset);let hi=end.min(next);
                if lo<hi{
                    if out.len()>=MAX_PARTS{return Err(AudioError::Limit);}
                    out.try_reserve(1).map_err(|_|AudioError::Allocation)?;
                    out.push(Part{id:p.id,start:p.start+lo-part_offset,length:hi-lo});
                }
                if next>=end{break;}
                part_index+=1;part_offset=next;
            }
            Ok(())
        };
        for &p in parts{
            let (clip,_)=self.checked(p)?;
            let mut done=0;
            while done<p.length{
                ct.check()?;
                let n=(p.length-done).min(480);
                let bytes=n as usize*8;
                clip.data.read((p.start+done)*8,&mut buf[..bytes])?;
                let mut silent=true;
                for b in buf[..bytes].chunks_exact(8){
                    let f=checked_frame(b)?;
                    if f.iter().any(|v|f64::from(*v).abs()>threshold){silent=false;}
                }
                if silent{quiet+=n;}else{
                    if quiet>=min{
                        let end=offset-quiet+keep;
                        emit(retained_start,end)?;
                        retained_start=offset;
                    }
                    quiet=0;
                }
                offset+=n;done+=n;
            }
        }
        let end=if quiet>=min{total-quiet+keep}else{total};
        emit(retained_start,end)?;
        ct.check()?;
        Ok(out)
    }
}
