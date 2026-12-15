//! Native scratch files. Paths must be authorized by the trusted host, never IPC strings.
use crate::{AudioError,AudioResult,CancelToken,Part,PcmStore,SessionMetadata};
use std::{fs::{self,File,OpenOptions},io::{Read,Write,Seek,SeekFrom},path::{Path,PathBuf},sync::{Mutex,atomic::{AtomicU64,Ordering}}};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt,OpenOptionsExt};
pub const MAX_DISK_FRAMES:u64=512*1024*1024; // 4 GiB PCM + up to 32 MiB peak cache.
static NEXT:AtomicU64=AtomicU64::new(1);
fn name(prefix:&str)->String {
    format!(".wavecut-{}-{}-{}",prefix,std::process::id(),NEXT.fetch_add(1,Ordering::Relaxed))
}
fn io<T>(v:std::io::Result<T>)->AudioResult<T>{v.map_err(|_|AudioError::Io)}
fn directory(path:&Path)->AudioResult<()>{
    let m=io(fs::symlink_metadata(path))?;
    if !m.is_dir()||m.file_type().is_symlink(){return Err(AudioError::Io);}
    Ok(())
}
fn create_file(path:&Path)->std::io::Result<File>{
    let mut o=OpenOptions::new();o.create_new(true).read(true).write(true);
    #[cfg(unix)]
    o.mode(0o600);
    o.open(path)
}
pub(crate) struct DiskRoot(PathBuf);
impl DiskRoot {
    pub(crate) fn new(parent:&Path)->AudioResult<Self>{
        directory(parent)?;
        let parent=io(fs::canonicalize(parent))?;
        for _ in 0..64 {
            let path=parent.join(name("pcm"));
            let mut b=fs::DirBuilder::new();
            #[cfg(unix)]
            b.mode(0o700);
            match b.create(&path){
                Ok(())=>return Ok(Self(path)),
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
                Err(_)=>return Err(AudioError::Io)
            }
        }
        Err(AudioError::Io)
    }
    pub(crate) fn create(&self,id:u64)->AudioResult<DiskFile>{
        let path=self.0.join(format!("{}.pcm",id));
        let file=io(create_file(&path))?;
        Ok(DiskFile{path,file:Some(Mutex::new(file))})
    }
}
impl Drop for DiskRoot {fn drop(&mut self){let _=fs::remove_dir(&self.0);}}
pub(crate) struct DiskFile {path:PathBuf,file:Option<Mutex<File>>}
impl DiskFile {
    pub(crate) fn append(&mut self,bytes:&[u8])->AudioResult<()>{
        let f=self.file.as_mut().ok_or(AudioError::Io)?.get_mut().map_err(|_|AudioError::Io)?;
        io(f.write_all(bytes))
    }
    pub(crate) fn read_at(&self,offset:u64,out:&mut [u8])->AudioResult<()>{
        let mut f=self.file.as_ref().ok_or(AudioError::Io)?.lock().map_err(|_|AudioError::Io)?;
        io(f.seek(SeekFrom::Start(offset)))?;
        io(f.read_exact(out))
    }
}
impl Drop for DiskFile {
    fn drop(&mut self){drop(self.file.take());let _=fs::remove_file(&self.path);}
}
struct Stage {path:PathBuf,file:Option<File>,committed:bool}
impl Stage {
    fn new(parent:&Path)->AudioResult<Self>{
        for _ in 0..64 {
            let path=parent.join(name("save"));
            match create_file(&path){
                Ok(file)=>return Ok(Self{path,file:Some(file),committed:false}),
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
                Err(_)=>return Err(AudioError::Io)
            }
        }
        Err(AudioError::Io)
    }
}
impl Drop for Stage {
    fn drop(&mut self){drop(self.file.take());if !self.committed{let _=fs::remove_file(&self.path);}}
}
fn target_ok(path:&Path)->AudioResult<()>{
    match fs::symlink_metadata(path){
        Ok(m) if m.is_file()&&!m.file_type().is_symlink()=>Ok(()),
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),
        _=>Err(AudioError::Io)
    }
}
impl PcmStore {
    /// Trusted host grants destination and exclusive control of the parent path.
    /// Same-directory atomic rename replaces the old file only after a full sync.
    /// No directory-fsync guarantee; external concurrent path mutation is out of scope.
    pub fn save_session_atomic(&self,destination:&Path,meta:&SessionMetadata,parts:&[Part],ct:&CancelToken)->AudioResult<()>{
        ct.check()?;
        let parent=destination.parent().filter(|p|!p.as_os_str().is_empty()).ok_or(AudioError::Io)?;
        directory(parent)?;
        let file=destination.file_name().ok_or(AudioError::Io)?;
        let parent=io(fs::canonicalize(parent))?;
        let target=parent.join(file);
        target_ok(&target)?;
        let mut stage=Stage::new(&parent)?;
        let output=stage.file.as_mut().ok_or(AudioError::Io)?;
        self.write_typed_session(meta,parts,&mut *output,ct)?;
        io(output.sync_all())?;
        drop(stage.file.take());
        ct.check()?;
        target_ok(&target)?;
        io(fs::rename(&stage.path,&target))?;
        stage.committed=true;
        Ok(())
    }
}
