use crate::{pcm_byte_range, FRAME_BYTES, SAMPLE_RATE};
use std::collections::BTreeMap;
use std::io::Write;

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
pub enum AudioError { Range, Overflow, MissingClip, Limit, InvalidPcm, NonFinite, Empty, Allocation, Session, Io }
pub type AudioResult<T> = Result<T, AudioError>;

struct Clip { frames: Vec<Frame>, peaks: Vec<Peak> }
pub struct PcmStore { clips: BTreeMap<ClipId, Clip>, next: u64, used: u64, quota: u64 }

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
        Ok(Self { clips: BTreeMap::new(), next: 1, used: 0, quota: quota_frames })
    }
    pub fn used_frames(&self) -> u64 { self.used }
    fn check_insert(&self, n: u64) -> AudioResult<()> {
        if n == 0 { return Err(AudioError::Empty); }
        if self.clips.len() >= MAX_CLIPS || n > self.quota - self.used { return Err(AudioError::Limit); }
        self.next.checked_add(1).ok_or(AudioError::Overflow)?;
        Ok(())
    }
    pub fn insert_pcm_le(&mut self, bytes: &[u8]) -> AudioResult<Part> {
        if bytes.len() % FRAME_BYTES as usize != 0 { return Err(AudioError::InvalidPcm); }
        let n = bytes.len()/8;
        self.check_insert(n as u64)?;
        let mut frames = allocated(n)?;
        for b in bytes.chunks_exact(8) {
            let l = f32::from_le_bytes(b[..4].try_into().unwrap());
            let r = f32::from_le_bytes(b[4..].try_into().unwrap());
            if !l.is_finite() || !r.is_finite() { return Err(AudioError::NonFinite); }
            frames.push([l,r]);
        }
        let mut peaks = allocated((n+PEAK_BLOCK-1)/PEAK_BLOCK)?;
        for block in frames.chunks(PEAK_BLOCK) {
            let mut p = [0.0;4];
            for &frame in block { expand(&mut p,frame); }
            peaks.push(p);
        }
        let id = ClipId(self.next);
        self.next += 1; self.used += n as u64;
        self.clips.insert(id,Clip { frames, peaks });
        Ok(Part { id, start: 0, length: n as u64 })
    }
    pub fn release_except(&mut self, keep: &[ClipId]) -> AudioResult<()> {
        if keep.len() > MAX_PARTS { return Err(AudioError::Limit); }
        let mut ids = allocated(keep.len())?;
        ids.extend_from_slice(keep); ids.sort_unstable();
        self.clips.retain(|id,_| ids.binary_search(id).is_ok());
        self.used = self.clips.values().map(|c| c.frames.len() as u64).sum();
        Ok(())
    }
    fn checked(&self, p: Part) -> AudioResult<(&Clip, std::ops::Range<usize>)> {
        let clip = self.clips.get(&p.id).ok_or(AudioError::MissingClip)?;
        let r = pcm_byte_range(clip.frames.len() as u64,p.start,p.length).map_err(|_| AudioError::Range)?;
        Ok((clip,(r.start/8) as usize..(r.end/8) as usize))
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
    pub fn write_pcm(&self, parts: &[Part], mut out: impl Write) -> AudioResult<()> {
        self.length(parts)?;
        let mut buf=[0u8;8192];
        for &p in parts {
            let (clip,r)=self.checked(p)?;
            for chunk in clip.frames[r].chunks(1024) {
                for (i,frame) in chunk.iter().enumerate() {
                    buf[i*8..i*8+4].copy_from_slice(&frame[0].to_le_bytes());
                    buf[i*8+4..i*8+8].copy_from_slice(&frame[1].to_le_bytes());
                }
                out.write_all(&buf[..chunk.len()*8]).map_err(|_| AudioError::Io)?;
            }
        }
        Ok(())
    }
    /// Matches Windows zero-initialized Lmin/Lmax/Rmin/Rmax buckets, including
    /// cached full-block extrema for coarse display of partial source ranges.
    pub fn peaks(&self, parts: &[Part], width: i32) -> AudioResult<Vec<Peak>> {
        let n=self.length(parts)?;
        let w=width.clamp(1,MAX_PEAK_WIDTH as i32) as usize;
        let mut out=allocated(w)?; out.resize(w,[0.0;4]);
        if n==0 { return Ok(out); }
        let detail=n < w as u64 * PEAK_BLOCK as u64 * 2;
        let mut offset=0u64;
        let bucket=|i:u64| ((u128::from(i)*w as u128)/u128::from(n)) as usize;
        for &p in parts {
            let (clip,r)=self.checked(p)?;
            if detail {
                for (j,&frame) in clip.frames[r].iter().enumerate() {
                    expand(&mut out[bucket(offset+j as u64)],frame);
                }
            } else {
                let mut i=r.start;
                while i<r.end {
                    let block=i/PEAK_BLOCK;
                    merge(&mut out[bucket(offset+(i-r.start) as u64)],clip.peaks[block]);
                    i=(block+1)*PEAK_BLOCK;
                }
            }
            offset+=p.length;
        }
        Ok(out)
    }
}
