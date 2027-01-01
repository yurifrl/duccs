//! The desktop shell (§11): one window, one core, and the one line that joins
//! them. The shell starts the core, waits for the address the core prints, and
//! sends the window there. The token the address carries
//! lives in this process's memory only: it is never written to a file, never
//! passed to the core on its command line, and never logged (§11, Stage 10).

use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::Child;
#[cfg(unix)]
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

mod links;
mod shell;
#[cfg(target_os = "macos")]
mod titlebar;
mod update;
use shell::{core_command, launch_of, stop_command, CoreSource, Launch};

/// The one window, named in the capability file.
const WINDOW: &str = "main";
/// The file inside the shell's own resources that shows while the core starts.
const LOCAL_PAGE: &str = "index.html";
/// The folder beside the shell that holds the compiled core, the web build and
/// the bundled plugins; `scripts/build-core.ts` fills it, and Tauri copies it
/// into the bundle's resources.
const CORE_BUNDLE: &str = "core";
/// Where a Linux package keeps that folder instead, below the prefix whose `bin` holds the
/// shell. Tauri puts resources under `lib` there, and the tool that builds an AppImage
/// rewrites every program it finds under `lib`, which the compiled core does not survive.
/// It leaves `share` alone. `scripts/build-core.ts` names the same place (LINUX_CORE).
#[cfg(target_os = "linux")]
const CORE_SHARE: &str = "share/ducc";
/// What the compiled core's file name starts with: Tauri's sidecar convention,
/// `duck-core-<target triple>` (§Stage 10). `scripts/build-core.ts` writes it.
const CORE_PREFIX: &str = "duck-core-";
/// How many of the core's last error lines a refused start shows.
const TAIL: usize = 8;
/// How long the core gets to stop before it is killed.
#[cfg(unix)]
const STOP_GRACE: Duration = Duration::from_secs(3);
/// How long the shared core gets to end before a build replaces it. The core's own wait is
/// shorter, so what it says is heard before this gives up on it.
const RETIRE_LIMIT: Duration = Duration::from_secs(20);
/// The menu item that asks the feed for a newer build.
#[cfg(target_os = "macos")]
const CHECK_FOR_UPDATES: &str = "check-for-updates";

/// The core the shell started, and the generation that names that start. A
/// start that has been replaced compares its generation and says nothing.
#[derive(Default)]
struct Inner {
    generation: u64,
    child: Option<Child>,
}

#[derive(Default)]
struct State {
    inner: Mutex<Inner>,
}

fn inner(state: &State) -> MutexGuard<'_, Inner> {
    state.inner.lock().unwrap_or_else(|poison| poison.into_inner())
}

/// The word that asks which build this is, on every program DUCCS ships.
const VERSION_FLAG: &str = "--version";

/// Whether the arguments the shell was started with ask which build it is.
fn asks_version(arguments: impl IntoIterator<Item = String>) -> bool {
    arguments.into_iter().any(|argument| argument == VERSION_FLAG)
}

pub fn run() {
    let context = tauri::generate_context!();
    // Answered before a window or a core exists, so a script or a package manager can ask which
    // build it has without starting the app.
    if asks_version(std::env::args().skip(1)) {
        let package = context.package_info();
        println!("{} {}", package.name, package.version);
        return;
    }
    tauri::Builder::default()
        .manage(State::default())
        .manage(update::Found::default())
        .invoke_handler(tauri::generate_handler![update::update_check, update::update_install])
        .setup(|app| {
            #[cfg(unix)]
            watch_signals(app.handle());
            #[cfg(target_os = "macos")]
            build_menu(app)?;
            let window = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(LOCAL_PAGE.into()))
                .title("DUCCS")
                .inner_size(1180.0, 800.0)
                .min_inner_size(360.0, 520.0)
                .on_new_window(links::new_window);
            #[cfg(target_os = "macos")]
            titlebar::open(app.handle(), window)?;
            #[cfg(not(target_os = "macos"))]
            window.build()?;
            let handle = app.handle().clone();
            start(&handle);
            update::start(&handle)?;
            Ok(())
        })
        .build(context)
        .expect("ducc did not start")
        .run(|app, event| {
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
                stop(app);
            }
        });
}

