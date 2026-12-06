//! The thread: system notes, your turns, the duck's edit cards, agent prose and
//! every block kind the fixture carries. One reading column, cards only where
//! the object is real (an edit, a code block, a diagram, a source).

use std::collections::HashSet;

use gpui_kit::component::*;
use gpui_kit::*;

use crate::app::{DuckApp, TabId, COL_W};
use crate::data::{Block, Chat, Hidden, HiddenBody, Item, Message, Source, Table};
use crate::theme::*;
use crate::ui::*;

pub fn render(
    chat: &Chat,
    hidden_open: &HashSet<String>,
    diff_open: bool,
    cx: &mut Context<DuckApp>,
) -> Div {
    let mut col = div()
        .w(px(COL_W))
        .pt(px(26.))
        .pb(px(48.))
        .flex()
        .flex_col();
    for (i, msg) in chat.msgs.iter().enumerate() {
        let key = format!("{}#{i}", chat.id);
        col = col.child(message(msg, &key, hidden_open.contains(&key), diff_open, cx));
    }
    col
}

fn message(
    msg: &Message,
    key: &str,
    hidden_open: bool,
    diff_open: bool,
    cx: &mut Context<DuckApp>,
) -> Div {
    match msg.kind.as_str() {
        "system" => div()
            .w_full()
            .py(px(10.))
            .flex()
            .justify_center()
            .child(
                div()
                    .max_w(px(560.))
                    .text_align(TextAlign::Center)
                    .font_family(MONO)
                    .text_size(px(10.))
                    .line_height(relative(1.6))
                    .text_color(faint())
                    .child(msg.text.clone().unwrap_or_default()),
            ),
        "you" => {
            let mut col = div().w_full().pt(px(22.)).flex().flex_col().items_end();
            col = col.child(micro(format!(
                "you · {}",
                msg.when.clone().unwrap_or_default()
            )));
            col = col.child(
                div()
                    .mt(px(6.))
                    .max_w(px(560.))
                    .rounded(px(12.))
                    .bg(paper2())
                    .px(px(14.))
                    .py(px(10.))
                    .text_size(px(14.5))
                    .line_height(relative(1.6))
                    .text_color(ink())
                    .child(msg.text.clone().unwrap_or_default()),
            );
            if !msg.refs.is_empty() {
                col = col.child(refs_row(&msg.refs, cx));
            }
            col
        }
        "edit" => edit_card(msg, diff_open, cx),
        "agent" => {
            if let Some(hidden) = &msg.hidden {
                hidden_strip(hidden, key, hidden_open, cx)
            } else {
                agent_message(msg, cx)
            }
        }
        _ => div(),
    }
}

fn agent_message(msg: &Message, cx: &mut Context<DuckApp>) -> Div {
    let a = agent(msg.agent.as_deref().unwrap_or("duck"));
    let mut col = div().w_full().pt(px(24.)).flex().flex_col();
    col = col.child(header(a, msg.when.as_deref()));

    if let Some(text) = &msg.text {
        col = col.child(div().mt(px(8.)).child(prose(text.clone())));
    }
    if let Some(source) = &msg.source {
        col = col.child(source_card(source));
    }
    for block in &msg.blocks {
        col = col.child(block_view(block));
    }
    if let Some(figure) = &msg.figure {
        col = col.child(figure_named(
            figure,
            msg.figcap.as_deref().unwrap_or("four items, two lanes"),
        ));
    }
    if let Some(blurb) = &msg.blurb {
        col = col.child(div().mt(px(8.)).child(prose_muted(blurb.clone())));
    }
    if !msg.variants.is_empty() {
        for variant in &msg.variants {
            col = col.child(variant_row(variant));
        }
    }
    if !msg.replies.is_empty() {
        col = col.child(replies(&msg.replies));
    }
    if let Some(cmd) = &msg.cmd {
        let tab = cmd.tab.clone();
        col = col.child(
            div()
                .id(format!("cmd-{}", cmd.cmd))
                .mt(px(12.))
                .flex()
                .items_center()
                .gap(px(8.))
                .cursor_pointer()
                .child(
                    div()
                        .px(px(6.))
                        .py(px(2.))
                        .rounded(px(4.))
                        .bg(paper2())
                        .font_family(MONO)
                        .text_size(px(10.5))
                        .text_color(ink())
                        .child(cmd.cmd.clone()),
                )
                .child(micro(cmd.label.clone()))
                .on_click(cx.listener(move |this, _, _, cx| this.goto_tab_str(&tab, cx))),
        );
    }
    if let Some(foot) = &msg.foot {
        col = col.child(
            div()
                .mt(px(8.))
                .max_w(px(600.))
                .text_size(px(13.5))
                .italic()
                .line_height(relative(1.55))
                .text_color(muted())
                .child(foot.clone()),
        );
    }
    if !msg.refs.is_empty() {
        col = col.child(refs_row(&msg.refs, cx));
    }
    col
}

