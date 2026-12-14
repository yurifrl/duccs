#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = std::env::var("DUCK_STATE").unwrap_or_default();
    let capture = std::env::var("DUCK_CAPTURE").as_deref() == Ok("1");
    let escaped = state.replace('\\', "\\\\").replace('"', "\\\"");
    let init = format!("window.__DUCK_STATE = \"{escaped}\";");

    tauri::Builder::default()
        .setup(move |app| {
            let mut w = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("duck — inbox")
            .inner_size(1280.0, 853.0)
            .background_color(tauri::window::Color(0xf6, 0xf3, 0xed, 0xff))
            .initialization_script(&init);
            if capture {
                w = w.decorations(false).position(0.0, 0.0).resizable(false);
            }
            w.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
