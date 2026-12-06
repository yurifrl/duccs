use ratatui::style::{Color, Modifier, Style};

pub const PAPER: Color = Color::Rgb(0xf5, 0xf1, 0xe8);
pub const INK: Color = Color::Rgb(0x26, 0x26, 0x1f);
pub const MUTED: Color = Color::Rgb(0x8b, 0x86, 0x76);
pub const FAINT: Color = Color::Rgb(0xb9, 0xb3, 0xa3);
pub const RULE: Color = Color::Rgb(0xdd, 0xd7, 0xc8);
pub const RAIL: Color = Color::Rgb(0x1d, 0x1d, 0x1a);
pub const RAIL_TEXT: Color = Color::Rgb(0xe8, 0xe3, 0xd5);
pub const ACCENT: Color = Color::Rgb(0x2e, 0x6a, 0x4e);
pub const ACCENT_SOFT: Color = Color::Rgb(0xe2, 0xea, 0xd9);
pub const CODE_BG: Color = Color::Rgb(0xef, 0xea, 0xdf);
pub const WARNING: Color = Color::Rgb(0xa2, 0x66, 0x2f);

pub fn paper() -> Style {
    Style::default().fg(INK).bg(PAPER)
}
pub fn ink() -> Style {
    Style::default().fg(INK)
}
pub fn muted() -> Style {
    Style::default().fg(MUTED)
}
pub fn faint() -> Style {
    Style::default().fg(FAINT)
}
pub fn accent() -> Style {
    Style::default().fg(ACCENT)
}
pub fn warning() -> Style {
    Style::default().fg(WARNING)
}
pub fn rule() -> Style {
    Style::default().fg(RULE)
}
pub fn on_rail() -> Style {
    Style::default().fg(RAIL_TEXT).bg(RAIL)
}
pub fn rail_muted() -> Style {
    Style::default().fg(MUTED).bg(RAIL)
}
pub fn rail_faint() -> Style {
    Style::default().fg(FAINT).bg(RAIL)
}
pub fn code_bg() -> Style {
    Style::default().fg(INK).bg(CODE_BG)
}
pub fn bold(style: Style) -> Style {
    style.add_modifier(Modifier::BOLD)
}
pub fn italic(style: Style) -> Style {
    style.add_modifier(Modifier::ITALIC)
}
