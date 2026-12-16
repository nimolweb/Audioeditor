fn main() {
    #[cfg(target_os = "macos")]
    {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/rubberband");
        println!("cargo:rerun-if-changed=target/rubberband/librubberband.a");
        println!("cargo:rustc-link-search=native={}", dir.display());
        println!("cargo:rustc-link-lib=static=rubberband");
        println!("cargo:rustc-link-lib=framework=Accelerate");
        println!("cargo:rustc-link-lib=c++");
    }
}
