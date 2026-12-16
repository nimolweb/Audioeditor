use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
};
use tauri::{
    webview::{NewWindowResponse, PermissionKind, PermissionResponse},
    DragDropEvent, Manager, RunEvent, WebviewEvent, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use wavecut_audio_core::{AudioError, CancelToken};
use wavecut_desktop::{editor::{Editor, Files}, protocol::{Op, Status}};

#[derive(Default)]
struct Grants {
    startup: Option<PathBuf>,
    drop: Option<(u32, Vec<PathBuf>)>,
    counter: u32,
}

struct Desktop {
    editor: Mutex<Option<Editor>>,
    active: Mutex<Option<Arc<CancelToken>>>,
    grants: Mutex<Grants>,
    dirty: AtomicBool,
    recording: AtomicBool,
}

struct Dialogs<'a>(&'a Desktop, &'a WebviewWindow);
impl Files for Dialogs<'_> {
    fn open(&mut self, extensions: &[&str]) -> Option<PathBuf> {
        FileDialog::new().set_parent(self.1).set_title("Open audio or a Wavecut session")
            .add_filter("Audio and sessions", extensions).pick_file()
    }
    fn open_tracks(&mut self, extensions: &[&str]) -> Vec<PathBuf> {
        FileDialog::new().set_parent(self.1).set_title("Add audio tracks or open a project")
            .add_filter("Audio and projects", extensions).pick_files().unwrap_or_default()
    }
    fn take_tracks(&mut self, id: u32) -> Vec<PathBuf> {
        let Ok(mut grants) = self.0.grants.lock() else { return vec![]; };
        if grants.drop.as_ref().map(|d| d.0) != Some(id) { return vec![]; }
        grants.drop.take().map(|(_, paths)| paths).unwrap_or_default()
    }
    fn save(&mut self, name: &str, extension: &str) -> Option<PathBuf> {
        FileDialog::new().set_parent(self.1).set_file_name(name)
            .add_filter(extension.to_uppercase(), &[extension]).save_file()
    }
    fn take_grant(&mut self, drop_id: Option<u32>) -> Option<PathBuf> {
        let mut grants = self.0.grants.lock().ok()?;
        match drop_id {
            None => grants.startup.take(),
            Some(id) if grants.drop.as_ref()?.0 == id && grants.drop.as_ref()?.1.len() == 1 => grants.drop.take()?.1.pop(),
            _ => None,
        }
    }
}

fn local(url: &tauri::Url) -> bool {
    let origin = if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" };
    matches!(url.as_str().strip_prefix(origin), Some("" | "index.html"))
}

fn describe(e: AudioError) -> &'static str {
    use AudioError::*;
    match e {
        Cancelled => "Cancelled",
        Range | MissingClip | Overflow => "Audio selection is no longer available.",
        InvalidPcm | NonFinite => "Invalid audio samples.",
        Empty => "The audio is empty.",
        Limit | Allocation => "Audio exceeds the available workspace or request limit.",
        Io => "Check the selected file, permissions, free disk space and local runtime.",
        Session => "Invalid Wavecut session or selection.",
        InvalidEffect => "Check the effect or export settings.",
        Silent => "The selection contains only silence.",
        Unsupported => "Unsupported format or missing or modified desktop runtime.",
        Processing => "Could not process this audio. Check the file and settings.",
        Timeout => "Audio processing timed out.",
    }
}

const BUSY: &str = "An operation is already in progress.";
const CLOSED: &str = "The editor is unavailable.";

#[tauri::command]
async fn wavecut_request(
    window: WebviewWindow, state: tauri::State<'_, Arc<Desktop>>, message: String,
) -> Result<Value, String> {
    if window.label() != "main" || !local(&window.url().map_err(|_| CLOSED)?) {
        return Err(CLOSED.into());
    }
    let (seq, op) = Op::parse(&message)?;
    #[cfg(feature = "native-smoke")]
    if let Ok(value) = serde_json::from_str::<Value>(&message) {
        println!("UI {seq:?} {}", value["op"]);
    }
    let state = Arc::clone(state.inner());
    match op {
        Op::Cancel {} => {
            if let Some(ct) = state.active.lock().map_err(|_| CLOSED)?.as_ref() {
                ct.cancel();
            }
            return Ok(Value::Null);
        }
        Op::State { name, data } => {
            let dirty = matches!(data, Status::Dirty);
            state.dirty.store(dirty, Ordering::Release);
            let name: String = name.unwrap_or_default().chars().filter(|c| !c.is_control()).take(160).collect();
            #[cfg(feature = "native-smoke")]
            if name.starts_with("WAVECUT-TEST-") {
                println!("{name}");
                if name == "WAVECUT-TEST-PASS" {
                    window.close().map_err(|_| CLOSED)?;
                } else {
                    window.app_handle().exit(1);
                }
                return Ok(Value::Null);
            }
            let title = if name.is_empty() { "Wavecut".into() } else { format!("{name}  —  Wavecut") };
            window.set_title(&format!("{}{title}", if dirty { "* " } else { "" })).map_err(|_| CLOSED)?;
            return Ok(Value::Null);
        }
        Op::Ready {} => {
            let open = state.grants.lock().map_err(|_| CLOSED)?.startup.is_some();
            return Ok(json!({"seq":seq,"result":open}));
        }
        Op::UpdateInfo {} => return Ok(json!({"seq":seq,"result":{"version":env!("CARGO_PKG_VERSION")}})),
        _ => {}
    }
    let job = op.job();
    let ct = Arc::new(CancelToken::default());
    if job {
        let mut active = state.active.lock().map_err(|_| CLOSED)?;
        if active.is_some() { return Err(BUSY.into()); }
        *active = Some(ct.clone());
    }
    let worker = state.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut guard = worker.editor.lock().map_err(|_| CLOSED)?;
        let editor = guard.as_mut().ok_or(CLOSED)?;
        let progress = |pct: u8| {
            if let Some(id) = seq {
                // Only bounded integers are sent to the local webview.
                let _ = window.eval(format!("WavecutDesktop.progress({id},{pct})"));
            }
        };
        let result = editor.execute(op, &mut Dialogs(&worker, &window), &ct, progress);
        worker.recording.store(editor.recording(), Ordering::Release);
        result.map_err(describe)
    }).await;
    if job { state.active.lock().map_err(|_| CLOSED)?.take(); }
    match result.map_err(|_| CLOSED)? {
        Ok(result) => Ok(json!({"seq":seq,"result":result})),
        Err(error) if seq.is_some() => Ok(json!({"seq":seq,"error":error})),
        Err(error) => Err(error.into()),
    }
}

