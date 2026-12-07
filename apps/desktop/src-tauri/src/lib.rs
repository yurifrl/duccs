//! The desktop shell (§11): one window, one core, and the one line that joins
//! them. The shell starts the core on a project folder, waits for the address
//! the core prints, and sends the window there. The token the address carries
//! lives in this process's memory only: it is never written to a file, never
//! passed to the core on its command line, and never logged (§11, Stage 10).

use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

mod shell;
use shell::{core_command, launch_of, CoreSource, Launch};

/// The one window, named in the capability file.
const WINDOW: &str = "main";
/// The file inside the shell's own resources that shows while the core starts.
const LOCAL_PAGE: &str = "index.html";
/// The folder beside the shell that holds the compiled core, the web build and
/// the bundled plugins; `scripts/build-core.ts` fills it, and Tauri copies it
/// into the bundle's resources.
const CORE_BUNDLE: &str = "core";
/// What the compiled core's file name starts with: Tauri's sidecar convention,
/// `duck-core-<target triple>` (§Stage 10). `scripts/build-core.ts` writes it.
const CORE_PREFIX: &str = "duck-core-";
/// The file a project folder passed on the command line keeps its name in.
const CONFIG_FILE: &str = "last-project.txt";
/// How many of the core's last error lines a refused start shows.
const TAIL: usize = 8;
/// How long the core gets to stop before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(3);

/// The core the shell started, the folder it runs on, and the generation that
/// names that start. A start that has been replaced compares its generation
/// and says nothing.
#[derive(Default)]
struct Inner {
    generation: u64,
    child: Option<Child>,
    project: Option<PathBuf>,
}

#[derive(Default)]
struct State {
    inner: Mutex<Inner>,
}

fn inner(state: &State) -> MutexGuard<'_, Inner> {
    state.inner.lock().unwrap_or_else(|poison| poison.into_inner())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(State::default())
        .setup(|app| {
            watch_signals(app.handle());
            build_menu(app)?;
            app.on_menu_event(|app, event| {
                let id: &str = event.id().as_ref();
                if id == "open-folder" {
                    pick(app);
                }
            });
            WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(LOCAL_PAGE.into()))
                .title("Duck Legion")
                .inner_size(1180.0, 800.0)
                .min_inner_size(760.0, 520.0)
                .build()?;
            let handle = app.handle().clone();
            begin(&handle, remembered(&handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("duck legion did not start")
        .run(|app, event| {
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
                stop(app);
            }
        });
}

/// The menu: one item that starts the core on another folder, and the app menu
/// macOS wants. Nothing else — the app's own interface is the rest of it.
fn build_menu(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open-folder", "Open Folder…", true, Some("CmdOrCtrl+O"))?;
    let file = Submenu::with_items(app, "File", true, &[&open])?;
    let duck = Submenu::with_items(
        app,
        "Duck Legion",
        true,
        &[
            &PredefinedMenuItem::about(app, None, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    app.set_menu(Menu::with_items(app, &[&duck, &file])?)?;
    Ok(())
}

/// Starts the core on `project`, or asks for a folder when there is none yet.
fn begin(app: &AppHandle, project: Option<PathBuf>) {
    match project {
        Some(project) => start(app, project),
        None => {
            status(app, "choose the folder to work in");
            pick(app);
        }
    }
}

/// Asks for a folder and starts the core on it.
fn pick(app: &AppHandle) {
    let app = app.clone();
    app.dialog()
        .file()
        .set_title("Choose a project folder")
        .pick_folder(move |chosen| {
            if let Some(folder) = chosen.and_then(|path| path.into_path().ok()) {
                start(&app, folder);
            }
        });
}

/// Starts the core on `project`, replacing the one before it (§1).
fn start(app: &AppHandle, project: PathBuf) {
    let generation = {
        let state = app.state::<State>();
        let mut inner = inner(&state);
        inner.generation += 1;
        inner.project = Some(project.clone());
        inner.generation
    };
    stop_child(app);
    remember(app, &project);
    status(app, &format!("starting the core on {}", project.display()));
    let source = source(app);
    let app = app.clone();
    thread::spawn(move || supervise(app, source, project, generation));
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

/// Asks the core to stop, and kills it when it does not (§1: the core closes
/// its database and releases its lock on SIGTERM).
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

/// Where a signal's handler leaves a byte for the thread that turns it into the
/// same stop Quit asks for. A `kill` on the shell must not leave the core
/// running: it holds the project's lock, so the next launch on that folder
/// would be refused until the process was found by hand (§1, §11).
static SIGNAL_WAKE: AtomicI32 = AtomicI32::new(-1);

/// The handler: async-signal-safe, so it does nothing but write one byte.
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
fn supervise(app: AppHandle, source: CoreSource, project: PathBuf, generation: u64) {
    let mut command = core_command(&source, &project);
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
            eprintln!("duck legion: showing {}", launch.shown());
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
    eprintln!("duck legion: {text}");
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
fn watch_errors(stderr: impl Read + Send + 'static, tail: Arc<Mutex<Vec<String>>>) {
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let mut lines = tail.lock().unwrap_or_else(|poison| poison.into_inner());
            if lines.len() == TAIL {
                lines.remove(0);
            }
            lines.push(line);
        }
    });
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
        let program = PathBuf::from(program);
        let root = program.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
        return CoreSource::Binary { program, root };
    }
    if cfg!(debug_assertions) {
        return source_tree();
    }
    let folder = app.path().resource_dir().ok().map(|resources| resources.join(CORE_BUNDLE));
    match folder.as_deref().and_then(bundled_core) {
        Some(program) => CoreSource::Binary { program, root: folder.unwrap_or_default() },
        None => source_tree(),
    }
}

/// The core run from this checkout: `packages/app/src/index.ts` on the repo's
/// own plugins and web build (§11).
fn source_tree() -> CoreSource {
    let root = repository();
    CoreSource::Source {
        bun: std::env::var_os("DUCK_BUN").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("bun")),
        entry: root.join("packages").join("app").join("src").join("index.ts"),
        root,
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

/// The project named on the command line, then the one last used. A folder
/// that has gone away is not offered, and a first launch asks (§11).
fn remembered(app: &AppHandle) -> Option<PathBuf> {
    if let Some(project) = std::env::args_os().nth(1) {
        let project = PathBuf::from(project);
        if project.is_dir() {
            return Some(project);
        }
    }
    let file = config_file(app)?;
    let text = fs::read_to_string(file).ok()?;
    let project = PathBuf::from(text.trim());
    project.is_dir().then_some(project)
}

/// Writes the folder down, so the next launch opens where this one was.
fn remember(app: &AppHandle, project: &Path) {
    let Some(file) = config_file(app) else {
        return;
    };
    if let Some(folder) = file.parent() {
        let _ = fs::create_dir_all(folder);
    }
    let _ = fs::write(file, project.to_string_lossy().as_bytes());
}

/// The file a project's name is kept in: the app's own configuration folder,
/// never the project itself — the shell writes nothing into a project (§10).
fn config_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|folder| folder.join(CONFIG_FILE))
}
