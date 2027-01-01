//! Updates: a packaged build is told, in the configuration its build stamps into the shell,
//! which feed names the build that replaces it and which key that build must be signed with.
//!
//! The app's page shows when a newer build exists and installs it when the person asks. It
//! reaches this module through two commands, which the shell grants to the address it opened
//! and to no other: they are the only commands web content may call. The macOS menu asks the
//! same question with the system's own dialogs, which work even when a build's page does not.
//! Nothing is installed unless the person asks, and nothing in a copy this process may not replace.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde_json::{json, Value};
use tauri::ipc::{CapabilityBuilder, Channel};
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Manager, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::WINDOW;

/// The name the updater's settings carry in the shell's configuration.
const SETTINGS: &str = "updater";
/// Where Nix keeps what it installed: read-only, and replaced by Nix alone.
const NIX_STORE: &str = "/nix/store/";
/// What the person is told when the copy that found an update is one Nix owns.
const OWNED_BY_NIX: &str = "This copy was installed by Nix, which also updates it.";

/// What a second install is told while one runs.
const BUSY: &str = "An update is already being installed.";

/// Held while a build is being installed. The page and the menu both install, and two at once
/// would replace the same files while one of them restarts the app.
static INSTALLING: AtomicBool = AtomicBool::new(false);

/// What the shell remembers about updates across the page's reloads.
#[derive(Default)]
pub struct Found(Mutex<Last>);

#[derive(Default)]
struct Last {
    /// The build the feed last named, kept so that what the person installs is what they were
    /// shown. It stays here when an install fails, so the person can try the same build again.
    update: Option<Update>,
    /// Why the last attempt to install failed. Stopping the core takes the page's connection
    /// with it, so the next check says it.
    failed: Option<Failed>,
}

struct Failed {
    version: String,
    why: String,
}

impl Found {
    fn last(&self) -> MutexGuard<'_, Last> {
        self.0.lock().unwrap_or_else(|poison| poison.into_inner())
    }
}

