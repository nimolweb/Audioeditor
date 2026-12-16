use crate::{pcm_byte_range, FRAME_BYTES, SAMPLE_RATE};
use std::collections::BTreeMap;
use std::io::{Read, Write};
#[path = "dsp.rs"]
mod dsp;
pub use dsp::{BasicEffect,FadeCurve};
#[path = "advanced.rs"]
mod advanced;
#[path = "voice.rs"]
mod voice;
pub use voice::{RnNoiseChannel, VOICE_FRAME};
pub use advanced::{AdvancedEffect,EqBand};
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(target_arch = "wasm32"))]
use crate::disk::{DiskFile, DiskRoot};

pub const PEAK_BLOCK: usize = 256;
pub const MAX_PEAK_WIDTH: usize = 10_000;
pub const MAX_SAMPLE_FRAMES: u64 = SAMPLE_RATE as u64 * 6;
pub const MAX_PARTS: usize = 65_536;
// Prototype ceiling: 256 MiB of PCM, plus bounded peak/cache overhead.
// Host must select a lower quota on memory-constrained devices.
pub const MAX_STORE_FRAMES: u64 = 32 * 1024 * 1024;
pub const MAX_TIMELINE_FRAMES: u64 = SAMPLE_RATE as u64 * 24 * 60 * 60;
const MAX_CLIPS: usize = 4096;

pub type Frame = [f32; 2];
pub type Peak = [f32; 4];
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct ClipId(u64);
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part { pub id: ClipId, pub start: u64, pub length: u64 }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AudioError { Range, Overflow, MissingClip, Limit, InvalidPcm, NonFinite, Empty, Allocation, Session, Io, Cancelled, InvalidEffect, Silent, Unsupported, Processing, Timeout }
pub type AudioResult<T> = Result<T, AudioError>;

/// Cooperative cancellation; a host may set this from another thread.
#[derive(Default)]
pub struct CancelToken(AtomicBool);
impl CancelToken {
    pub fn cancel(&self) { self.0.store(true, Ordering::Relaxed); }
    pub fn check(&self) -> AudioResult<()> {
        if self.0.load(Ordering::Relaxed) { Err(AudioError::Cancelled) } else { Ok(()) }
    }
}
enum Data {
    Memory(Vec<u8>),
    #[cfg(not(target_arch = "wasm32"))]
    Disk(DiskFile),
}
impl Data {
    fn read(&self, offset:u64, out:&mut [u8])->AudioResult<()> {
        match self {
            Self::Memory(bytes)=>{
                let i=usize::try_from(offset).map_err(|_|AudioError::Range)?;
                let end=i.checked_add(out.len()).ok_or(AudioError::Overflow)?;
                out.copy_from_slice(bytes.get(i..end).ok_or(AudioError::Range)?);
                Ok(())
            },
            #[cfg(not(target_arch = "wasm32"))]
            Self::Disk(file)=>file.read_at(offset,out),
        }
    }
    fn append(&mut self, bytes:&[u8])->AudioResult<()> {
        match self {
            Self::Memory(out)=>{out.extend_from_slice(bytes);Ok(())},
            #[cfg(not(target_arch = "wasm32"))]
            Self::Disk(file)=>file.append(bytes),
        }
    }
}
struct Clip { data: Data, length: u64, peaks: Vec<Peak> }
pub struct PcmStore {
    // Drop clips before the scratch directory.
    clips: BTreeMap<ClipId, Clip>, next: u64, used: u64, quota: u64,
    #[cfg(not(target_arch = "wasm32"))]
    disk: Option<DiskRoot>,
}
fn decode_frame(b:&[u8])->Frame {
    [f32::from_le_bytes(b[..4].try_into().unwrap()),f32::from_le_bytes(b[4..8].try_into().unwrap())]
}
fn checked_frame(b:&[u8])->AudioResult<Frame> {
    let frame=decode_frame(b);
    if frame.iter().any(|v|!v.is_finite()) {return Err(AudioError::NonFinite);}
    Ok(frame)
}
const CHUNK_BYTES: usize=64*1024;

fn allocated<T>(n: usize) -> AudioResult<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| AudioError::Allocation)?;
    Ok(v)
}
fn expand(p: &mut Peak, frame: Frame) {
    for c in 0..2 {
        let v = frame[c]; let k = c*2;
        if v < p[k] { p[k] = v; }
        if v > p[k+1] { p[k+1] = v; }
    }
}
fn merge(p: &mut Peak, other: Peak) {
    for c in [0,2] {
        if other[c] < p[c] { p[c] = other[c]; }
        if other[c+1] > p[c+1] { p[c+1] = other[c+1]; }
    }
}

