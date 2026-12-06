//! duck — a native GPUI reading surface for the inbox.
//!
//! Fixture-only: the rooms, threads, canvases and the page come from
//! `src/data.json`, which is the terminal POC's fixture, which came from the
//! web mock. Nothing is persisted, nothing is fetched. The only side effect is
//! `--capture`, which renders the window frame to a PNG and quits.

mod app;
mod data;
mod panels;
mod shell;
mod theme;
mod thread;
mod ui;

use app::{
    Chat1, Chat2, Chat3, Chat4, Chat5, DuckApp, Escape, FocusComposer, NextTab, NextVersion,
    PrevTab, PrevVersion, Quit, ScrollDown, ScrollUp, ToBottom, ToTop, ToggleDiff, ToggleHelp,
    ToggleHidden,
};
use gpui_kit::*;

fn main() {
    let mut state = "thread-top".to_string();
    let mut capture: Option<std::path::PathBuf> = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--state" => {
                if let Some(value) = args.next() {
                    state = value;
                }
            }
            "--capture" => {
                if let Some(value) = args.next() {
                    capture = Some(value.into());
                }
            }
            _ => {}
        }
    }

    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .run(move |cx| {
            gpui_kit::init(cx);
            theme::install(cx);
            bind_keys(cx);

            let state = state.clone();
            let capture = capture.clone();
            gpui_kit::open_window(window_options(), cx, move |window, cx| {
                cx.new(|cx| DuckApp::new(window, cx, &state, capture.clone()))
            })
            .expect("open the duck window");
            cx.activate(true);
        });
}

fn bind_keys(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("j", ScrollDown, Some("Duck")),
        KeyBinding::new("down", ScrollDown, Some("Duck")),
        KeyBinding::new("k", ScrollUp, Some("Duck")),
        KeyBinding::new("up", ScrollUp, Some("Duck")),
        KeyBinding::new("g", ToTop, Some("Duck")),
        KeyBinding::new("shift-g", ToBottom, Some("Duck")),
        KeyBinding::new("h", PrevTab, Some("Duck")),
        KeyBinding::new("l", NextTab, Some("Duck")),
        KeyBinding::new("1", Chat1, Some("Duck")),
        KeyBinding::new("2", Chat2, Some("Duck")),
        KeyBinding::new("3", Chat3, Some("Duck")),
        KeyBinding::new("4", Chat4, Some("Duck")),
        KeyBinding::new("5", Chat5, Some("Duck")),
        KeyBinding::new("shift-/", ToggleHelp, Some("Duck")),
        KeyBinding::new("/", FocusComposer, Some("Duck")),
        KeyBinding::new("e", ToggleHidden, Some("Duck")),
        KeyBinding::new("v", ToggleDiff, Some("Duck")),
        KeyBinding::new("[", PrevVersion, Some("Duck")),
        KeyBinding::new("]", NextVersion, Some("Duck")),
        KeyBinding::new("escape", Escape, Some("Duck")),
        KeyBinding::new("q", Quit, Some("Duck")),
        KeyBinding::new("cmd-w", Quit, Some("Duck")),
        KeyBinding::new("cmd-q", Quit, Some("Duck")),
    ]);
}

/// A 1350 × 900 content window pinned at (60, 60), with a transparent titlebar
/// so the paper runs to the top edge and only the traffic lights float over the
/// dark rail.
fn window_options() -> WindowOptions {
    WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::new(
            point(px(60.), px(60.)),
            size(px(1350.), px(900.)),
        ))),
        titlebar: Some(TitlebarOptions {
            title: Some("duck".into()),
            appears_transparent: true,
            traffic_light_position: Some(point(px(14.), px(18.))),
        }),
        focus: true,
        show: true,
        is_resizable: true,
        window_min_size: Some(size(px(1080.), px(700.))),
        ..Default::default()
    }
}
