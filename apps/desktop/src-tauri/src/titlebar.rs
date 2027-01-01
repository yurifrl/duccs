//! macOS only: the window has no title bar of its own. The window buttons lie over the page, whose
//! header shares their line and is what the window is dragged and zoomed by. The page stays a plain
//! web page: the shell tells it how much room the buttons take (`--window-controls-inset`, which is
//! unset in a browser and 0 in full screen) and marks its header for Tauri to drag.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::ipc::CapabilityBuilder;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, LogicalPosition, Manager, Runtime, TitleBarStyle, Url, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::WINDOW;

const SCRIPT: &str = include_str!("titlebar.js");

/// Where the close button goes, chosen to centre the buttons on the 44px header.
const BUTTONS: LogicalPosition<f64> = LogicalPosition::new(14.0, 22.0);
/// From the window's left edge past the last button, placed as above: 14px plus three 14px buttons
/// at the 23px spacing of macOS 26 and later (20px before it).
const INSET: u16 = 74;

/// Builds the window with its title bar laid over the page, and keeps the page told about it.
pub fn open<R: Runtime, M: Manager<R>>(
    app: &AppHandle,
    window: WebviewWindowBuilder<'_, R, M>,
) -> tauri::Result<()> {
    let window = window
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(BUTTONS)
        .initialization_script(inset(INSET))
        .initialization_script(SCRIPT)
        // A page loaded while in full screen starts with the windowed inset.
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished && window.is_fullscreen().unwrap_or(false) {
                let _ = window.eval(inset(0));
            }
        })
        .build()?;
    follow(&window);
    admit(app, None);
    Ok(())
}

/// Entering and leaving full screen both resize the window; the page is told only of a change.
fn follow<R: Runtime>(window: &WebviewWindow<R>) {
    let followed = window.clone();
    let was_full = AtomicBool::new(false);
    window.on_window_event(move |event| {
        if !matches!(event, WindowEvent::Resized(_)) {
            return;
        }
        let Ok(full) = followed.is_fullscreen() else {
            return;
        };
        if was_full.swap(full, Ordering::Relaxed) != full {
            // Full screen hides the buttons, so they take no room.
            let _ = followed.eval(inset(if full { 0 } else { INSET }));
        }
    });
}

/// The one thing the page is told: how many pixels at its top left the buttons take.
fn inset(width: u16) -> String {
    format!("document.documentElement.style.setProperty('--window-controls-inset', '{width}px')")
}

/// Lets a page drag and zoom the window, which are the only two commands Tauri's drag script calls:
/// the shell's own loading page for `None`, and the core's address once it is printed. A published
/// page answers on another port, so it is another origin and is granted nothing.
pub fn admit(app: &AppHandle, core: Option<&Url>) {
    let origin = core.map(|url| url.origin().ascii_serialization());
    let name = origin.as_deref().unwrap_or("shell");
    let mut capability = CapabilityBuilder::new(format!("title bar {name}"))
        .window(WINDOW)
        .permission("core:window:allow-start-dragging")
        .permission("core:window:allow-internal-toggle-maximize");
    if let Some(origin) = &origin {
        capability = capability.local(false).remote(format!("{origin}/*"));
    }
    if let Err(error) = app.add_capability(capability) {
        eprintln!("ducc: the window cannot be dragged by its header: {error}");
    }
}
