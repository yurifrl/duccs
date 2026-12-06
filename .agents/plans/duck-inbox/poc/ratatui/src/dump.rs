use crate::app::{App, Tab};
use crate::ui;
use ratatui::backend::TestBackend;
use ratatui::buffer::Buffer;
use ratatui::style::{Color, Modifier};
use ratatui::Terminal;
use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
pub struct Frame {
    pub cols: u16,
    pub rows: u16,
    pub lines: Vec<Vec<Cell>>,
}

#[derive(Serialize)]
pub struct Cell {
    t: String,
    f: [u8; 4],
    b: [u8; 4],
    a: u32,
}

/// Dump states, in script order. `scroll` counts lines up from the bottom, so
/// the top of a panel is `TOP` and the newest line is `0`.
pub const TOP: usize = usize::MAX / 2;

pub const STATES: [(&str, &str, Tab, usize); 6] = [
    ("thread-top", "one-pass", Tab::Chat, TOP),
    ("thread-bottom", "one-pass", Tab::Chat, 0),
    ("canvas", "one-pass", Tab::Canvas, TOP),
    ("files", "one-pass", Tab::Files, TOP),
    ("page", "one-pass", Tab::Page, TOP),
    ("catalog", "messages-catalog", Tab::Chat, TOP),
];

pub fn render(state: &str, cols: u16, rows: u16) -> Frame {
    let (_, chat, tab, scroll) = STATES
        .iter()
        .find(|(name, ..)| *name == state)
        .copied()
        .unwrap_or_else(|| panic!("unknown state: {state}"));
    render_app(
        App::at(crate::data::chat_index(chat), tab, scroll),
        cols,
        rows,
    )
}

pub fn render_app(app: App, cols: u16, rows: u16) -> Frame {
    let backend = TestBackend::new(cols, rows);
    let mut terminal = Terminal::new(backend).expect("test terminal");
    terminal
        .draw(|frame| ui::draw(frame, &app))
        .expect("headless draw");
    frame_from(terminal.backend().buffer(), cols, rows)
}

fn frame_from(buf: &Buffer, cols: u16, rows: u16) -> Frame {
    let mut lines = Vec::new();
    for y in 0..rows {
        let mut spans: Vec<Cell> = Vec::new();
        for x in 0..cols {
            let cell = &buf[(x, y)];
            let sym = cell.symbol();
            if sym.is_empty() {
                continue;
            }
            let f = rgba(cell.fg, [255, 255, 255, 255]);
            let b = rgba(cell.bg, [245, 241, 232, 255]);
            let a = attrs(cell.modifier);
            if let Some(last) = spans.last_mut() {
                if last.f == f && last.b == b && last.a == a {
                    last.t.push_str(sym);
                    continue;
                }
            }
            spans.push(Cell {
                t: sym.to_string(),
                f,
                b,
                a,
            });
        }
        lines.push(spans);
    }
    Frame { cols, rows, lines }
}

fn rgba(c: Color, fallback: [u8; 4]) -> [u8; 4] {
    match c {
        Color::Rgb(r, g, b) => [r, g, b, 255],
        Color::Reset => fallback,
        Color::Black => [0, 0, 0, 255],
        Color::Red => [128, 0, 0, 255],
        Color::Green => [0, 128, 0, 255],
        Color::Yellow => [128, 128, 0, 255],
        Color::Blue => [0, 0, 128, 255],
        Color::Magenta => [128, 0, 128, 255],
        Color::Cyan => [0, 128, 128, 255],
        Color::Gray => [192, 192, 192, 255],
        Color::DarkGray => [128, 128, 128, 255],
        Color::LightRed => [255, 0, 0, 255],
        Color::LightGreen => [0, 255, 0, 255],
        Color::LightYellow => [255, 255, 0, 255],
        Color::LightBlue => [0, 0, 255, 255],
        Color::LightMagenta => [255, 0, 255, 255],
        Color::LightCyan => [0, 255, 255, 255],
        Color::White => [255, 255, 255, 255],
        Color::Indexed(i) => [i, i, i, 255],
    }
}

fn attrs(m: Modifier) -> u32 {
    let mut out = 0;
    if m.contains(Modifier::BOLD) {
        out |= 1;
    }
    if m.contains(Modifier::DIM) {
        out |= 2;
    }
    if m.contains(Modifier::ITALIC) {
        out |= 4;
    }
    if m.contains(Modifier::UNDERLINED) {
        out |= 8;
    }
    if m.contains(Modifier::REVERSED) {
        out |= 32;
    }
    if m.contains(Modifier::CROSSED_OUT) {
        out |= 128;
    }
    out
}

pub fn write(frame: &Frame, path: &Path) -> usize {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let json = serde_json::to_string(frame).expect("serialize frame");
    std::fs::write(path, &json).expect("write frame json");
    json.len()
}

pub fn dump_all(out: &Path, cols: u16, rows: u16) {
    for (name, ..) in STATES {
        let frame = render(name, cols, rows);
        let path = out.join(format!("{name}.json"));
        let bytes = write(&frame, &path);
        println!(
            "{name:<14} {cols}x{rows} {} spans-lines {bytes}B  {}",
            frame.lines.len(),
            path.display()
        );
    }
}
