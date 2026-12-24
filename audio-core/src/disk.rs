//! Native scratch files. Paths must be authorized by the trusted host, never IPC strings.
use crate::{AudioError,AudioResult,CancelToken,Part,PcmStore,SessionMetadata};
use std::{fs::{self,File,OpenOptions},io::{Read,Write,Seek,SeekFrom},path::{Path,PathBuf},sync::{Mutex,atomic::{AtomicU64,Ordering}}};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt,OpenOptionsExt};
pub const MAX_DISK_FRAMES:u64=1536*1024*1024; // 12 GiB PCM, enough for two long tracks and mix scratch.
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
            let mut builder = fs::DirBuilder::new();
            let b = &mut builder;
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

// Native compatibility processor. Only trusted native bootstrap supplies executable
// and private scratch parent; no raw commands, URLs or filter text accepted.
use crate::AdvancedEffect;
use std::{process::{Command,Stdio},thread,time::{Duration,Instant}};
pub struct NativeEffects {exe:PathBuf,parent:PathBuf,max_frames:u64,timeout:Duration}
impl NativeEffects {
    /// Host must authenticate the executable and its dependencies before granting it.
    pub fn new(executable:&Path,parent:&Path,max_frames:u64,timeout:Duration)->AudioResult<Self>{
        if !executable.is_absolute()||max_frames==0||max_frames>MAX_DISK_FRAMES||
            timeout.is_zero()||timeout>Duration::from_secs(1800){return Err(AudioError::Limit);}
        directory(parent)?;
        let meta=io(fs::symlink_metadata(executable))?;
        if !meta.is_file()||meta.file_type().is_symlink(){return Err(AudioError::Io);}
        Ok(Self{exe:io(fs::canonicalize(executable))?,parent:io(fs::canonicalize(parent))?,max_frames,timeout})
    }
    pub fn apply(&self,store:&mut PcmStore,parts:&[Part],effect:AdvancedEffect,ct:&CancelToken)->AudioResult<Part>{
        ct.check()?;
        let n=store.length(parts)?;
        if n==0{return Err(AudioError::Empty);}
        let filter=effect.compatibility_filter(n)?;
        let cap=self.max_frames.min(store.remaining_frames()).min(crate::MAX_TIMELINE_FRAMES);
        if n>self.max_frames||cap==0{return Err(AudioError::Limit);}
        // Both input and output staging are bounded, even when the source is memory-backed.
        let root=DiskRoot::new(&self.parent)?;
        let mut input=Stage::new(&root.0)?;
        store.write_pcm_cancel(parts,input.file.as_mut().ok_or(AudioError::Io)?,ct)?;
        drop(input.file.take());
        ct.check()?;
        let mut output=Stage::new(&root.0)?;
        let mut file=output.file.take().ok_or(AudioError::Io)?;
        let mut command=Command::new(&self.exe);
        command.current_dir(&root.0)
            .args(["-hide_banner","-loglevel","error","-nostdin","-protocol_whitelist","file,pipe","-f","f32le","-ar","48000","-ac","2","-i"])
            .arg(&input.path).arg("-af").arg(filter)
            .args(["-f","f32le","-ar","48000","-ac","2","pipe:1"])
            .stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped());
        #[cfg(windows)]{
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        let mut child=io(command.spawn())?;
        let mut stdout=match child.stdout.take(){
            Some(v)=>v,None=>{let _=child.kill();let _=child.wait();return Err(AudioError::Processing);}
        };
        let limit=cap*8;
        // Drain the output in a separate thread; main thread can kill/reap on timeout/cancel.
        let worker=match thread::Builder::new().name("wavecut-pcm-output".into()).spawn(move||->AudioResult<(File,u64)>{
            let mut buf=[0u8;64*1024];let mut total=0u64;
            loop{
                let got=io(stdout.read(&mut buf))?;
                if got==0{break;}
                if got as u64>limit-total{return Err(AudioError::Limit);}
                io(file.write_all(&buf[..got]))?;total+=got as u64;
            }
            io(file.seek(SeekFrom::Start(0)))?;
            Ok((file,total))
        }){
            Ok(v)=>v,Err(_)=>{let _=child.kill();let _=child.wait();return Err(AudioError::Io);}
        };
        let status = wait_checked(&mut child, self.timeout, ct, || Ok(()));
        let result=worker.join().map_err(|_|AudioError::Processing)?;
        // Preserve a specific output-budget error over the expected broken-pipe exit.
        if matches!(result,Err(AudioError::Limit)){return Err(AudioError::Limit);}
        status?;
        let (file,len)=result?;
        ct.check()?;
        if len==0||len%8!=0{return Err(AudioError::InvalidPcm);}
        store.insert_pcm_reader(file,len,ct)
    }
}

#[path = "codecs.rs"]
pub(crate) mod codecs;

// Both native effects and codecs wait here. On error the child must be reaped
// before the caller releases temporary files, especially on Windows.
fn wait_checked(
    child: &mut std::process::Child,
    timeout: Duration,
    ct: &CancelToken,
    mut check: impl FnMut() -> AudioResult<()>,
) -> AudioResult<()> {
    let start = Instant::now();
    let result = (|| loop {
        ct.check()?;
        if start.elapsed() >= timeout {
            return Err(AudioError::Timeout);
        }
        check()?;
        if let Some(status) = io(child.try_wait())? {
            ct.check()?;
            check()?;
            return if status.success() { Ok(()) } else { Err(AudioError::Processing) };
        }
        thread::sleep(Duration::from_millis(10));
    })();
    if result.is_err() {
        let _ = child.kill();
        io(child.wait())?;
    }
    result
}
