fn main() {
    #[cfg(target_os = "macos")]
    {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/native");
        println!("cargo:rerun-if-changed=target/native/librubberband.a");
        println!("cargo:rustc-link-search=native={}", dir.display());
        println!("cargo:rerun-if-changed=target/native/librnnoise.a");
        println!("cargo:rustc-link-lib=static=rnnoise");
        println!("cargo:rustc-link-lib=static=rubberband");
        println!("cargo:rustc-link-lib=framework=Accelerate");
        println!("cargo:rustc-link-lib=c++");
    }
    #[cfg(any(windows, target_os = "macos"))]
    {
        let app = tauri_build::AppManifest::new().commands(&["wavecut_request"]);
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app))
            .expect("Tauri configuration or permission error");
    }
}
