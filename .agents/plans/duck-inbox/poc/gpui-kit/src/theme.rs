//! Paper, ink, and the duck accents. Also installs the same palette into the
//! kit's theme globals so kit components (tabs, input, status bar) inherit it
//! instead of shadcn defaults.

use gpui_kit::*;
use gpui_kit::component::theme::Theme;

pub const SERIF: &str = "New York";
pub const MONO: &str = "SF Mono";

/// Hex -> Hsla, the form every style setter wants.
pub fn c(hex: u32) -> Hsla {
    rgb(hex).into()
}

pub fn paper() -> Hsla {
    c(0xf5f1e8)
}
pub fn paper2() -> Hsla {
    c(0xefece3)
}
pub fn card_bg() -> Hsla {
    c(0xfffdf8)
}
pub fn ink() -> Hsla {
    c(0x26261f)
}
pub fn body_ink() -> Hsla {
    c(0x4d483f)
}
pub fn muted() -> Hsla {
    c(0x8b8676)
}
pub fn faint() -> Hsla {
    c(0xb9b3a3)
}
pub fn rule() -> Hsla {
    c(0xddd7c8)
}
pub fn rail_bg() -> Hsla {
    c(0x1d1d1a)
}
pub fn rail_text() -> Hsla {
    c(0xe8e3d5)
}
pub fn rail_muted() -> Hsla {
    c(0x8f8a7c)
}
pub fn rail_active() -> Hsla {
    c(0x2e2e28)
}
pub fn rail_hover() -> Hsla {
    c(0x262620)
}
pub fn accent() -> Hsla {
    c(0x2e6a4e)
}
pub fn accent_soft() -> Hsla {
    c(0xe2ead9)
}
pub fn accent_dark() -> Hsla {
    c(0x1e4a36)
}
pub fn code_bg() -> Hsla {
    c(0xefeadf)
}
pub fn warning() -> Hsla {
    c(0xa2662f)
}
pub fn del() -> Hsla {
    c(0xa2483d)
}
pub fn add_soft() -> Hsla {
    c(0xe9efe4)
}
pub fn del_soft() -> Hsla {
    c(0xf4e9e5)
}
pub fn side_active() -> Hsla {
    c(0xe7e2d4)
}
pub fn side_hover() -> Hsla {
    c(0xeeeade)
}

pub struct Agent {
    pub id: &'static str,
    pub name: &'static str,
    pub role: &'static str,
    pub initials: &'static str,
    pub color: u32,
    pub soft: u32,
}

pub const AGENTS: &[Agent] = &[
    Agent {
        id: "duck",
        name: "duck",
        role: "pair programmer",
        initials: "du",
        color: 0x2e6a4e,
        soft: 0xe2ead9,
    },
    Agent {
        id: "syntax",
        name: "Syntax Helper Duck",
        role: "syntax",
        initials: "sy",
        color: 0x8a5a24,
        soft: 0xf6ecdc,
    },
    Agent {
        id: "structures",
        name: "Data Structure Duck",
        role: "data structures",
        initials: "da",
        color: 0x2f5d7c,
        soft: 0xe5eef4,
    },
    Agent {
        id: "canvas",
        name: "Canvas Duck",
        role: "canvas",
        initials: "ca",
        color: 0x6b4a86,
        soft: 0xf0e8f6,
    },
    Agent {
        id: "watch",
        name: "File Watcher Duck",
        role: "watcher",
        initials: "fi",
        color: 0x7a5a24,
        soft: 0xf7eedb,
    },
    Agent {
        id: "docs",
        name: "Docs Duck",
        role: "documentation",
        initials: "do",
        color: 0x2f5d7c,
        soft: 0xe5eef4,
    },
    Agent {
        id: "explainer",
        name: "Explainer Duck",
        role: "explainer",
        initials: "ex",
        color: 0x6b4a86,
        soft: 0xf0e8f6,
    },
    Agent {
        id: "html",
        name: "HTML Duck",
        role: "html page",
        initials: "ht",
        color: 0x8a4a6b,
        soft: 0xf7e9f0,
    },
];

pub fn agent(id: &str) -> &'static Agent {
    AGENTS
        .iter()
        .find(|a| a.id == id)
        .unwrap_or(&AGENTS[0])
}

pub const YOU_SOFT: u32 = 0xf0eee6;

/// Point the kit's tokens at the paper palette. Everything the kit draws
/// (tab indicator, input text, caret, scrollbar, status bar) then belongs to
/// the same page.
pub fn install(cx: &mut App) {
    let t = Theme::global_mut(cx);
    t.colors.background = paper();
    t.colors.foreground = ink();
    t.colors.border = rule();
    t.colors.caret = ink();
    t.colors.input = card_bg();
    t.colors.muted = paper2();
    t.colors.muted_foreground = muted();
    t.colors.primary = accent();
    t.colors.primary_hover = accent_dark();
    t.colors.primary_active = accent_dark();
    t.colors.primary_foreground = paper();
    t.colors.ring = accent();
    t.colors.accent = accent_soft();
    t.colors.secondary = paper2();
    t.colors.secondary_foreground = ink();
    t.colors.secondary_hover = side_hover();
    t.colors.secondary_active = side_active();
    t.colors.list = paper();
    t.colors.list_hover = paper2();
    t.colors.list_active = paper2();
    t.colors.popover = card_bg();
    t.colors.popover_foreground = ink();
    t.colors.scrollbar = hsla(0., 0., 0., 0.);
    t.colors.scrollbar_thumb = faint();
    t.colors.scrollbar_thumb_hover = muted();
    t.colors.status_bar = paper();
    t.colors.status_bar_border = rule();
    t.colors.title_bar = paper();
    t.colors.title_bar_border = rule();
    t.colors.tab = paper();
    t.colors.tab_active = paper();
    t.colors.tab_bar = paper();
}
