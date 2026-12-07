#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The desktop shell's entry: everything it does is in the library, so the
//! same code is testable without a window.

fn main() {
    duck_desktop_lib::run()
}
