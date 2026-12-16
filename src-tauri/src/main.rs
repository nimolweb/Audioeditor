#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(any(windows, target_os = "macos"))]
mod shell;

#[cfg(any(windows, target_os = "macos"))]
fn main() {
    shell::run();
}

#[cfg(not(any(windows, target_os = "macos")))]
fn main() {
    eprintln!("Wavecut desktop currently targets Windows x64 and macOS.");
}