/// The app menu macOS wants. Nothing else — the app's own interface is the rest
/// of it, and there is no file to open: the data folder is the core's own.
/// Elsewhere a menu is a bar inside the window, so there is none. A build that
/// follows a feed can be asked for a newer one here, where macOS apps keep that.
#[cfg(target_os = "macos")]
fn build_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    let about = PredefinedMenuItem::about(app, None, None)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = PredefinedMenuItem::quit(app, None)?;
    let duck = if update::follows(app.handle()) {
        let check = MenuItem::with_id(app, CHECK_FOR_UPDATES, "Check for Updates…", true, None::<&str>)?;
        Submenu::with_items(app, "DUCCS", true, &[&about, &check, &separator, &quit])?
    } else {
        Submenu::with_items(app, "DUCCS", true, &[&about, &separator, &quit])?
    };
    app.set_menu(Menu::with_items(app, &[&duck])?)?;
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == CHECK_FOR_UPDATES {
            update::ask(app);
        }
    });
    Ok(())
}

/// Starts the core, replacing the one before it (§1).
fn start(app: &AppHandle) {
    let generation = {
        let state = app.state::<State>();
        let mut inner = inner(&state);
        inner.generation += 1;
        inner.generation
    };
    stop_child(app);
    status(app, "starting the core");
    let source = source(app);
    let app = app.clone();
    thread::spawn(move || supervise(app, source, generation));
}

/// Stops the core the shell started, if one is still recorded.
fn stop_child(app: &AppHandle) {
    let state = app.state::<State>();
    let child = inner(&state).child.take();
    if let Some(mut child) = child {
        end(&mut child);
    }
}

/// Stops the core and keeps the record as it was: this runs on the way out, and
/// a second call on the way out finds nothing to stop.
fn stop(app: &AppHandle) {
    stop_child(app);
    let state = app.state::<State>();
    let mut inner = inner(&state);
    inner.generation += 1;
}

/// Stops everything that runs from this build: the launcher the shell started, then the shared
/// core, which cuts off every terminal chat and MCP session. An update does this before it
/// replaces the files they run from.
pub fn retire(app: &AppHandle) -> Result<(), String> {
    stop(app);
    let home = app.path().home_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut child = stop_command(&source(app), &home)
        .spawn()
        .map_err(|error| format!("the core could not be stopped: {error}"))?;
    let tail = Arc::new(Mutex::new(Vec::<String>::new()));
    let heard = child.stderr.take().map(|stderr| watch_errors(stderr, Arc::clone(&tail)));
    let deadline = Instant::now() + RETIRE_LIMIT;
    let status = loop {
        match child.try_wait() {
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            Ok(Some(status)) => break status,
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("the core did not stop in time".to_string());
            }
        }
    };
    if status.success() {
        return Ok(());
    }
    // The process has ended, so its last words are all in the pipe; read them before looking.
    if let Some(heard) = heard {
        let _ = heard.join();
    }
    let lines = tail.lock().unwrap_or_else(|poison| poison.into_inner());
    Err(lines
        .iter()
        .rev()
        .map(|line| line.trim())
        .find(|line| !line.is_empty())
        .map_or_else(|| "the core could not be stopped".to_string(), str::to_string))
}

/// Asks the core to stop, and kills it when it does not (§1: the core closes
/// its database and releases its lock on SIGTERM).
#[cfg(unix)]
fn end(child: &mut Child) {
    let pid = child.id() as libc::pid_t;
    // SAFETY: `pid` is this child's, and the process has not been reaped: the
    // wait below keeps it a child until it is gone.
    unsafe { libc::kill(pid, libc::SIGTERM) };
    let deadline = Instant::now() + STOP_GRACE;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return;
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(_) => return,
        }
    }
}

