use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The one line the core prints when it is ready (§1): its address, with the
/// token the socket handshake wants carried in the query (§11).
pub const LAUNCH_PREFIX: &str = "ducc: ";

/// The query parameter that carries the launch token (§11).
pub const TOKEN_PARAM: &str = "token";

/// The role of the core program that ends the shared core of its data folder;
/// `STOP_SHARED_CORE` in `packages/app/src/runtime.ts`.
pub const STOP_SHARED_CORE: &str = "--stop-shared-core";

/// The address the core printed, and the token that travels with it. The token
/// lives in this value and nowhere else: it is never written to a file, never
/// put in the core's command line, and never logged (§11, Stage 10).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Launch {
    pub url: String,
    pub token: String,
}

impl Launch {
    /// The address with the token taken out: the most a log line may show.
    pub fn shown(&self) -> String {
        self.url.replace(&self.token, "…")
    }
}

/// The launch line in one line of the core's output, or nothing when the line
/// is not it — a log line, a plugin report, or a refusal.
pub fn launch_of(line: &str) -> Option<Launch> {
    let rest = line.trim_end().strip_prefix(LAUNCH_PREFIX)?;
    let url = rest.trim();
    let local = url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:");
    if !local {
        return None;
    }
    let (_, query) = url.split_once('?')?;
    let token = query.split('&').find_map(|pair| {
        let (name, value) = pair.split_once('=')?;
        (name == TOKEN_PARAM && !value.is_empty()).then(|| value.to_string())
    })?;
    Some(Launch { url: url.to_string(), token })
}

/// The launch line in a block of output, for the tests that read a core's
/// whole output at once rather than line by line.
#[cfg(test)]
pub fn launch_in(text: &str) -> Option<Launch> {
    text.lines().find_map(launch_of)
}

/// Where the core comes from: the source tree while developing, the compiled
/// binary that ships beside the shell's resources.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CoreSource {
    /// `bun run <repo>/packages/app/src/index.ts`, on the checkout's plugins and web build.
    Source { bun: PathBuf, entry: PathBuf },
    /// The compiled core. It reads the plugins and web build from the folder it sits in,
    /// so the shell tells it nothing about where they are.
    Binary { program: PathBuf },
}

/// The command that starts the core (§1). It names no argument and no folder: the
/// data folder is the core's own to resolve, and the token is the core's to mint and
/// print, so neither shows in `ps`. It runs in the person's home folder, so a core
/// started from the Finder still resolves `~` the way a terminal would.
pub fn core_command(source: &CoreSource, home: &Path) -> Command {
    let mut command = match source {
        CoreSource::Source { bun, entry, .. } => {
            let mut command = Command::new(bun);
            command.arg(entry);
            command
        }
        CoreSource::Binary { program } => Command::new(program),
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // The core is a console program, and one started by a window opens a console of its own
        // unless it is told not to.
        command.creation_flags(0x0800_0000);
    }
    command.current_dir(home);
    command.stdin(Stdio::null());
    command.stdout(Stdio::piped());
    command.stderr(Stdio::piped());
    command
}

