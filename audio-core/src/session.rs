//! WCV1 framing and lossless PCM transport. Metadata is inert, opaque UTF-8.
//! Hosts must parse/validate JSON with a reviewed parser before exposing tags or positions.
use crate::{AudioError,AudioResult,Part,PcmStore,FRAME_BYTES,SESSION_MAGIC,MAX_STORE_FRAMES};
use std::io::{Read,Write};
use crate::{CancelToken,SessionMetadata,MAX_TIMELINE_FRAMES};
pub const MAX_HEADER_BYTES: usize=1_048_576;

#[derive(Debug)]
pub struct SessionView<'a> { pub header: &'a str, pub pcm: &'a [u8] }

fn header_text(bytes:&[u8])->AudioResult<&str> {
    if bytes.len()<2 || bytes.len()>MAX_HEADER_BYTES { return Err(AudioError::Session); }
    let text=std::str::from_utf8(bytes).map_err(|_| AudioError::Session)?;
    // This checks the envelope only; deliberately not a home-grown JSON parser.
    let trimmed=text.trim();
    if !trimmed.starts_with('{') || !trimmed.ends_with('}') || trimmed.contains('\0') { return Err(AudioError::Session); }
    Ok(text)
}
pub fn inspect_session(bytes:&[u8])->AudioResult<SessionView<'_>> {
    if bytes.len()<8 || bytes[..4]!=SESSION_MAGIC { return Err(AudioError::Session); }
    let n=u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize;
    if n<2 || n>MAX_HEADER_BYTES { return Err(AudioError::Session); }
    let end=8usize.checked_add(n).ok_or(AudioError::Overflow)?;
    let header=header_text(bytes.get(8..end).ok_or(AudioError::Session)?)?;
    let pcm=bytes.get(end..).ok_or(AudioError::Session)?;
    if pcm.is_empty() || pcm.len()%FRAME_BYTES as usize!=0 { return Err(AudioError::Session); }
    if (pcm.len()/8) as u64>MAX_STORE_FRAMES { return Err(AudioError::Limit); }
    Ok(SessionView{header,pcm})
}
impl PcmStore {
    pub fn import_session<'a>(&mut self, bytes:&'a [u8])->AudioResult<(&'a str,Part)> {
        let view=inspect_session(bytes)?;
        let part=self.insert_pcm_le(view.pcm)?;
        Ok((view.header,part))
    }
    /// Header must be JSON validated by the caller; preserve its UTF-8 bytes exactly.
    /// Caller owns the output transaction and should discard partial writes on I/O failure.
    pub fn write_session(&self, header:&str, parts:&[Part], mut output:impl Write)->AudioResult<()> {
        header_text(header.as_bytes())?;
        let frames=self.length(parts)?;
        if frames==0 {return Err(AudioError::Empty);}
        if frames>MAX_STORE_FRAMES {return Err(AudioError::Limit);}
        output.write_all(&SESSION_MAGIC).map_err(|_|AudioError::Io)?;
        output.write_all(&(header.len() as u32).to_le_bytes()).map_err(|_|AudioError::Io)?;
        output.write_all(header.as_bytes()).map_err(|_|AudioError::Io)?;
        self.write_pcm(parts,output)
    }
}

// Typed production-facing path. The older opaque framing API remains for
// byte-for-byte legacy fixture inspection only.
impl PcmStore {
    pub fn import_typed_session(&mut self,mut input:impl Read,total_bytes:u64,ct:&CancelToken)->AudioResult<(SessionMetadata,Part)>{
        ct.check()?;
        let mut prefix=[0u8;8];
        input.read_exact(&mut prefix).map_err(|_|AudioError::Session)?;
        if prefix[..4]!=SESSION_MAGIC{return Err(AudioError::Session);}
        let n=u32::from_le_bytes(prefix[4..].try_into().unwrap()) as usize;
        if n<2||n>MAX_HEADER_BYTES{return Err(AudioError::Session);}
        let payload=total_bytes.checked_sub(8+n as u64).ok_or(AudioError::Session)?;
        if payload==0||payload%FRAME_BYTES!=0||payload/FRAME_BYTES>MAX_TIMELINE_FRAMES{return Err(AudioError::Session);}
        let mut header=Vec::new();header.try_reserve_exact(n).map_err(|_|AudioError::Allocation)?;header.resize(n,0);
        input.read_exact(&mut header).map_err(|_|AudioError::Session)?;
        let meta=SessionMetadata::parse(header_text(&header)?,payload/FRAME_BYTES)?;
        let part=self.insert_pcm_reader(input,payload,ct)?;
        Ok((meta,part))
    }
    pub fn write_typed_session(&self,meta:&SessionMetadata,parts:&[Part],mut output:impl Write,ct:&CancelToken)->AudioResult<()>{
        ct.check()?;let frames=self.length(parts)?;
        if frames==0{return Err(AudioError::Empty);}
        let header=meta.encode(frames)?;
        output.write_all(&SESSION_MAGIC).map_err(|_|AudioError::Io)?;
        output.write_all(&(header.len() as u32).to_le_bytes()).map_err(|_|AudioError::Io)?;
        output.write_all(header.as_bytes()).map_err(|_|AudioError::Io)?;
        self.write_pcm_cancel(parts,output,ct)
    }
}
