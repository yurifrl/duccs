/// The core bundle `scripts/build-core.ts` writes — the compiled sidecar, the
/// web build and the plugins — is a resource of this crate, so the folder has
/// to exist before Tauri reads the config. A fresh checkout has none and a
/// development run compiles nothing, so the folder is made here (§Stage 10).
fn main() {
    let core = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("core");
    let _ = std::fs::create_dir_all(&core);
    tauri_build::build()
}
