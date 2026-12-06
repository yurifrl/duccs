//! The window chrome: dark rail, chat sidebar, room head, tab row, working
//! strip, composer, status bar, help card.

use gpui_kit::component::input::{Input, InputState};
use gpui_kit::component::kbd::Kbd;
use gpui_kit::component::status_bar::StatusBar;
use gpui_kit::component::tab::{Tab, TabBar};
use gpui_kit::*;

use crate::app::{DuckApp, TabId, COL_W, RAIL_W, SIDE_W};
use crate::data::Chat;
use crate::theme::*;
use crate::ui::*;

pub fn rail(chats: &[Chat], active: usize, cx: &mut Context<DuckApp>) -> Div {
    let mut col = div()
        .w(px(RAIL_W))
        .h_full()
        .flex_shrink_0()
        .bg(rail_bg())
        .pt(px(62.))
        .pb(px(18.))
        .flex()
        .flex_col()
        .items_center()
        .gap(px(8.));
    for (i, chat) in chats.iter().enumerate() {
        col = col.child(rail_item(chat, i, i == active, cx));
    }
    col
}

fn rail_item(chat: &Chat, index: usize, active: bool, cx: &mut Context<DuckApp>) -> impl IntoElement {
    let mut item = div()
        .id(format!("rail-{index}"))
        .relative()
        .w(px(42.))
        .h(px(42.))
        .rounded(px(11.))
        .flex()
        .items_center()
        .justify_center()
        .cursor_pointer()
        .font_family(SERIF)
        .text_size(px(17.))
        .text_color(if active { rail_text() } else { rail_muted() })
        .hover(|s| s.bg(rail_hover()))
        .child(chat.monogram())
        .on_click(cx.listener(move |this, _, window, cx| {
            this.select_chat(index, window, cx)
        }));
    if active {
        item = item.bg(rail_active());
    }
    if chat.unread {
        item = item.child(
            div()
                .absolute()
                .top(px(7.))
                .right(px(7.))
                .child(dot(5., accent())),
        );
    }
    item
}

pub fn sidebar(chats: &[Chat], active: usize, cx: &mut Context<DuckApp>) -> Div {
    let mut list = div().mt(px(10.)).flex().flex_col().gap(px(1.));
    for (i, chat) in chats.iter().enumerate() {
        list = list.child(chat_row(chat, i, i == active, cx));
    }

    div()
        .w(px(SIDE_W))
        .h_full()
        .flex_shrink_0()
        .bg(paper())
        .pt(px(40.))
        .flex()
        .flex_col()
        .child(
            div()
                .px(px(20.))
                .flex()
                .items_center()
                .gap(px(1.))
                .child(serif("duck", 26., ink()))
                .child(serif(".", 26., faint())),
        )
        .child(
            div()
                .px(px(20.))
                .mt(px(4.))
                .child(micro_upper("pair-programming, kept in pages")),
        )
        .child(div().px(px(20.)).mt(px(30.)).child(micro_upper("chats")))
        .child(list)
        .child(div().flex_1())
        }

fn chat_row(chat: &Chat, index: usize, active: bool, cx: &mut Context<DuckApp>) -> impl IntoElement {
    let mut row = div()
        .id(format!("chat-{index}"))
        .mx(px(10.))
        .px(px(10.))
        .py(px(9.))
        .rounded(px(8.))
        .cursor_pointer()
        .flex()
        .flex_col()
        .gap(px(2.))
        .hover(|s| s.bg(side_hover()))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(8.))
                .child(serif(chat.tag.clone(), 16.5, ink()))
                .child(div().flex_1())
                .when_unread(chat.unread),
        )
        .child(
            div()
                .text_size(px(12.))
                .line_height(relative(1.4))
                .text_color(muted())
                .child(chat.tagline.clone()),
        )
        .on_click(cx.listener(move |this, _, window, cx| {
            this.select_chat(index, window, cx)
        }));
    if active {
        row = row.bg(side_active());
    }
    row
}

pub fn room_head(chat: &Chat) -> Div {
    div()
        .flex_shrink_0()
        .px(px(40.))
        .pt(px(32.))
        .child(
            div()
                .flex()
                .items_end()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(4.))
                                .child(micro_upper("chat"))
                                .child(micro("·"))
                                .child(
                                    div()
                                        .font_family(MONO)
                                        .text_size(px(9.5))
                                        .text_color(muted())
                                        .child(chat.tag.clone()),
                                ),
                        )
                        .child(
                            div()
                                .mt(px(4.))
                                .flex()
                                .items_baseline()
                                .gap(px(2.))
                                .child(serif("#", 30., faint()))
                                .child(serif(chat.id.clone(), 30., ink())),
                        ),
                )
                .child(div().flex_1())
                .child(micro(chat.tagline.clone())),
        )
}

pub fn tabs(chat: &Chat, tab: TabId, version: usize, cx: &mut Context<DuckApp>) -> impl IntoElement {
    let labels = [
        (TabId::Chat, format!("chat {}", chat.msgs.len())),
        (TabId::Canvas, format!("canvas v{version}")),
        (TabId::Files, format!("files {}", chat.watched.len())),
        (TabId::Explain, "explain".to_string()),
        (TabId::Page, "page v2".to_string()),
    ];

    let mut bar = TabBar::new("room-tabs")
        .underline()
        .selected_index(tab.index())
        .gap(px(22.))
        .border_color(rule())
        .bg(paper())
        .h(px(40.))
        .px(px(40.));
    for (id, label) in labels {
        let mut item = Tab::new()
            .label(label.to_uppercase())
            .font_family(MONO)
            .text_size(px(10.))
            .h(px(40.))
            .text_color(if id == tab { ink() } else { muted() });
        if id == tab {
            item = item.font_weight(FontWeight::MEDIUM);
        }
        bar = bar.child(item);
    }
    bar.on_click(cx.listener(|this, ix: &usize, _, cx| {
        this.goto_tab(TabId::ALL[(*ix).min(TabId::ALL.len() - 1)], cx)
    }))
}

