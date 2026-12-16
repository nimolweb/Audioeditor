//! Native editor request handling. The trusted desktop shell owns file selection.
pub mod effects;
#[cfg(any(windows, target_os = "macos"))]
pub mod runtime;