/// The command that ends the shared core. It says nothing when it succeeds.
pub fn stop_command(source: &CoreSource, home: &Path) -> Command {
    let mut command = core_command(source, home);
    command.arg(STOP_SHARED_CORE);
    command.stdout(Stdio::null());
    command
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsStr;

    const LINE: &str = "ducc: http://127.0.0.1:51234/?token=a1b2c3\n";

    fn args(command: &Command) -> Vec<String> {
        command
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn reads_the_address_and_the_token() {
        let launch = launch_of(LINE).expect("the line the core prints");
        assert_eq!(launch.url, "http://127.0.0.1:51234/?token=a1b2c3");
        assert_eq!(launch.token, "a1b2c3");
    }

    #[test]
    fn reads_the_token_from_a_query_with_other_parameters() {
        let line = "ducc: http://127.0.0.1:9/?room=app&token=t0k&x=1";
        assert_eq!(launch_of(line).map(|launch| launch.token), Some("t0k".to_string()));
    }

    #[test]
    fn ignores_what_is_not_the_launch_line() {
        assert_eq!(launch_of("plugins: web-host, watcher\n"), None);
        assert_eq!(launch_of("plugin refused: watcher (load): boom\n"), None);
        assert_eq!(launch_of("the web app is not built: run `bun run build:web`\n"), None);
        assert_eq!(launch_of("ducc: http://127.0.0.1:51234/\n"), None);
        assert_eq!(launch_of("ducc: http://127.0.0.1:51234/?token=\n"), None);
        assert_eq!(launch_of("ducc: http://10.0.0.2:51234/?token=a1b2c3\n"), None);
    }

    #[test]
    fn finds_the_line_among_the_rest() {
        let output = "plugins: web-host\nplugin refused: x (load): boom\nducc: http://127.0.0.1:7/?token=zz\nplugins: web-host\n";
        assert_eq!(launch_in(output).map(|launch| launch.token), Some("zz".to_string()));
        assert_eq!(launch_in("plugins: web-host\n"), None);
    }

    #[test]
    fn shows_the_address_without_the_token() {
        let launch = launch_of(LINE).expect("the line the core prints");
        assert_eq!(launch.shown(), "http://127.0.0.1:51234/?token=…");
        assert!(!launch.shown().contains("a1b2c3"));
    }

    #[test]
    fn the_source_command_runs_the_entry() {
        let source = CoreSource::Source {
            bun: PathBuf::from("/opt/bun"),
            entry: PathBuf::from("/repo/packages/app/src/index.ts"),
        };
        let command = core_command(&source, Path::new("/Users/u"));
        assert_eq!(command.get_program(), OsStr::new("/opt/bun"));
        assert_eq!(args(&command), vec!["/repo/packages/app/src/index.ts".to_string()]);
        assert_eq!(
            command.get_current_dir(),
            Some(Path::new("/Users/u")),
            "the core runs in the person's home folder",
        );
    }

    #[test]
    fn the_binary_command_names_no_argument() {
        let source = CoreSource::Binary {
            program: PathBuf::from("/Applications/Duck.app/Contents/Resources/core/duck-core"),
        };
        let command = core_command(&source, Path::new("/Users/u"));
        assert_eq!(args(&command), Vec::<String>::new(), "no argument: no folder, no token");
        assert_eq!(
            command.get_envs().count(),
            0,
            "the compiled core finds its own folder, so it is handed nothing",
        );
    }

    #[test]
    fn the_stop_command_runs_the_core_in_its_stop_role() {
        let home = Path::new("/Users/u");
        let source = CoreSource::Source {
            bun: PathBuf::from("/opt/bun"),
            entry: PathBuf::from("/repo/packages/app/src/index.ts"),
        };
        assert_eq!(
            args(&stop_command(&source, home)),
            vec!["/repo/packages/app/src/index.ts".to_string(), STOP_SHARED_CORE.to_string()],
        );
        let binary = CoreSource::Binary { program: PathBuf::from("/core/duck-core") };
        let command = stop_command(&binary, home);
        assert_eq!(command.get_program(), OsStr::new("/core/duck-core"));
        assert_eq!(args(&command), vec![STOP_SHARED_CORE.to_string()]);
        assert_eq!(command.get_current_dir(), Some(home));
        const RUNTIME_TS: &str = include_str!("../../../../packages/app/src/runtime.ts");
        assert_eq!(
            ts_const(RUNTIME_TS, "STOP_SHARED_CORE").as_deref(),
            Some(STOP_SHARED_CORE),
            "the role is declared in packages/app/src/runtime.ts",
        );
    }

    #[test]
    fn the_program_never_carries_the_token() {
        let launch = launch_of(LINE).expect("the line the core prints");
        let source = CoreSource::Binary {
            program: PathBuf::from("/core/duck-core"),
        };
        let command = core_command(&source, Path::new("/Users/u"));
        let program = command.get_program().to_string_lossy().into_owned();
        assert!(!program.contains(&launch.token));
        for arg in args(&command) {
            assert!(!arg.contains(&launch.token));
        }
        let env: Vec<String> = command
            .get_envs()
            .filter_map(|(_, value)| value.map(|value| value.to_string_lossy().into_owned()))
            .collect();
        for value in env {
            assert!(!value.contains(&launch.token));
        }
    }

    /// The launch line is written on both sides of a language boundary and no module is
    /// shared between them: the core prints the prefix and names the token parameter, and
    /// this shell reads both. The TypeScript declarations are read here, so a rename or a
    /// new value on either side fails this test instead of leaving a shell that never
    /// finds the line (§1, §11).
    const WIRE_TS: &str = include_str!("../../../../packages/contracts/src/wire.ts");

    fn ts_const(text: &str, name: &str) -> Option<String> {
        let marker = format!("export const {name} = \"");
        let line = text.lines().find(|line| line.contains(&marker))?;
        Some(line.split_once(&marker)?.1.split('"').next()?.to_string())
    }

    #[test]
    fn the_launch_line_is_the_one_the_contracts_declare() {
        assert_eq!(
            ts_const(WIRE_TS, "WIRE_LAUNCH_PREFIX").as_deref(),
            Some(LAUNCH_PREFIX),
            "the prefix the core prints is declared in packages/contracts/src/wire.ts",
        );
        assert_eq!(
            ts_const(WIRE_TS, "WIRE_TOKEN_PARAM").as_deref(),
            Some(TOKEN_PARAM),
            "the token parameter name is declared in packages/contracts/src/wire.ts",
        );
    }
}
