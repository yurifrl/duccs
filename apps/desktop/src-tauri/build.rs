// Release packaging passes only the verified core generation as a resource.
//
// Naming the app's commands makes them subject to the capability files: none reaches web
// content unless a capability grants it, and src/update.rs grants these two to one address.
fn main() {
    let commands = tauri_build::AppManifest::new().commands(&["update_check", "update_install"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("the shell's build script failed");
}