fn header(a: &Agent, when: Option<&str>) -> Div {
    let mut row = div()
        .flex()
        .items_center()
        .gap(px(10.))
        .child(avatar(a, 26.))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(8.))
                .child(
                    div()
                        .text_size(px(13.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(ink())
                        .child(a.name.to_string()),
                )
                .child(micro_upper(a.role)),
        )
        .child(div().flex_1());
    if let Some(when) = when {
        row = row.child(micro(when.to_string()));
    }
    row
}

fn edit_card(msg: &Message, diff_open: bool, cx: &mut Context<DuckApp>) -> Div {
    let a = agent(msg.agent.as_deref().unwrap_or("duck"));
    let mut col = div().w_full().pt(px(24.)).flex().flex_col();
    col = col.child(header(a, msg.when.as_deref()));

    let mut card = div()
        .mt(px(10.))
        .w_full()
        .rounded(px(12.))
        .border_1()
        .border_color(rule())
        .bg(card_bg())
        .p(px(18.))
        .flex()
        .flex_col();

    if let Some(title) = &msg.title {
        card = card.child(serif(title.clone(), 21., ink()));
    }
    if let Some(blurb) = &msg.blurb {
        card = card.child(
            div()
                .mt(px(7.))
                .child(prose_muted(blurb.clone())),
        );
    }

    let mut meta = div().mt(px(14.)).flex().items_center().gap(px(10.));
    if let Some(file) = &msg.file {
        meta = meta.child(
            div()
                .font_family(MONO)
                .text_size(px(10.5))
                .text_color(ink())
                .child(file.clone()),
        );
    }
    if let Some(stat) = &msg.stat {
        let mut parts = stat.split(' ');
        if let Some(added) = parts.next() {
            meta = meta.child(mono(added.to_string(), 10.5, accent()));
        }
        if let Some(removed) = parts.next() {
            meta = meta.child(mono(removed.to_string(), 10.5, del()));
        }
    }
    meta = meta.child(div().flex_1());
    if !msg.diff.is_empty() {
        meta = meta.child(
            div()
                .id("toggle-diff")
                .px(px(6.))
                .py(px(2.))
                .rounded(px(4.))
                .cursor_pointer()
                .hover(|s| s.bg(paper2()))
                .child(micro(if diff_open { "hide diff" } else { "show diff" }))
                .on_click(cx.listener(|this, _, _, cx| {
                    this.diff_open = !this.diff_open;
                    cx.notify();
                })),
        );
    }
    card = card.child(meta);

    if diff_open && !msg.diff.is_empty() {
        let mut rows = div()
            .mt(px(12.))
            .w_full()
            .overflow_hidden()
            .rounded(px(8.))
            .bg(code_bg())
            .py(px(8.))
            .flex()
            .flex_col();
        for (kind, line) in &msg.diff {
            rows = rows.child(diff_row(kind, line));
        }
        card = card.child(rows);
    }

    if let Some(foot) = &msg.foot {
        card = card.child(
            div()
                .mt(px(10.))
                .text_size(px(13.))
                .italic()
                .text_color(muted())
                .child(foot.clone()),
        );
    }

    col = col.child(card);
    if !msg.refs.is_empty() {
        col = col.child(refs_row(&msg.refs, cx));
    }
    col
}

