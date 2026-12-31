//! Updates: a packaged build is told, in the configuration its build stamps into the shell,
//! which feed names the build that replaces it and which key that build must be signed with.
//!
//! The app's page shows when a newer build exists and installs it when the person asks. It
//! reaches this module through two commands, which the shell grants to the address it opened
//! and to no other: they are the only commands web content may call. The macOS menu asks the
//! same question with the system's own dialogs, which work even when a build's page does not.
//! Nothing is installed unless the person asks, and nothing in a copy this process may not replace.

use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::ipc::{CapabilityBuilder, Channel};
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Manager, State, Url};
use tauri_plugin_updater::{Update, Updater, UpdaterExt};

use crate::WINDOW;

/// The name the updater's settings carry in the shell's configuration.
const SETTINGS: &str = "updater";
/// Where Nix keeps what it installed: read-only, and replaced by Nix alone.
const NIX_STORE: &str = "/nix/store/";
/// What the person is told when the copy that found an update is one Nix owns.
const OWNED_BY_NIX: &str = "This copy was installed by Nix, which also updates it.";

/// The build the feed last named, kept so that what the person installs is what they were shown.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

/// Whether this build follows a feed. A checkout and a debug build were stamped with none.
pub fn follows(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key(SETTINGS)
}

/// Loads the updater in a build that follows a feed.
pub fn start(app: &AppHandle) -> tauri::Result<()> {
    if !follows(app) {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    app.plugin(tauri_plugin_dialog::init())?;
    app.plugin(tauri_plugin_updater::Builder::new().build())?;
    Ok(())
}

/// Lets the page at `url` call the two commands below. The shell calls this for the address
/// the core printed, as it sends the window there. A page a duck published answers on another
/// port, so it is another origin and is granted nothing.
pub fn admit(app: &AppHandle, url: &Url) {
    if !follows(app) {
        return;
    }
    let origin = url.origin().ascii_serialization();
    let capability = CapabilityBuilder::new(format!("update {origin}"))
        .remote(format!("{origin}/*"))
        .window(WINDOW)
        .permission("allow-update-check")
        .permission("allow-update-install");
    if let Err(error) = app.add_capability(capability) {
        eprintln!("ducc: update: the page cannot ask for updates: {error}");
    }
}

/// The build that replaces this one, as the page shows it, or nothing when this is the newest.
#[tauri::command]
pub async fn update_check(app: AppHandle, found: State<'_, Found>) -> Result<Option<Value>, String> {
    if !follows(&app) {
        return Ok(None);
    }
    let update = updater(&app).map_err(said)?.check().await.map_err(said)?;
    let shown = update.as_ref().map(|update| {
        json!({
            "version": update.version,
            "current": update.current_version,
            "notes": update.body.as_deref().unwrap_or_default(),
            "blocked": managed().then_some(OWNED_BY_NIX),
        })
    });
    *found.0.lock().unwrap_or_else(|poison| poison.into_inner()) = update;
    Ok(shown)
}

/// Installs the build the last check found and starts it. `progress` hears how much of it has
/// arrived, in percent.
#[tauri::command]
pub async fn update_install(app: AppHandle, found: State<'_, Found>, progress: Channel<u64>) -> Result<(), String> {
    if managed() {
        return Err(OWNED_BY_NIX.to_string());
    }
    let update = found.0.lock().unwrap_or_else(|poison| poison.into_inner()).take();
    let Some(update) = update else {
        return Err("No newer build was found. Check again.".to_string());
    };
    install(&app, &update, |percent| {
        let _ = progress.send(percent);
    })
    .await
    .map_err(said)?;
    crate::stop(&app);
    app.restart()
}

/// On Windows the installer ends this process itself, so the core is stopped on its way out.
fn updater(app: &AppHandle) -> tauri_plugin_updater::Result<Updater> {
    let stopping = app.clone();
    app.updater_builder().on_before_exit(move || crate::stop(&stopping)).build()
}

/// Downloads and installs `update`, saying how far the download is to `heard` and to the system,
/// which shows it on the Dock icon or the taskbar.
async fn install(app: &AppHandle, update: &Update, heard: impl Fn(u64)) -> tauri_plugin_updater::Result<()> {
    let mut received = 0u64;
    let installed = update
        .download_and_install(
            |chunk, total| {
                received += chunk as u64;
                if let Some(total) = total {
                    let percent = received.saturating_mul(100) / total.max(1);
                    bar(app, Some(percent));
                    heard(percent);
                }
            },
            || {},
        )
        .await;
    bar(app, None);
    installed
}

/// A copy this process cannot replace, because the folder it runs from is another program's.
fn managed() -> bool {
    std::env::current_exe().is_ok_and(|program| program.starts_with(NIX_STORE))
}

fn said(error: tauri_plugin_updater::Error) -> String {
    error.to_string()
}

fn bar(app: &AppHandle, percent: Option<u64>) {
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    let _ = window.set_progress_bar(ProgressBarState {
        status: Some(if percent.is_some() { ProgressBarStatus::Normal } else { ProgressBarStatus::None }),
        progress: percent,
    });
}

/// The menu's way to the same update. Only macOS has the menu, so only macOS builds this.
#[cfg(target_os = "macos")]
mod menu {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;

    use tauri::AppHandle;
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    use tauri_plugin_updater::Update;

    use super::{install, managed, updater, OWNED_BY_NIX};

    /// How many lines of a build's notes a dialog shows. The page shows them all.
    const NOTE_LINES: usize = 8;

    /// One question at a time: a second would open a second dialog over the first.
    static ASKING: AtomicBool = AtomicBool::new(false);

    /// Asks the feed for the person who chose the menu item, and answers with the system's dialogs.
    pub fn ask(app: &AppHandle) {
        if ASKING.swap(true, Ordering::SeqCst) {
            return;
        }
        let app = app.clone();
        thread::spawn(move || {
            if let Err(error) = offer(&app) {
                eprintln!("ducc: update: {error}");
                tell(&app, MessageDialogKind::Warning, "Could not check for updates", &error.to_string());
            }
            ASKING.store(false, Ordering::SeqCst);
        });
    }

    /// Finds the build that replaces this one, asks, and on a yes installs it and starts it.
    fn offer(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
        let Some(update) = tauri::async_runtime::block_on(updater(app)?.check())? else {
            let version = app.package_info().version.to_string();
            tell(app, MessageDialogKind::Info, "DUCC is up to date", &format!("{version} is the newest build."));
            return Ok(());
        };
        if managed() {
            let text = format!("{}\n\n{OWNED_BY_NIX}", summary(&update));
            tell(app, MessageDialogKind::Info, "Update available", &text);
            return Ok(());
        }
        let accepted = app
            .dialog()
            .message(summary(&update))
            .title("Update available")
            .kind(MessageDialogKind::Info)
            .buttons(MessageDialogButtons::OkCancelCustom("Update and Restart".into(), "Later".into()))
            .blocking_show();
        if !accepted {
            return Ok(());
        }
        tauri::async_runtime::block_on(install(app, &update, |_| {}))?;
        crate::stop(app);
        app.restart()
    }

    /// What a dialog says: the build found, the one running, and the first lines of its notes.
    fn summary(update: &Update) -> String {
        let mut text = format!("DUCC {} is available. You have {}.", update.version, update.current_version);
        let notes: Vec<&str> = update
            .body
            .as_deref()
            .unwrap_or_default()
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .collect();
        if !notes.is_empty() {
            text.push_str("\n\n");
            text.push_str(&notes.iter().take(NOTE_LINES).copied().collect::<Vec<_>>().join("\n"));
            if notes.len() > NOTE_LINES {
                text.push_str(&format!("\n… and {} more lines", notes.len() - NOTE_LINES));
            }
        }
        text
    }

    fn tell(app: &AppHandle, kind: MessageDialogKind, title: &str, text: &str) {
        app.dialog().message(text).title(title).kind(kind).blocking_show();
    }
}

#[cfg(target_os = "macos")]
pub use menu::ask;
