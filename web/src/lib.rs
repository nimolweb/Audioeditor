//! Binary worker interface. All pointers refer to owned, bounded WASM buffers.
//! Fresh instances isolate jobs. No browser file paths cross the boundary.
#![deny(unsafe_op_in_unsafe_fn)]
#[path="../../src-tauri/src/effects.rs"]
mod effects;
use std::cell::RefCell;
use wavecut_audio_core::{AudioError as ErrKind,AudioResult,CancelToken,PcmStore,SessionMetadata,MAX_STORE_FRAMES};
use serde_json::Value;

const MAX:usize=96*1024*1024;
thread_local! {
    static INPUT:RefCell<Vec<u8>>=const {RefCell::new(Vec::new())};
    static MESSAGE:RefCell<Vec<u8>>=const {RefCell::new(Vec::new())};
    static OUTPUT:RefCell<Vec<u8>>=const {RefCell::new(Vec::new())};
}

#[no_mangle]
pub extern "C" fn reserve(n:usize)->*mut u8 {
    if n>MAX+1048584 {return std::ptr::null_mut()}
    INPUT.with(|v| {let mut v=v.borrow_mut();v.resize(n,0);v.as_mut_ptr()})
}
#[no_mangle]
pub extern "C" fn m4a_frames(decoded:u32)->u32 {
    INPUT.with(|v|wavecut_audio_core::m4a_frames(std::io::Cursor::new(v.borrow().as_slice()),decoded as u64) as u32)
}

#[no_mangle]
pub extern "C" fn command(n:usize)->*mut u8 {
    if n>1048576 {return std::ptr::null_mut()}
    MESSAGE.with(|v| {let mut v=v.borrow_mut();v.resize(n,0);v.as_mut_ptr()})
}
#[no_mangle]
pub extern "C" fn output()->*const u8 {OUTPUT.with(|v|v.borrow().as_ptr())}
#[no_mangle]
pub extern "C" fn size()->usize {OUTPUT.with(|v|v.borrow().len())}

fn compute(data:&[u8],msg:&[u8],out:&mut Vec<u8>)->AudioResult<u32>{
    let request:Value=serde_json::from_slice(msg).map_err(|_|ErrKind::Session)?;
    let ct=CancelToken::default();
    let mut store=PcmStore::new(MAX_STORE_FRAMES)?;
    let frames=(data.len()/8) as u64;
    match request["op"].as_str() {
        Some("unpack")=>{
            let (meta,_)=store.import_typed_session(data,data.len() as u64,&ct)?;
            *out=meta.encode(store.used_frames())?.into_bytes();
            return Ok(1)
        },
        Some("pack")=>{
            let part=store.insert_pcm_le(data)?;
            let meta=SessionMetadata::parse(&request["metadata"].to_string(),frames)?;
            store.write_typed_session(&meta,&[part],out,&ct)?;
            return Ok(0)
        },
        Some("effect")=>{},
        _=>return Err(ErrKind::Unsupported)
    }
    let key=request["effect"].as_str().ok_or(ErrKind::InvalidEffect)?;
    let args:Vec<f64>=serde_json::from_value(request["args"].clone()).map_err(|_|ErrKind::InvalidEffect)?;
    let parsed=effects::parse(key,&args)?;
    if let effects::Effect::Advanced(a)=&parsed {
        if !a.shared_supported(){
            *out=a.compatibility_filter(frames)?.into_bytes();
            return Ok(2)
        }
    }
    if let effects::Effect::Voice(strength)=&parsed {
        if frames==0 || *strength<=0. {return Err(ErrKind::Empty)}
        return Ok(3)
    }
    let split=request["split"].as_u64().unwrap_or(data.len() as u64) as usize;
    if split>data.len() || (split!=data.len() && key!="mix"){return Err(ErrKind::Range)}
    let mut parts=Vec::new();
    let mut mix=Vec::new();
    if split>0 {parts.push(store.insert_pcm_le(&data[..split])?);}
    if split<data.len() {mix.push(store.insert_pcm_le(&data[split..])?);}
    let part=match parsed{
        effects::Effect::Basic(b)=>store.apply_basic(&parts,b,&mix,&ct)?,
        effects::Effect::Advanced(a)=>store.apply_advanced_shared(&parts,a,&ct)?,
        _=>return Err(ErrKind::Unsupported),
    };
    if part.length>MAX as u64/8{return Err(ErrKind::Limit)}
    store.write_pcm(&[part],out)?;
    Ok(0)
}
#[no_mangle]
pub extern "C" fn run()->u32{
    INPUT.with(|i| MESSAGE.with(|m|OUTPUT.with(|o|{
        let mut out=o.borrow_mut();out.clear();
        match compute(&i.borrow(),&m.borrow(),&mut out) {
            Ok(status)=>status,
            Err(error)=>{*out=format!("{error:?}").into_bytes();99}
        }
    })))
}