fn diff_row(kind: &str, line: &str) -> Div {
    let line = line.replace('\t', "    ");
    let (color, bg) = match kind {
        "add" => (accent(), add_soft()),
        "del" => (del(), del_soft()),
        "hunk" => (faint(), paper2()),
        _ => (body_ink(), hsla(0., 0., 0., 0.)),
    };
    let mut row = div()
        .w_full()
        .overflow_hidden()
        .px(px(12.))
        .py(px(1.))
        .flex()
        .items_start()
        .bg(bg)
        .child(
            div()
                .whitespace_nowrap()
                .font_family(MONO)
                .text_size(px(11.5))
                .line_height(relative(1.55))
                .text_color(color)
                .child(line),
        );
    if kind == "hunk" {
        row = row.mt(px(5.)).mb(px(3.));
    }
    row
}

fn variant_row((code, note): &(String, String)) -> Div {
    div()
        .mt(px(10.))
        .flex()
        .items_start()
        .gap(px(14.))
        .child(
            div()
                .w(px(330.))
                .flex_shrink_0()
                .px(px(7.))
                .py(px(3.))
                .rounded(px(5.))
                .bg(paper2())
                .font_family(MONO)
                .text_size(px(11.5))
                .text_color(ink())
                .whitespace_nowrap()
                .child(code.clone()),
        )
        .child(
            div()
                .flex_1()
                .text_size(px(13.))
                .line_height(relative(1.55))
                .text_color(muted())
                .child(note.clone()),
        )
}

fn replies(replies: &[crate::data::Reply]) -> Div {
    let mut col = div()
        .mt(px(14.))
        .pl(px(14.))
        .border_l(px(1.))
        .border_color(rule())
        .flex()
        .flex_col()
        .gap(px(12.));
    for reply in replies {
        let (name, color) = if reply.who == "you" {
            ("you".to_string(), muted())
        } else {
            let a = agent(&reply.who);
            (a.name.to_string(), ink())
        };
        col = col.child(
            div()
                .flex()
                .flex_col()
                .gap(px(3.))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.))
                        .child(
                            div()
                                .text_size(px(12.5))
                                .font_weight(FontWeight::MEDIUM)
                                .text_color(color)
                                .child(name),
                        )
                        .child(micro(reply.when.clone())),
                )
                .child(
                    div()
                        .max_w(px(560.))
                        .text_size(px(13.5))
                        .line_height(relative(1.55))
                        .text_color(muted())
                        .child(reply.text.clone()),
                ),
        );
    }
    col
}

fn source_card(source: &Source) -> Div {
    let mut card = div()
        .mt(px(12.))
        .max_w(px(640.))
        .rounded(px(10.))
        .bg(code_bg())
        .px(px(14.))
        .py(px(12.))
        .flex()
        .flex_col()
        .gap(px(7.))
        .child(micro_upper(format!("{} · {}", source.domain, source.path)))
        .child(
            div()
                .text_size(px(13.5))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(ink())
                .child(source.head.clone()),
        )
        .child(
            div()
                .font_family(SERIF)
                .italic()
                .text_size(px(15.))
                .line_height(relative(1.6))
                .text_color(body_ink())
                .child(format!("“{}”", source.quote)),
        )
        .child(
            div()
                .font_family(MONO)
                .text_size(px(10.))
                .text_color(muted())
                .child(source.url.clone()),
        );
    if !source.code.is_empty() {
        let mut lines = div().mt(px(4.)).flex().flex_col().gap(px(2.));
        for line in &source.code {
            lines = lines.child(code_line(line, 11.));
        }
        card = card.child(lines);
    }
    card
}

