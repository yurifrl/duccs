mod app;
mod data;
mod dump;
mod text;
mod theme;
mod ui;
mod views;
mod widgets;

use crate::app::App;
use crossterm::event::{self, Event};
use crossterm::terminal;
use ratatui::backend::CrosstermBackend;
use ratatui::Terminal;
use std::io::stdout;
use std::path::{Path, PathBuf};

const DEFAULT_OUT: &str = "/tmp/duckcaps/ratatui";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("--help") | Some("-h") => usage(),
        // `dump` is a compatibility alias; the documented entry point is
        // `cargo run -- --state <name> --out <file>`.
        Some("dump") => cmd_dump(&args[1..]),
        Some(other) if other.starts_with('-') => cmd_dump(&args),
        Some(other) => {
            eprintln!("unknown argument: {other}");
            usage();
            std::process::exit(2);
        }
        None => run(),
    }
}

fn usage() {
    println!(
        "duck-ratatui — the duck inbox, a terminal translation\n\
         \n\
         usage:\n\
         \x20 duck-ratatui                                  live TUI (q quits)\n\
         \x20 duck-ratatui --state NAME --out FILE           dump one screen\n\
         \x20 duck-ratatui --state all --out DIR             dump all six screens\n\
         \n\
         states: thread-top thread-bottom canvas files page catalog\n\
         dump defaults to 120x40 and {DEFAULT_OUT}/<state>.json"
    );
}

struct DumpOpts {
    state: Option<String>,
    out: Option<PathBuf>,
    cols: u16,
    rows: u16,
}

fn parse_dump(args: &[String]) -> DumpOpts {
    let mut opts = DumpOpts {
        state: None,
        out: None,
        cols: 120,
        rows: 40,
    };
    let mut i = 0;
    while i < args.len() {
        let value = |i: usize| args.get(i).cloned().unwrap_or_default();
        match args[i].as_str() {
            "--state" => {
                i += 1;
                opts.state = Some(value(i));
            }
            "--out" => {
                i += 1;
                opts.out = Some(PathBuf::from(value(i)));
            }
            "--width" => {
                i += 1;
                opts.cols = value(i).parse().unwrap_or(120);
            }
            "--height" => {
                i += 1;
                opts.rows = value(i).parse().unwrap_or(40);
            }
            other => {
                eprintln!("unknown dump flag: {other}");
                std::process::exit(2);
            }
        }
        i += 1;
    }
    opts
}

fn cmd_dump(args: &[String]) {
    let opts = parse_dump(args);
    let all = opts.state.as_deref() == Some("all");
    if all {
        let dir = opts.out.clone().unwrap_or_else(|| PathBuf::from(DEFAULT_OUT));
        dump::dump_all(&dir, opts.cols, opts.rows);
        return;
    }
    let Some(state) = opts.state else {
        // No state means "everything", same as `--state all`.
        let dir = opts.out.clone().unwrap_or_else(|| PathBuf::from(DEFAULT_OUT));
        dump::dump_all(&dir, opts.cols, opts.rows);
        return;
    };
    if !dump::STATES.iter().any(|(name, ..)| *name == state) {
        eprintln!("unknown state: {state}");
        eprintln!("states: all{}", dump::STATES.iter().map(|(n, ..)| format!(" {n}")).collect::<String>());
        std::process::exit(2);
    }
    let default_dir = PathBuf::from(DEFAULT_OUT);
    let path = match opts.out {
        Some(path) if path.is_dir() => path.join(format!("{state}.json")),
        Some(path) => path,
        None => default_dir.join(format!("{state}.json")),
    };
    let frame = dump::render(&state, opts.cols, opts.rows);
    let bytes = dump::write(&frame, &path);
    report(&path, &state, opts.cols, opts.rows, frame.lines.len(), bytes);
}

fn report(path: &Path, state: &str, cols: u16, rows: u16, lines: usize, bytes: usize) {
    println!(
        "{state:<14} {cols}x{rows} {lines} spans-lines {bytes}B  {}",
        path.display()
    );
}

fn run() {
    let mut app = App::default();
    terminal::enable_raw_mode().expect("raw mode");
    let mut out = stdout();
    crossterm::execute!(out, terminal::EnterAlternateScreen, crossterm::cursor::Hide)
        .expect("enter alternate screen");
    let backend = CrosstermBackend::new(out);
    let mut term = Terminal::new(backend).expect("terminal");
    let result = loop {
        if let Err(e) = term.draw(|frame| ui::draw(frame, &app)) {
            break Err(e);
        }
        if app.quit {
            break Ok(());
        }
        match event::poll(std::time::Duration::from_millis(250)) {
            Ok(true) => match event::read() {
                Ok(Event::Key(key)) => app.key(key),
                Ok(_) => {}
                Err(e) => break Err(e),
            },
            Ok(false) => {}
            Err(e) => break Err(e),
        }
    };
    let _ = terminal::disable_raw_mode();
    let _ = crossterm::execute!(
        term.backend_mut(),
        crossterm::cursor::Show,
        terminal::LeaveAlternateScreen
    );
    if let Err(e) = result {
        eprintln!("duck-ratatui: {e}");
        std::process::exit(1);
    }
}
