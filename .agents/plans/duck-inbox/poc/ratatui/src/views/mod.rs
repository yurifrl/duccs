use crate::app::{App, Tab};
use ratatui::text::Line;

pub mod panels;
pub mod thread;

pub const RAIL_WIDTH: u16 = 28;
pub const CONTEXT_WIDTH: u16 = 30;

/// Lines for the open tab at the given reading width (already inside padding).
pub fn content(app: &App, width: usize) -> Vec<Line<'static>> {
    match app.tab {
        Tab::Chat => thread::build(app.active(), width, app.hidden_open, &app.sent),
        _ => panels::build(app.active(), app.tab, width, app.folded, app.hidden_open),
    }
}