impl PcmStore {
    pub fn new(quota_frames: u64) -> AudioResult<Self> {
        if quota_frames == 0 || quota_frames > MAX_STORE_FRAMES { return Err(AudioError::Limit); }
        Ok(Self { clips: BTreeMap::new(), next: 1, used: 0, quota: quota_frames,
            #[cfg(not(target_arch = "wasm32"))]
            disk: None,
        })
    }
    /// The native host must grant a trusted, private parent directory.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new_disk(parent:&std::path::Path, quota_frames:u64)->AudioResult<Self> {
        if quota_frames==0 || quota_frames>crate::disk::MAX_DISK_FRAMES {return Err(AudioError::Limit);}
        Ok(Self{clips:BTreeMap::new(),next:1,used:0,quota:quota_frames,disk:Some(DiskRoot::new(parent)?)})
    }
    pub fn used_frames(&self) -> u64 { self.used }
    pub fn remaining_frames(&self) -> u64 { self.quota-self.used }
    fn check_insert(&self, n: u64) -> AudioResult<()> {
        if n == 0 { return Err(AudioError::Empty); }
        if self.clips.len() >= MAX_CLIPS || n > self.quota - self.used { return Err(AudioError::Limit); }
        self.next.checked_add(1).ok_or(AudioError::Overflow)?;
        Ok(())
    }
    pub fn insert_pcm_le(&mut self, bytes: &[u8]) -> AudioResult<Part> {
        self.insert_pcm_reader(bytes,bytes.len() as u64,&CancelToken::default())
    }
    /// Consume exactly byte_len bytes. A short read, cancellation or invalid sample
    /// leaves no registered clip and releases any staged file.
    pub fn insert_pcm_reader(&mut self,mut input:impl Read,byte_len:u64,ct:&CancelToken)->AudioResult<Part> {
        ct.check()?;
        if byte_len%FRAME_BYTES!=0 {return Err(AudioError::InvalidPcm);}
        self.build_clip(byte_len/FRAME_BYTES,ct,|_,_,buf|input.read_exact(buf).map_err(|_|AudioError::Io))
    }
    // One transactional output path for imports and DSP. Source clips remain immutable.
    fn build_clip(&mut self,n:u64,ct:&CancelToken,mut fill:impl FnMut(&Self,u64,&mut [u8])->AudioResult<()>)->AudioResult<Part>{
        ct.check()?;
        self.check_insert(n)?;
        let byte_len=n.checked_mul(FRAME_BYTES).ok_or(AudioError::Overflow)?;
        let count=usize::try_from((n+PEAK_BLOCK as u64-1)/PEAK_BLOCK as u64).map_err(|_|AudioError::Limit)?;
        let mut peaks=allocated(count)?;
        #[cfg(not(target_arch = "wasm32"))]
        let mut data=if let Some(root)=&self.disk {
            Data::Disk(root.create(self.next)?)
        } else {Data::Memory(allocated(usize::try_from(byte_len).map_err(|_|AudioError::Limit)?)?)};
        #[cfg(target_arch = "wasm32")]
        let mut data=Data::Memory(allocated(usize::try_from(byte_len).map_err(|_|AudioError::Limit)?)?);
        let mut buf=[0u8;CHUNK_BYTES];
        let mut left=byte_len;
        // Chunk length is a multiple of the 256-frame peak block size.
        while left>0 {
            ct.check()?;
            let len=left.min(CHUNK_BYTES as u64) as usize;
            fill(self,(byte_len-left)/FRAME_BYTES,&mut buf[..len])?;
            for block in buf[..len].chunks(PEAK_BLOCK*8) {
                let mut p=[0.0;4];
                for b in block.chunks_exact(8) {expand(&mut p,checked_frame(b)?);}
                peaks.push(p);
            }
            data.append(&buf[..len])?;
            left-=len as u64;
        }
        ct.check()?;
        let id=ClipId(self.next);
        self.next+=1;self.used+=n;
        self.clips.insert(id,Clip{data,length:n,peaks});
        Ok(Part{id,start:0,length:n})
    }
    pub fn release_except(&mut self, keep: &[ClipId]) -> AudioResult<()> {
        if keep.len() > MAX_PARTS { return Err(AudioError::Limit); }
        let mut ids = allocated(keep.len())?;
        ids.extend_from_slice(keep); ids.sort_unstable();
        self.clips.retain(|id,_| ids.binary_search(id).is_ok());
        self.used = self.clips.values().map(|c| c.length).sum();
        Ok(())
    }
    fn checked(&self, p: Part) -> AudioResult<(&Clip, std::ops::Range<u64>)> {
        let clip = self.clips.get(&p.id).ok_or(AudioError::MissingClip)?;
        let r = pcm_byte_range(clip.length,p.start,p.length).map_err(|_| AudioError::Range)?;
        Ok((clip,r.start/8..r.end/8))
    }
    pub fn length(&self, parts: &[Part]) -> AudioResult<u64> {
        if parts.len() > MAX_PARTS { return Err(AudioError::Limit); }
        let mut n = 0u64;
        for &p in parts {
            self.checked(p)?;
            n = n.checked_add(p.length).ok_or(AudioError::Overflow)?;
            if n > MAX_TIMELINE_FRAMES { return Err(AudioError::Limit); }
        }
        Ok(n)
    }
    pub fn segment(&self, parts: &[Part], start: u64, end: u64) -> AudioResult<Vec<Part>> {
        let total = self.length(parts)?;
        if start > end || end > total { return Err(AudioError::Range); }
        let mut out = allocated(parts.len())?;
        let mut offset = 0;
        for &p in parts {
            let next = offset+p.length;
            let lo = start.max(offset); let hi = end.min(next);
            if lo < hi { out.push(Part { id:p.id, start:p.start+(lo-offset), length:hi-lo }); }
            offset=next;
        }
        Ok(out)
    }
    /// Non-destructive replacement; callers retain old parts for undo and clipboard.
    pub fn replace(&self, parts: &[Part], start: u64, end: u64, insert: &[Part]) -> AudioResult<Vec<Part>> {
        let total=self.length(parts)?;
        if start>end || end>total { return Err(AudioError::Range); }
        let added=self.length(insert)?;
        if total-(end-start)+added > MAX_TIMELINE_FRAMES { return Err(AudioError::Limit); }
        let left=self.segment(parts,0,start)?;
        let right=self.segment(parts,end,total)?;
        let n=left.len()+insert.len()+right.len();
        if n>MAX_PARTS { return Err(AudioError::Limit); }
        let mut out=allocated(n)?;
        out.extend(left); out.extend_from_slice(insert); out.extend(right);
        Ok(out)
    }
    /// Bounded preview, matching the certified Windows six-second Samples limit.
    pub fn samples(&self, parts: &[Part]) -> AudioResult<Vec<u8>> {
        let n=self.length(parts)?;
        if n>MAX_SAMPLE_FRAMES { return Err(AudioError::Limit); }
        let mut out=allocated((n*8) as usize)?;
        self.write_pcm(parts,&mut out)?;
        Ok(out)
    }
    /// Stream little-endian PCM to a host-provided writer; no raw filesystem paths.
    /// Validate all parts before writing anything.
    pub fn write_pcm(&self, parts:&[Part], out:impl Write)->AudioResult<()> {
        self.write_pcm_cancel(parts,out,&CancelToken::default())
    }
    pub fn write_pcm_cancel(&self,parts:&[Part],mut out:impl Write,ct:&CancelToken)->AudioResult<()> {
        self.length(parts)?;ct.check()?;
        let mut buf=[0u8;CHUNK_BYTES];
        for &p in parts {
            let (clip,r)=self.checked(p)?;
            let mut offset=r.start*8;let end=r.end*8;
            while offset<end {
                ct.check()?;
                let n=(end-offset).min(CHUNK_BYTES as u64) as usize;
                clip.data.read(offset,&mut buf[..n])?;
                out.write_all(&buf[..n]).map_err(|_|AudioError::Io)?;
                offset+=n as u64;
            }
        }
        ct.check()
    }
    /// Matches Windows zero-initialized Lmin/Lmax/Rmin/Rmax buckets, including
    /// cached full-block extrema for coarse display of partial source ranges.
    pub fn peaks(&self, parts:&[Part],width:i32)->AudioResult<Vec<Peak>> {
        self.peaks_cancel(parts,width,&CancelToken::default())
    }
    pub fn peaks_cancel(&self, parts:&[Part],width:i32,ct:&CancelToken)->AudioResult<Vec<Peak>> {
        ct.check()?;
        let n=self.length(parts)?;
        let w=width.clamp(1,MAX_PEAK_WIDTH as i32) as usize;
        let mut out=allocated(w)?; out.resize(w,[0.0;4]);
        if n==0 { return Ok(out); }
        let detail=n < w as u64 * PEAK_BLOCK as u64 * 2;
        let mut offset=0u64;
        let bucket=|i:u64| ((u128::from(i)*w as u128)/u128::from(n)) as usize;
        let mut buf=[0u8;CHUNK_BYTES];
        for &p in parts {
            ct.check()?;
            let (clip,r)=self.checked(p)?;
            if detail {
                let mut i=r.start;
                while i<r.end {
                    ct.check()?;
                    let count=(r.end-i).min((CHUNK_BYTES/8) as u64) as usize;
                    clip.data.read(i*8,&mut buf[..count*8])?;
                    for (j,b) in buf[..count*8].chunks_exact(8).enumerate() {
                        expand(&mut out[bucket(offset+i-r.start+j as u64)],decode_frame(b));
                    }
                    i+=count as u64;
                }
            } else {
                let mut i=r.start;
                while i<r.end {
                    ct.check()?;
                    let block=i/PEAK_BLOCK as u64;
                    merge(&mut out[bucket(offset+i-r.start)],clip.peaks[block as usize]);
                    i=(block+1)*PEAK_BLOCK as u64;
                }
            }
            offset+=p.length;
        }
        ct.check()?;
        Ok(out)
    }
}