/// Windows has no signal to ask with. The process the shell started is the launcher, which
/// holds a connection to the shared core that owns the data. Ending it closes that connection,
/// and the shared core finishes its work and stops when its last connection is gone (§1).
#[cfg(not(unix))]
fn end(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

/// Where a signal's handler leaves a byte for the thread that turns it into the
/// same stop Quit asks for. A `kill` on the shell must not leave the core
/// running: it holds the data folder's lock, so the next launch would be refused
/// until the process was found by hand (§1, §11).
#[cfg(unix)]
static SIGNAL_WAKE: AtomicI32 = AtomicI32::new(-1);

/// The handler: async-signal-safe, so it does nothing but write one byte.
#[cfg(unix)]
extern "C" fn on_signal(_: libc::c_int) {
    let fd = SIGNAL_WAKE.load(Ordering::Relaxed);
    if fd >= 0 {
        let byte = 1u8;
        // SAFETY: the write end of a pipe this process opened and holds open.
        unsafe { libc::write(fd, (&raw const byte).cast(), 1) };
    }
}

/// Turns SIGTERM, SIGINT and SIGHUP into the quit path. The core is stopped on a
/// thread of its own, because a signal handler may not call into the app.
#[cfg(unix)]
fn watch_signals(app: &AppHandle) {
    let mut fds = [0i32; 2];
    // SAFETY: two descriptors onto a pipe this process owns from here on.
    if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
        return;
    }
    let (read, write) = (fds[0], fds[1]);
    SIGNAL_WAKE.store(write, Ordering::Relaxed);
    let handler = on_signal as extern "C" fn(libc::c_int);
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        // SAFETY: the handler only writes to the pipe above.
        unsafe { libc::signal(signal, handler as libc::sighandler_t) };
    }
    let app = app.clone();
    thread::spawn(move || {
        let mut byte = 0u8;
        // SAFETY: the read end of the pipe above, and the handler wrote one byte.
        let bytes = unsafe { libc::read(read, (&raw mut byte).cast(), 1) };
        if bytes == 1 {
            stop_child(&app);
            app.exit(0);
        }
    });
}

/// Runs the core, shows the app when it says where it is, and reports a start
/// that never got that far.
fn supervise(app: AppHandle, source: CoreSource, generation: u64) {
    let home = app.path().home_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut command = core_command(&source, &home);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => return fail(&app, generation, &format!("the core did not start: {error}")),
    };
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    {
        let state = app.state::<State>();
        let mut inner = inner(&state);
        if inner.generation != generation {
            let _ = child.kill();
            return;
        }
        inner.child = Some(child);
    }
    let tail = Arc::new(Mutex::new(Vec::<String>::new()));
    if let Some(stderr) = stderr {
        watch_errors(stderr, Arc::clone(&tail));
    }
    let Some(stdout) = stdout else {
        return fail(&app, generation, "the core's output was closed");
    };
    let mut launched = false;
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if !launched {
            if let Some(launch) = launch_of(&line) {
                launched = true;
                open(&app, generation, launch);
            }
        }
    }
    if !launched {
        fail(&app, generation, &tail_message(&tail));
    }
}

/// Sends the window to the address the core printed (§11).
fn open(app: &AppHandle, generation: u64, launch: Launch) {
    if generation_of(app) != generation {
        return;
    }
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    match Url::parse(&launch.url) {
        Ok(url) => {
            eprintln!("ducc: showing {}", launch.shown());
            update::admit(app, &url);
            #[cfg(target_os = "macos")]
            titlebar::admit(app, Some(&url));
            if let Err(error) = window.navigate(url) {
                fail(app, generation, &format!("the window refused the address: {error}"));
            }
        }
        Err(error) => fail(
            app,
            generation,
            &format!("the core printed an address the window cannot open: {error}"),
        ),
    }
}

/// One line in the shell's own page while the core starts.
fn status(app: &AppHandle, text: &str) {
    show(app, "window.__duckStatus", text);
}

/// The one line of text a refused start leaves in the shell's own page.
fn fail(app: &AppHandle, generation: u64, text: &str) {
    if generation_of(app) != generation {
        return;
    }
    eprintln!("ducc: {text}");
    show(app, "window.__duckError", text);
}