fn hidden_strip(hidden: &Hidden, key: &str, open: bool, cx: &mut Context<DuckApp>) -> Div {
    let key = key.to_string();
    let mut wrap = div()
        .w_full()
        .mt(px(16.))
        .rounded(px(9.))
        .border_1()
        .border_color(rule())
        .bg(paper2())
        .flex()
        .flex_col()
        .overflow_hidden();

    let mut head = div()
        .id(format!("hidden-{key}"))
        .px(px(12.))
        .py(px(9.))
        .flex()
        .items_center()
        .gap(px(8.))
        .cursor_pointer()
        .child(icon(
            if open {
                IconName::ChevronDown
            } else {
                IconName::ChevronRight
            },
            13.,
            faint(),
        ))
        .child(micro_upper("hidden"))
        .child(
            div()
                .text_size(px(13.))
                .text_color(ink())
                .child(hidden.title.clone()),
        )
        .child(div().flex_1());
    if let Some(promise) = &hidden.promise {
        head = head.child(micro(promise.clone()));
    }
    head = head.child(keycap("e"));

    // The click target is the whole header.
    head = head.on_click(cx.listener({
        let key = key.clone();
        move |this, _, _, cx| this.toggle_key(&key, cx)
    }));

    wrap = wrap.child(head);

    if open {
        let body = &hidden.body;
        let mut inner = div().px(px(14.)).pb(px(14.)).flex().flex_col().gap(px(10.));
        if let Some(p) = &body.p {
            inner = inner.child(prose_muted(p.clone()));
        }
        if let Some(figcap) = &body.figcap {
            inner = inner.child(micro_upper(figcap.clone()));
        }
        if let Some(code) = &body.code {
            inner = inner.child(code_card(Some(&code.k), None, None, &code.lines));
        }
        if let Some(quote) = &body.quote {
            inner = inner.child(
                div()
                    .font_family(SERIF)
                    .italic()
                    .text_size(px(15.))
                    .line_height(relative(1.55))
                    .text_color(body_ink())
                    .child(format!("“{quote}”")),
            );
        }
        if let Some(table) = &body.table {
            inner = inner.child(table_view(table));
        }
        if let Some(fine) = &body.fine {
            inner = inner.child(micro(fine.clone()));
        }
        wrap = wrap.child(inner);
    }
    wrap
}

fn refs_row(refs: &[crate::data::Ref], cx: &mut Context<DuckApp>) -> Div {
    let mut row = div().mt(px(10.)).flex().items_center().gap(px(6.)).flex_wrap();
    for r in refs {
        if r.kind == "file" {
            let id = r.id.clone();
            row = row.child(
                div()
                    .id(format!("ref-{id}"))
                    .flex()
                    .items_center()
                    .gap(px(5.))
                    .px(px(7.))
                    .py(px(3.))
                    .rounded(px(5.))
                    .bg(paper2())
                    .cursor_pointer()
                    .hover(|s| s.bg(code_bg()))
                    .child(icon(IconName::FileText, 10., muted()))
                    .child(
                        div()
                            .font_family(MONO)
                            .text_size(px(10.))
                            .text_color(muted())
                            .child(id),
                    )
                    .on_click(cx.listener(|this, _, _, cx| this.goto_tab(TabId::Files, cx))),
            );
        } else {
            let a = agent(&r.id);
            row = row.child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(5.))
                    .px(px(7.))
                    .py(px(3.))
                    .rounded(px(5.))
                    .bg(paper2())
                    .child(dot(5., c(a.color)))
                    .child(
                        div()
                            .font_family(MONO)
                            .text_size(px(10.))
                            .text_color(muted())
                            .child(a.name.to_string()),
                    ),
            );
        }
    }
    row
}

