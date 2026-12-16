//! Recognize single-track M4A files with 48 kHz edit and media clocks.
//! A decoder may return the last AAC packet with its end padding. Only remove
//! it if both durations agree with the encoder delay and packet boundary.
use std::io::{Read, Seek, SeekFrom};
use std::ops::Range;

fn read<const N: usize>(r: &mut (impl Read + Seek), pos: u64) -> Option<[u8; N]> {
    r.seek(SeekFrom::Start(pos)).ok()?;
    let mut bytes = [0; N];
    r.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

fn unique(r: &mut (impl Read + Seek), range: Range<u64>, kind: &[u8; 4]) -> Option<Range<u64>> {
    let mut pos = range.start;
    let mut result = None;
    // Skip media data by length. Decline extended sizes, duplicates and
    // unusual layouts instead of trusting duration hints from them.
    for _ in 0..64 {
        if pos == range.end { return result; }
        if range.end.checked_sub(pos)? < 8 { return None; }
        let header = read::<8>(r, pos)?;
        let size = u32::from_be_bytes(header[..4].try_into().ok()?) as u64;
        let end = pos.checked_add(size)?;
        if size < 8 || end > range.end { return None; }
        if &header[4..] == kind {
            if result.is_some() { return None; }
            result = Some(pos + 8..end);
        }
        pos = end;
    }
    None
}

fn duration(r: &mut (impl Read + Seek), body: Range<u64>) -> Option<u64> {
    if body.end - body.start < 20 { return None; }
    let h = read::<20>(r, body.start)?;
    if h[0] != 0 || h[12..16] != 48_000u32.to_be_bytes() { return None; }
    Some(u32::from_be_bytes(h[16..20].try_into().ok()?) as u64)
}

fn length(r: &mut (impl Read + Seek), frames: u64) -> Option<u64> {
    if frames == 0 || frames % 1024 != 0 || &read::<8>(r, 4)? != b"ftypM4A " { return None; }
    let size = r.seek(SeekFrom::End(0)).ok()?;
    let movie = unique(r, 0..size, b"moov")?;
    let header = unique(r, movie.clone(), b"mvhd")?;
    let n = duration(r, header)?;
    if n == 0 || n >= frames || frames - n >= 1024 { return None; }
    let track = unique(r, movie, b"trak")?;
    let media = unique(r, track, b"mdia")?;
    let samples = unique(r, media, b"mdhd")?;
    (duration(r, samples)? == n + 1024).then_some(n)
}

pub fn m4a_frames(mut input: impl Read + Seek, decoded: u64) -> u64 {
    length(&mut input, decoded).unwrap_or(decoded)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    fn atom(key: &[u8;4], bytes: Vec<u8>) -> Vec<u8> {
        [((bytes.len()+8) as u32).to_be_bytes().as_slice(),key,&bytes].concat()
    }
    fn header(key: &[u8;4], n:u32) -> Vec<u8> {
        atom(key, [[0;12].as_slice(),&48_000u32.to_be_bytes(),&n.to_be_bytes()].concat())
    }
    #[test]
    fn duration_must_be_unambiguous_and_bounded() {
        let make = |n,tracks| {
            let file=atom(b"ftyp",b"M4A ".to_vec());
            let track=atom(b"trak",atom(b"mdia",header(b"mdhd",n)));
            let movie=atom(b"moov",[header(b"mvhd",96000),track.repeat(tracks)].concat());
            [file,movie].concat()
        };
        let valid=make(97024,1);
        let check=|data:&[u8],decoded| m4a_frames(Cursor::new(data),decoded);
        assert_eq!(check(&valid,96256),96000);
        for n in [0, 95999, 96000, 96001, 98304] {assert_eq!(check(&valid,n),n);}
        for i in 0..valid.len() {assert_eq!(check(&valid[..i],96256),96256);}
        for v in [make(97025,1),make(97024,2),make(97024,0)] {assert_eq!(check(&v,96256),96256);}
        let mut invalid=valid;
        invalid[0..4].copy_from_slice(&u32::MAX.to_be_bytes());
        assert_eq!(check(&invalid,96256),96256);
    }
}