/// The right to do something only one caller may do at a time. Dropping it lets the next one in,
/// so a caller that fails cannot forget to.
struct Turn(&'static AtomicBool);

impl Turn {
    /// Takes the turn, or nothing when another caller has it. The turn is built only when it was
    /// free: one built and thrown away would be dropped, and so free the other caller's.
    fn take(taken: &'static AtomicBool) -> Option<Self> {
        (!taken.swap(true, Ordering::SeqCst)).then(|| Self(taken))
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// How much of a download has arrived. It arrives in far more pieces than there are percents, and
/// everyone who hears of one redraws, so only a new percent is worth saying.
#[derive(Default)]
struct Progress {
    received: u64,
    said: Option<u64>,
}

impl Progress {
    /// Counts a piece, and answers with the percent when it is not the one said last. A download
    /// that does not report its size has no percent.
    fn add(&mut self, piece: usize, total: Option<u64>) -> Option<u64> {
        self.received += piece as u64;
        let percent = self.received.saturating_mul(100) / total?.max(1);
        (self.said.replace(percent) != Some(percent)).then_some(percent)
    }
}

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
    let update = newer(&app).await.map_err(|error| {
        // The page shows nothing when a check fails, so this is the only trace of a broken feed.
        eprintln!("ducc: update: {error}");
        said(error)
    })?;
    let mut last = found.last();
    let shown = update.as_ref().map(|update| {
        let failed = last.failed.as_ref().filter(|failed| failed.version == update.version);
        json!({
            "version": update.version,
            "current": update.current_version,
            "notes": update.body.as_deref().unwrap_or_default(),
            "blocked": managed().then_some(OWNED_BY_NIX),
            "failure": failed.map(|failed| &failed.why),
        })
    });
    last.update = update;
    Ok(shown)
}

/// Installs the build the last check found and starts it. `progress` hears how much of it has
/// arrived, in percent.
#[tauri::command]
pub async fn update_install(app: AppHandle, found: State<'_, Found>, progress: Channel<u64>) -> Result<(), String> {
    if managed() {
        return Err(OWNED_BY_NIX.to_string());
    }
    let update = found.last().update.clone();
    let Some(update) = update else {
        return Err("No newer build was found. Check again.".to_string());
    };
    install(&app, &update, |percent| {
        let _ = progress.send(percent);
    })
    .await
}

/// Asks the feed for the build that replaces this one.
async fn newer(app: &AppHandle) -> tauri_plugin_updater::Result<Option<Update>> {
    app.updater()?.check().await
}

/// Downloads `update`, stops everything that runs from this build, replaces it and starts it, so
/// it returns only when that failed. The order interrupts nothing until the new build is here and
/// verified, and a failure after the core was stopped starts it again. The turn is kept until this
/// process ends, so nothing else installs during the restart.
async fn install(app: &AppHandle, update: &Update, heard: impl Fn(u64)) -> Result<(), String> {
    let Some(_turn) = Turn::take(&INSTALLING) else {
        return Err(BUSY.to_string());
    };
    app.state::<Found>().last().failed = None;
    let failed = |why: String| {
        eprintln!("ducc: update: {why}");
        app.state::<Found>().last().failed = Some(Failed { version: update.version.clone(), why: why.clone() });
        why
    };
    let bytes = download(app, update, heard).await.map_err(&failed)?;
    // On Windows the installer ends this process inside `install`, and cannot overwrite a core
    // that is still running.
    let stopping = app.clone();
    let retired = tauri::async_runtime::spawn_blocking(move || crate::retire(&stopping))
        .await
        .unwrap_or_else(|error| Err(error.to_string()));
    if let Err(why) = retired.and_then(|()| update.install(bytes).map_err(said)) {
        // Recorded before the core is back, so the page it serves can already ask.
        let why = failed(why);
        crate::start(app);
        return Err(why);
    }
    app.restart()
}

/// The new build's bytes, their signature checked. It says how far the download is to `heard` and
/// to the system, which shows it on the Dock icon or the taskbar.
async fn download(app: &AppHandle, update: &Update, heard: impl Fn(u64)) -> Result<Vec<u8>, String> {
    let mut progress = Progress::default();
    let downloaded = update
        .download(
            |piece, total| {
                if let Some(percent) = progress.add(piece, total) {
                    bar(app, Some(percent));
                    heard(percent);
                }
            },
            || {},
        )
        .await;
    bar(app, None);
    downloaded.map_err(said)
}

/// A copy this process cannot replace, because the folder it runs from is another program's.
fn managed() -> bool {
    std::env::current_exe().is_ok_and(|program| program.starts_with(NIX_STORE))
}

/// What the updater said, as a person reads it on the update card. It prints a network failure
/// wrapped in backticks, which mean nothing there.
fn said(error: tauri_plugin_updater::Error) -> String {
    match error {
        tauri_plugin_updater::Error::Network(text) => text,
        other => other.to_string(),
    }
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
    use std::sync::atomic::AtomicBool;
    use std::thread;

    use tauri::AppHandle;
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    use tauri_plugin_updater::Update;

    use super::{install, managed, newer, said, Turn, OWNED_BY_NIX};

    /// How many lines of a build's notes a dialog shows. The page shows them all.
    const NOTE_LINES: usize = 8;

    /// One question at a time: a second would open a second dialog over the first.
    static ASKING: AtomicBool = AtomicBool::new(false);

    /// Asks the feed for the person who chose the menu item, and answers with the system's dialogs.
    pub fn ask(app: &AppHandle) {
        let Some(turn) = Turn::take(&ASKING) else {
            return;
        };
        let app = app.clone();
        thread::spawn(move || {
            let _turn = turn;
            if let Err(error) = offer(&app) {
                eprintln!("ducc: update: {error}");
                tell(&app, MessageDialogKind::Warning, "Could not update DUCCS", &error);
            }
        });
    }

    /// Finds the build that replaces this one, asks, and on a yes installs it and starts it.
    fn offer(app: &AppHandle) -> Result<(), String> {
        let Some(update) = tauri::async_runtime::block_on(newer(app)).map_err(said)? else {
            let version = app.package_info().version.to_string();
            tell(app, MessageDialogKind::Info, "DUCCS is up to date", &format!("{version} is the newest build."));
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
        tauri::async_runtime::block_on(install(app, &update, |_| {}))
    }

    /// What a dialog says: the build found, the one running, and the first lines of its notes.
    fn summary(update: &Update) -> String {
        let mut text = format!("DUCCS {} is available. You have {}.", update.version, update.current_version);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_network_failure_is_said_without_the_updaters_backticks() {
        let failure = tauri_plugin_updater::Error::Network("Download request failed with status: 404 Not Found".into());
        assert_eq!(said(failure), "Download request failed with status: 404 Not Found");
        assert_eq!(said(tauri_plugin_updater::Error::EmptyEndpoints), "Updater does not have any endpoints set.");
    }

    #[test]
    fn a_turn_is_refused_while_another_has_it_and_free_once_that_one_ends() {
        static TAKEN: AtomicBool = AtomicBool::new(false);
        let first = Turn::take(&TAKEN).expect("nobody has the turn yet");
        assert!(Turn::take(&TAKEN).is_none());
        // A refused caller must not free the turn of the one that has it.
        assert!(Turn::take(&TAKEN).is_none());
        drop(first);
        assert!(Turn::take(&TAKEN).is_some());
    }

    #[test]
    fn a_percent_is_said_once_however_many_pieces_it_takes() {
        let mut progress = Progress::default();
        let said: Vec<u64> = (0..1000).filter_map(|_| progress.add(1, Some(1000))).collect();
        assert_eq!(said, (0..=100).collect::<Vec<u64>>());
    }

    #[test]
    fn a_download_of_unknown_size_has_no_percent() {
        let mut progress = Progress::default();
        assert_eq!(progress.add(10, None), None);
        assert_eq!(progress.add(10, None), None);
    }
}