pub fn block_view(block: &Block) -> Div {
    match block.kind.as_str() {
        "code" => code_card(
            block.label.as_deref(),
            block.note.as_deref(),
            block.title.as_deref(),
            &block.lines,
        ),
        "table" => {
            let mut col = div().mt(px(14.)).w_full().flex().flex_col();
            if let Some(title) = &block.title {
                col = col.child(serif(title.clone(), 18., ink()));
            }
            col = col.child(table_view(&Table {
                cols: block.cols.clone(),
                rows: block.rows.clone(),
            }));
            if let Some(cap) = &block.cap {
                col = col.child(div().mt(px(6.)).child(micro(cap.clone())));
            }
            col
        }
        "diagram" => {
            let mut row = div()
                .mt(px(12.))
                .w_full()
                .overflow_hidden()
                .rounded(px(10.))
                .border_1()
                .border_color(rule())
                .bg(card_bg())
                .px(px(14.))
                .py(px(14.))
                .flex()
                .flex_wrap()
                .items_center()
                .gap(px(10.));
            for (i, node) in block.nodes.iter().enumerate() {
                if i > 0 {
                    row = row.child(mono("→", 12., faint()));
                }
                row = row.child(
                    div()
                        .px(px(10.))
                        .py(px(6.))
                        .rounded(px(6.))
                        .bg(paper2())
                        .whitespace_nowrap()
                        .text_size(px(12.5))
                        .text_color(ink())
                        .child(node.clone()),
                );
            }
            let mut col = div().flex().flex_col().gap(px(8.)).child(row);
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        "mermaid" => code_card(
            Some("mermaid · source"),
            block.note.as_deref(),
            block.title.as_deref(),
            &block.lines,
        ),
        "image" => code_card(
            Some("image · ascii"),
            block.note.as_deref(),
            block.title.as_deref(),
            &block.lines,
        ),
        "stats" => {
            let mut row = div().mt(px(16.)).w_full().flex().gap(px(36.));
            for item in &block.items {
                if let Item::Stat { v, k } = item {
                    row = row.child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(4.))
                            .child(serif(v.clone(), 28., ink()))
                            .child(micro_upper(k.clone())),
                    );
                }
            }
            let mut col = div().flex().flex_col().gap(px(8.)).child(row);
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        "summary" => {
            let mut col = div().mt(px(16.)).max_w(px(640.)).flex().flex_col().gap(px(7.));
            if let Some(title) = &block.title {
                col = col.child(serif(title.clone(), 18., ink()));
            }
            for item in &block.items {
                if let Item::Text(text) = item {
                    col = col.child(
                        div()
                            .flex()
                            .items_start()
                            .gap(px(10.))
                            .child(mono("—", 12., faint()))
                            .child(
                                div()
                                    .max_w(px(580.))
                                    .text_size(px(14.5))
                                    .line_height(relative(1.6))
                                    .text_color(body_ink())
                                    .child(text.clone()),
                            ),
                    );
                }
            }
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        "grid" => {
            let mut grid = div().mt(px(16.)).w_full().flex().flex_wrap().gap(px(22.));
            for item in &block.items {
                if let Item::Pair { t, d } = item {
                    grid = grid.child(
                        div()
                            .w(px(310.))
                            .flex()
                            .flex_col()
                            .gap(px(4.))
                            .child(
                                div()
                                    .text_size(px(13.5))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(ink())
                                    .child(t.clone()),
                            )
                            .child(
                                div()
                                    .text_size(px(13.))
                                    .line_height(relative(1.5))
                                    .text_color(muted())
                                    .child(d.clone()),
                            ),
                    );
                }
            }
            let mut col = div().flex().flex_col().gap(px(8.)).child(grid);
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        "deck" => {
            let mut col = div().mt(px(16.)).max_w(px(640.)).flex().flex_col().gap(px(6.));
            if let Some(kicker) = &block.kicker {
                col = col.child(micro_upper(kicker.clone()));
            }
            if let Some(title) = &block.title {
                col = col.child(serif(title.clone(), 18., ink()));
            }
            if let Some(meta) = &block.meta {
                col = col.child(micro(meta.clone()));
            }
            let pct = block.pct.unwrap_or(0).min(100);
            col = col.child(
                div()
                    .mt(px(4.))
                    .h(px(4.))
                    .w(px(240.))
                    .rounded_full()
                    .bg(paper2())
                    .child(
                        div()
                            .h(px(4.))
                            .w(px(240. * pct as f32 / 100.))
                            .rounded_full()
                            .bg(ink()),
                    ),
            );
            for line in &block.lines {
                col = col.child(
                    div()
                        .text_size(px(14.))
                        .line_height(relative(1.55))
                        .text_color(muted())
                        .child(line.clone()),
                );
            }
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        "slides" => {
            let mut card = div()
                .mt(px(14.))
                .max_w(px(640.))
                .rounded(px(10.))
                .border_1()
                .border_color(rule())
                .bg(card_bg())
                .p(px(16.))
                .flex()
                .flex_col()
                .gap(px(6.));
            if let Some(kicker) = &block.kicker {
                card = card.child(micro_upper(kicker.clone()));
            }
            if let Some(title) = &block.title {
                card = card.child(serif(title.clone(), 20., ink()));
            }
            let mut foot = div().mt(px(6.)).flex().items_center().gap(px(10.));
            if let (Some(i), Some(n)) = (block.i, block.n) {
                foot = foot.child(micro(format!("{i} / {n}")));
            }
            if let Some(text) = &block.foot {
                foot = foot.child(micro(text.clone()));
            }
            card = card.child(foot);
            if let Some(cap) = &block.cap {
                card = card.child(micro(cap.clone()));
            }
            card
        }
        "video" => {
            let mut col = div().mt(px(16.)).max_w(px(640.)).flex().flex_col().gap(px(5.));
            let mut head = div().flex().items_center().gap(px(10.));
            if let Some(title) = &block.title {
                head = head.child(serif(title.clone(), 18., ink()));
            }
            if let Some(dur) = &block.dur {
                head = head.child(
                    div()
                        .px(px(6.))
                        .py(px(2.))
                        .rounded(px(4.))
                        .bg(paper2())
                        .font_family(MONO)
                        .text_size(px(10.))
                        .text_color(muted())
                        .child(dur.clone()),
                );
            }
            col = col.child(head);
            if let Some(meta) = &block.meta_line {
                col = col.child(micro(meta.clone()));
            }
            if let Some(cap) = &block.cap {
                col = col.child(
                    div()
                        .text_size(px(13.5))
                        .line_height(relative(1.55))
                        .text_color(muted())
                        .child(cap.clone()),
                );
            }
            col
        }
        "warning" => {
            let mut col = div()
                .mt(px(16.))
                .max_w(px(640.))
                .pl(px(14.))
                .border_l(px(2.))
                .border_color(warning())
                .flex()
                .flex_col()
                .gap(px(5.));
            if let Some(title) = &block.title {
                col = col.child(
                    div()
                        .text_size(px(14.5))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(ink())
                        .child(title.clone()),
                );
            }
            if let Some(text) = &block.text {
                col = col.child(
                    div()
                        .text_size(px(14.))
                        .line_height(relative(1.6))
                        .text_color(muted())
                        .child(text.clone()),
                );
            }
            if let Some(cap) = &block.cap {
                col = col.child(micro(cap.clone()));
            }
            col
        }
        other => code_card(
            Some(other),
            block.note.as_deref(),
            block.title.as_deref(),
            &block.lines,
        ),
    }
}

/// Hidden-body blocks are also used by the canvas deep dives.
pub fn hidden_body_view(body: &HiddenBody) -> Div {
    let mut col = div().flex().flex_col().gap(px(10.));
    if let Some(p) = &body.p {
        col = col.child(prose_muted(p.clone()));
    }
    if let Some(figcap) = &body.figcap {
        col = col.child(micro_upper(figcap.clone()));
    }
    if let Some(code) = &body.code {
        col = col.child(code_card(Some(&code.k), None, None, &code.lines));
    }
    if let Some(quote) = &body.quote {
        col = col.child(
            div()
                .font_family(SERIF)
                .italic()
                .text_size(px(15.))
                .line_height(relative(1.55))
                .text_color(body_ink())
                .child(format!("“{quote}”")),
        );
    }
    if let Some(table) = &body.table {
        col = col.child(table_view(table));
    }
    if let Some(fine) = &body.fine {
        col = col.child(micro(fine.clone()));
    }
    col
}