fn show(app: &AppHandle, call: &str, text: &str) {
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    let quoted = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string());
    let _ = window.eval(&format!("{call}({quoted})"));
}

fn generation_of(app: &AppHandle) -> u64 {
    let state = app.state::<State>();
    let generation = inner(&state).generation;
    generation
}

/// Keeps the core's last error lines, the ones a refused start shows.
fn watch_errors(stderr: impl Read + Send + 'static, tail: Arc<Mutex<Vec<String>>>) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let mut lines = tail.lock().unwrap_or_else(|poison| poison.into_inner());
            if lines.len() == TAIL {
                lines.remove(0);
            }
            lines.push(line);
        }
    })
}

/// What a start that ended before its address says: the core's own words when
/// it wrote any — the lock it could not take, the plugin it refused.
fn tail_message(tail: &Mutex<Vec<String>>) -> String {
    let lines = tail.lock().unwrap_or_else(|poison| poison.into_inner());
    let words: Vec<&str> = lines.iter().map(|line| line.trim()).filter(|line| !line.is_empty()).collect();
    if words.is_empty() {
        return "the core stopped before it printed its address".to_string();
    }
    format!("the core stopped: {}", words.join(" "))
}

/// Where the core comes from. An explicit setting wins, so a shell can be
/// pointed at any core. A debug build is the one `bun run dev:desktop` starts:
/// it runs the checkout's own sources, so a plugin edit shows on the next
/// start. A release build has no checkout to read; it runs the compiled core
/// in its own resources, and falls back to the sources when that build is
/// missing, which is the only way to see why nothing started.
fn source(app: &AppHandle) -> CoreSource {
    if let Some(program) = std::env::var_os("DUCK_CORE_BIN") {
        return CoreSource::Binary { program: PathBuf::from(program) };
    }
    if cfg!(debug_assertions) {
        return source_tree();
    }
    match bundle_folder(app).as_deref().and_then(bundled_core) {
        Some(program) => CoreSource::Binary { program },
        None => source_tree(),
    }
}

/// The folder a packaged build carries its core in: one of the bundle's resources.
#[cfg(not(target_os = "linux"))]
fn bundle_folder(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().resource_dir().ok()?.join(CORE_BUNDLE))
}

/// The folder a packaged build carries its core in: found from the shell's own program, so
/// it is the same in a package installed under `/usr`, in a mounted AppImage and in a Nix store.
#[cfg(target_os = "linux")]
fn bundle_folder(_app: &AppHandle) -> Option<PathBuf> {
    let program = std::env::current_exe().ok()?;
    Some(program.parent()?.parent()?.join(CORE_SHARE).join(CORE_BUNDLE))
}

/// The core run from this checkout: `packages/app/src/index.ts` on the repo's
/// own plugins and web build (§11).
fn source_tree() -> CoreSource {
    let root = repository();
    CoreSource::Source {
        bun: std::env::var_os("DUCK_BUN").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("bun")),
        entry: root.join("packages").join("app").join("src").join("index.ts"),
    }
}

/// The compiled core in a bundle folder: the one file named for the sidecar, so
/// the shell finds a build of any target triple without knowing its own.
fn bundled_core(folder: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(folder).ok()?;
    entries.filter_map(std::io::Result::ok).map(|entry| entry.path()).find(|path| {
        path.is_file()
            && path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with(CORE_PREFIX))
    })
}

/// The checkout this shell was built in: the folder the core's plugins and web
/// build are read from while developing.
fn repository() -> PathBuf {
    if let Some(root) = std::env::var_os("DUCK_REPO_ROOT") {
        return PathBuf::from(root);
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("..")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn started_with(arguments: &[&str]) -> bool {
        asks_version(arguments.iter().map(|argument| argument.to_string()))
    }

    #[test]
    fn the_shell_is_asked_its_version_by_one_word_wherever_it_stands() {
        assert!(started_with(&["--version"]));
        assert!(started_with(&["-psn_0_12345", "--version"]));
        assert!(!started_with(&[]));
        assert!(!started_with(&["--versions", "version", "-v"]));
    }
}
