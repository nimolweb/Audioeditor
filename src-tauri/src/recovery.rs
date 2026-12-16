//! Crash checkpoints are private, complete WCV1 files. A kernel lock, not
//! an age heuristic, distinguishes a crashed editor from another live window.
use std::{fs::{self, File, OpenOptions}, io::{self, Read, Write}, path::{Path, PathBuf}};

const MARKER: &[u8] = b"Wavecut private scratch v1";
const LOCK: &str = ".wavecut-owner";
const SNAP: &str = "Recovered.wavecut";
pub const PREFIX: &str = "wavecut-v13-";

pub struct Recovery {
    _owner: File,
    pub snapshot: PathBuf,
    previous: Option<(File, PathBuf)>,
}

fn regular(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|s| s.is_file())
}

impl Recovery {
    pub fn new(root: &Path) -> io::Result<Self> {
        let mut owner = File::create_new(root.join(LOCK))?;
        owner.try_lock().map_err(io::Error::from)?;
        owner.write_all(MARKER)?;
        owner.sync_all()?;
        Ok(Self { _owner: owner, snapshot: root.join(SNAP), previous: None })
    }

    pub fn scan(&mut self) -> io::Result<bool> {
        if self.previous.is_some() {return Ok(true);}
        let root = self.snapshot.parent().unwrap();
        let mut latest = None;
        for item in fs::read_dir(root.parent().unwrap())?.flatten() {
            let path = item.path();
            if path == root || !item.file_name().to_string_lossy().starts_with(PREFIX)
                || !item.file_type().is_ok_and(|t| t.is_dir()) {continue;}
            let lock = path.join(LOCK);
            if !regular(&lock) {continue;}
            let mut marker = [0; MARKER.len()];
            let Ok(mut owner) = OpenOptions::new().read(true).write(true).open(&lock) else {continue};
            if owner.try_lock().is_err() || !fs::metadata(&lock).is_ok_and(|m| m.len()==MARKER.len() as u64)
                || owner.read_exact(&mut marker).is_err() || marker != MARKER {continue;}
            let file = path.join(SNAP);
            if regular(&file) {
                let Ok(time) = fs::metadata(&file).and_then(|m| m.modified()) else {continue};
                if latest.is_none_or(|t| time > t) {
                    latest = Some(time);
                    self.previous = Some((owner, path));
                }
            } else if matches!(fs::symlink_metadata(&file),Err(e) if e.kind()==io::ErrorKind::NotFound) {
                // A crashed recording or interrupted first save has no valid snapshot.
                let _ = fs::remove_file(&lock);
                drop(owner);
                let _ = fs::remove_dir_all(path);
            }
        }
        Ok(self.previous.is_some())
    }

    pub fn previous(&self) -> Option<PathBuf> { self.previous.as_ref().map(|(_,d)| d.join(SNAP)) }

    pub fn finish(&mut self, restore: bool) -> io::Result<()> {
        let Some((_,dir)) = &self.previous else {return Err(io::ErrorKind::NotFound.into())};
        if restore {
            fs::rename(dir.join(SNAP), &self.snapshot)?;
        } else {
            fs::remove_file(dir.join(SNAP))?;
        }
        let dir = dir.clone();
        let _ = fs::remove_file(dir.join(LOCK));
        self.previous = None;
        let _ = fs::remove_dir_all(dir);
        Ok(())
    }

    pub fn clear(&self) -> io::Result<()> {
        match fs::remove_file(&self.snapshot) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }
}