pub fn working_strip(chat: &Chat) -> Div {
    let reads = if chat.watched.is_empty() {
        "nothing watched yet".to_string()
    } else {
        format!("the room reads {}", chat.watched.join(" · "))
    };
    div().h(px(30.)).flex_shrink_0().px(px(40.)).flex().items_center().child(
        div()
            .w_full()
            .flex()
            .justify_center()
            .child(
                div()
                    .w(px(COL_W))
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .child(bullet(accent()))
                    .child(mono(reads, 10.5, muted()))
                    .child(div().flex_1())
                    .child(micro(format!("{} watched", chat.watched.len()))),
            ),
    )
}

pub fn composer(
    input: &Entity<InputState>,
    chat: &Chat,
    focused: bool,
    can_send: bool,
    cx: &mut Context<DuckApp>,
) -> Div {
    let _ = chat;
    div()
        .flex_shrink_0()
        .px(px(40.))
        .pt(px(10.))
        .flex()
        .flex_col()
        .child(
            div().w_full().flex().justify_center().child(
                div()
                    .w(px(COL_W))
                    .rounded(px(10.))
                    .border_1()
                    .border_color(if focused { muted() } else { rule() })
                    .bg(card_bg())
                    .px(px(14.))
                    .py(px(7.))
                    .flex()
                    .items_center()
                    .gap(px(10.))
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, _, window, cx| this.focus_composer(window, cx)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .child(Input::new(input).appearance(false).text_size(px(14.))),
                    )
                    .child(
                        div()
                            .id("send")
                            .px(px(8.))
                            .py(px(4.))
                            .rounded(px(6.))
                            .cursor_pointer()
                            .font_family(MONO)
                            .text_size(px(10.))
                            .text_color(if can_send { ink() } else { faint() })
                            .hover(|s| s.bg(paper2()))
                            .child("send ⏎")
                            .on_click(cx.listener(|this, _, window, cx| this.send(window, cx))),
                    ),
            ),
        )
        .child(
            div().mt(px(7.)).flex().justify_center().child(
                div().w(px(COL_W)).child(micro(
                    "@ mention a duck · /files watch list · /files name.md pick a file · ⏎ send",
                )),
            ),
        )
}

pub fn status_bar(chat: &Chat, tab: TabId, cx: &mut Context<DuckApp>) -> impl IntoElement {
    let _ = (chat, tab);
    StatusBar::new()
        .left(
            div()
                .flex()
                .items_center()
                .gap(px(6.))
                .child(dot(4., faint()))
                .child(micro(format!(".rubber-duck · #{}", chat.id))),
        )
        .right(
            div()
                .id("keys-hint")
                .px(px(6.))
                .py(px(2.))
                .rounded(px(4.))
                .cursor_pointer()
                .hover(|s| s.bg(paper2()))
                .child(micro("? keys"))
                .on_click(cx.listener(|this, _, _, cx| this.toggle_help(cx))),
        )
        .bg(paper())
        .border_color(rule())
        .h(px(28.))
}

pub fn help(cx: &mut Context<DuckApp>) -> impl IntoElement {
    let rows = [
        ("j / k", "scroll the column"),
        ("g / G", "top / bottom"),
        ("h / l", "previous / next tab"),
        ("1 … 5", "switch room"),
        ("[ / ]", "canvas version"),
        ("e", "open or close the hidden notes"),
        ("v", "show or hide the diff"),
        ("/", "compose"),
        ("?", "this card"),
        ("q", "quit"),
    ];
    let mut card = div()
        .w(px(470.))
        .rounded(px(14.))
        .border_1()
        .border_color(rule())
        .bg(paper())
        .p(px(22.))
        .flex()
        .flex_col()
        .gap(px(9.))
        .child(serif("keys", 22., ink()));
    for (key, desc) in rows {
        card = card.child(
            div()
                .flex()
                .items_center()
                .gap(px(14.))
                .child(div().w(px(56.)).child(Kbd::label(key)))
                .child(div().text_size(px(13.5)).text_color(body_ink()).child(desc)),
        );
    }
    card = card.child(div().mt(px(4.)).child(micro("esc closes · nothing is persisted")));

    div()
        .id("help-overlay")
        .absolute()
        .top(px(0.))
        .left(px(0.))
        .w_full()
        .h_full()
        .flex()
        .items_center()
        .justify_center()
        .bg(hsla(0., 0., 0., 0.14))
        .child(card)
        .on_click(cx.listener(|this, _, _, cx| this.toggle_help(cx)))
}

/// `.when_unread` is a tiny helper to keep `chat_row` readable.
trait UnreadDot {
    fn when_unread(self, unread: bool) -> Self;
}

impl UnreadDot for Div {
    fn when_unread(self, unread: bool) -> Self {
        if unread {
            self.child(dot(5., accent()))
        } else {
            self
        }
    }
}