impl Desktop {
    fn can_close(&self) -> bool {
        if let Ok(active) = self.active.lock() {
            if let Some(ct) = active.as_ref() {
                ct.cancel();
                return false;
            }
        }
        // Background read-only waveform jobs must not eat a close request.
        let recording = self.recording.load(Ordering::Acquire);
        if !recording && !self.dirty.load(Ordering::Acquire) { return true; }
        let message = if recording { "Discard the recording and unsaved changes?" }
                      else { "Close Wavecut without saving your changes?" };
        let discard = MessageDialog::new().set_title("Wavecut").set_level(MessageLevel::Warning)
            .set_description(message).set_buttons(MessageButtons::YesNo).show() == MessageDialogResult::Yes;
        if discard {
            self.dirty.store(false, Ordering::Release);
            self.recording.store(false, Ordering::Release);
        }
        discard
    }
}

fn runtime_directory() -> std::io::Result<PathBuf> {
    let bin = std::env::current_exe()?;
    let folder = bin.parent().ok_or(std::io::ErrorKind::NotFound)?;
    #[cfg(target_os="macos")]
    if folder.ends_with("Contents/MacOS") {
        return Ok(folder.parent().unwrap().join("Resources/runtime"));
    }
    Ok(folder.join("runtime"))
}

fn verify_runtime() -> Result<(), AudioError> {
    use wavecut_desktop::runtime;
    let runtime = runtime_directory().map_err(|_| AudioError::Io)?;
    let _voice = runtime::Voice::open(&runtime)?;
    let ff = runtime::ffmpeg(&runtime)?;
    let ok = std::process::Command::new(ff).args(["-hide_banner","-version"])
        .output().map_err(|_| AudioError::Io)?.status.success();
    if ok { Ok(()) } else { Err(AudioError::Processing) }
}

pub fn run() {
    if std::env::args_os().nth(1).is_some_and(|s| s == "--verify-runtime") {
        std::process::exit(if verify_runtime().is_ok() {0} else {1});
    }
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![wavecut_request])
        .setup(|app| {
            let cache = app.path().app_cache_dir()?;
            std::fs::create_dir_all(&cache)?;
            let runtime = runtime_directory()?;
            let editor = Editor::new(&cache, runtime).map_err(describe)?;
            let startup = std::env::args_os().nth(1).map(PathBuf::from).filter(|p| p.is_absolute());
            let state = Arc::new(Desktop {
                editor: Mutex::new(Some(editor)), active: Mutex::default(),
                grants: Mutex::new(Grants { startup, ..Default::default() }),
                dirty: AtomicBool::new(false), recording: AtomicBool::new(false),
            });
            app.manage(state.clone());
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Wavecut").inner_size(1360., 860.).min_inner_size(900., 625.)
                .center().devtools(false)
                .on_navigation(local)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_permission_request(|_, kind| match kind {
                    PermissionKind::Microphone | PermissionKind::Autoplay => PermissionResponse::Default,
                    _ => PermissionResponse::Deny,
                });
            #[cfg(feature = "native-smoke")]
            let builder = builder.on_page_load(|window, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                    let _ = window.eval(include_str!("../smoke.js"));
                }
            });
            let window = builder.build()?;
            let target = window.clone();
            window.on_webview_event(move |event| {
                if let WebviewEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                    if paths.is_empty() || paths.len() > 64 { return; }
                    let Ok(mut grants) = state.grants.lock() else { return; };
                    let Some(id) = grants.counter.checked_add(1) else { return; };
                    grants.counter = id;
                    grants.drop = Some((id, paths.clone()));
                    drop(grants);
                    let count = paths.len();
                    let _ = target.eval(format!("WavecutDesktop.drop({id},{count})"));
                }
            });
            Ok(())
        })
        .on_window_event(|win, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if !win.state::<Arc<Desktop>>().can_close() { api.prevent_close(); }
            }
        })
        .build(tauri::generate_context!()).expect("Failed to initialize Wavecut");
    app.run(|app, event| match event {
        RunEvent::ExitRequested { api, code: None, .. } => {
            if !app.state::<Arc<Desktop>>().can_close() { api.prevent_exit(); }
        }
        RunEvent::Exit => {
            if let Ok(mut guard) = app.state::<Arc<Desktop>>().editor.lock() { guard.take(); }
        }
        _ => {}
    });
}
