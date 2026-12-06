//! The duck-owned tabs: canvas, files, explain, page. Same reading column as
//! the thread; the accent stays out of these surfaces except where the product
//! already spends it.

use std::collections::HashMap;

use gpui_kit::component::*;
use gpui_kit::*;

use crate::app::{DuckApp, COL_W};
use crate::data::{Chat, Comp, Page, RepoMeta};
use crate::theme::*;
use crate::thread::hidden_body_view;
use crate::ui::*;

pub fn canvas(chat: &Chat, version: usize) -> Div {
    let c = &chat.canvas;
    let version = version.clamp(1, c.times.len().max(1));
    let comps: Vec<&Comp> = c.comps.iter().filter(|comp| comp.since <= version).collect();
    let time = c.times.get(version - 1).cloned().unwrap_or_default();

    let mut col = div()
        .w(px(COL_W))
        .pt(px(34.))
        .pb(px(60.))
        .flex()
        .flex_col();

    col = col.child(micro_upper("canvas"));
    col = col.child(
        div()
            .mt(px(10.))
            .max_w(px(640.))
            .child(serif(c.title.clone(), 32., ink())),
    );
    col = col.child(div().mt(px(12.)).child(prose_muted(c.deck.clone())));

    // The glance: what this canvas holds, at a glance.
    let mut cells = div().mt(px(14.)).flex().items_start().gap(px(26.));
    for (i, comp) in comps.iter().enumerate() {
        cells = cells.child(
            div()
                .flex()
                .flex_col()
                .gap(px(3.))
                .child(micro(format!("{:02}", i + 1)))
                .child(
                    div()
                        .font_family(MONO)
                        .text_size(px(10.5))
                        .text_color(ink())
                        .child(comp.kicker.clone()),
                ),
        );
    }
    col = col.child(
        div()
            .mt(px(22.))
            .w_full()
            .rounded(px(12.))
            .border_1()
            .border_color(rule())
            .bg(card_bg())
            .p(px(16.))
            .flex()
            .flex_col()
            .child(
                div()
                    .flex()
                    .items_center()
                    .child(micro_upper("glance"))
                    .child(div().flex_1())
                    .child(micro("canvas duck")),
            )
            .child(cells)
            .child(
                div()
                    .mt(px(14.))
                    .flex()
                    .items_center()
                    .child(micro(format!(
                        "{} components · v{} · rebuilt {}",
                        comps.len(),
                        version,
                        time
                    )))
                    .child(div().flex_1())
                    .child(micro(c.from.clone())),
            ),
    );

    for comp in &comps {
        let at = c.times.get(comp.since.saturating_sub(1)).cloned().unwrap_or_default();
        let stamp = micro(format!("v{} · {}", comp.since, at));
        match comp.kind.as_str() {
            "principle" => {
                let mut block = div()
                    .mt(px(34.))
                    .pl(px(16.))
                    .border_l(px(2.))
                    .border_color(rule())
                    .flex()
                    .flex_col()
                    .child(micro_upper(comp.kicker.clone()));
                if let Some(line) = &comp.line {
                    block = block.child(div().mt(px(8.)).child(serif(line.clone(), 30., ink())));
                }
                if let Some(cap) = &comp.cap {
                    block = block.child(div().mt(px(8.)).child(prose_muted(cap.clone())));
                }
                block = block.child(div().mt(px(10.)).child(stamp));
                col = col.child(block);
            }
            "figure" => {
                let mut block = div().mt(px(34.)).flex().flex_col();
                block = block.child(micro_upper(comp.kicker.clone()));
                if let Some(title) = &comp.title {
                    block = block.child(div().mt(px(6.)).child(serif(title.clone(), 19., ink())));
                }
                block = block.child(figure_named(
                    &comp.id,
                    comp.figcap.as_deref().unwrap_or("four items, two lanes"),
                ));
                block = block.child(div().mt(px(8.)).child(stamp));
                col = col.child(block);
            }
            "code" => {
                let mut block = div().mt(px(34.)).flex().flex_col();
                block = block.child(micro_upper(comp.kicker.clone()));
                if let Some(title) = &comp.title {
                    block = block.child(div().mt(px(6.)).child(serif(title.clone(), 19., ink())));
                }
                block = block.child(code_card(None, None, None, &comp.lines));
                if let Some(cap) = &comp.cap {
                    block = block.child(div().mt(px(8.)).child(prose_muted(cap.clone())));
                }
                block = block.child(div().mt(px(8.)).child(stamp));
                col = col.child(block);
            }
            "hidden" => {
                let mut card = div()
                    .mt(px(34.))
                    .w_full()
                    .rounded(px(12.))
                    .bg(paper2())
                    .p(px(18.))
                    .flex()
                    .flex_col()
                    .gap(px(8.))
                    .child(micro_upper(comp.kicker.clone()));
                if let Some(title) = &comp.title {
                    card = card.child(serif(title.clone(), 20., ink()));
                }
                if let Some(body) = &comp.body {
                    card = card.child(hidden_body_view(body));
                }
                card = card.child(stamp);
                col = col.child(card);
            }
            _ => {}
        }
    }

    col.child(hrule().mt(px(34.))).child(
        div()
            .mt(px(12.))
            .flex()
            .items_center()
            .child(micro(c.from.clone()))
            .child(div().flex_1())
            .child(micro(format!(
                "v{} · rebuilt {} · {} components",
                version,
                time,
                comps.len()
            ))),
    )
}

pub fn files(chat: &Chat, repo: &HashMap<String, RepoMeta>, cx: &mut Context<DuckApp>) -> Div {
    let watching = chat.watched.len();
    let mut col = div()
        .w(px(COL_W))
        .pt(px(34.))
        .pb(px(60.))
        .flex()
        .flex_col();

    col = col.child(micro_upper(format!(
        "file watcher · {watching} watching · 0 paused"
    )));
    col = col.child(
        div()
            .mt(px(10.))
            .child(serif("Watched by the duck.", 32., ink())),
    );
    col = col.child(div().mt(px(12.)).child(prose_muted(
        "A watched file is read before a reply and looked at again after a change. The list belongs to the thread, not to a popup.",
    )));

    col = col.child(div().mt(px(26.)).child(micro_upper("watching")));
    for name in &chat.watched {
        let meta = repo.get(name);
        let id = name.clone();
        col = col.child(
            div()
                .mt(px(4.))
                .w_full()
                .py(px(11.))
                .border_b_1()
                .border_color(rule())
                .flex()
                .items_center()
                .gap(px(12.))
                .child(icon(IconName::FileText, 14., muted()))
                .child(
                    div()
                        .text_size(px(14.5))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(ink())
                        .child(name.clone()),
                )
                .child(micro(meta.map(|m| m.dir.clone()).unwrap_or_default()))
                .child(div().flex_1())
                .child(micro("watching"))
                .child(micro(meta.map(|m| m.when.clone()).unwrap_or_default()))
                .child(
                    div()
                        .id(format!("stop-{id}"))
                        .px(px(6.))
                        .py(px(2.))
                        .rounded(px(4.))
                        .cursor_pointer()
                        .hover(|s| s.bg(paper2()))
                        .child(micro("stop"))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.unwatch(&id, cx);
                        })),
                ),
        );
    }
    if chat.watched.is_empty() {
        col = col.child(div().mt(px(8.)).child(micro("nothing watched yet")));
    }

    let mut others: Vec<(&String, &RepoMeta)> = repo
        .iter()
        .filter(|(name, _)| !chat.watched.contains(name))
        .collect();
    others.sort_by(|a, b| a.0.cmp(b.0));
    if !others.is_empty() {
        col = col.child(div().mt(px(30.)).child(micro_upper("in the repo")));
        for (name, meta) in others {
            let id = name.clone();
            col = col.child(
                div()
                    .mt(px(4.))
                    .w_full()
                    .py(px(11.))
                    .border_b_1()
                    .border_color(rule())
                    .flex()
                    .items_center()
                    .gap(px(12.))
                    .child(icon(IconName::FileText, 14., faint()))
                    .child(
                        div()
                            .text_size(px(14.5))
                            .text_color(muted())
                            .child(name.clone()),
                    )
                    .child(micro(meta.dir.clone()))
                    .child(div().flex_1())
                    .child(micro(meta.when.clone()))
                    .child(
                        div()
                            .id(format!("add-{id}"))
                            .px(px(6.))
                            .py(px(2.))
                            .rounded(px(4.))
                            .cursor_pointer()
                            .hover(|s| s.bg(paper2()))
                            .child(micro("add"))
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.watch(&id, cx);
                            })),
                    ),
            );
        }
    }

    col.child(div().mt(px(22.)).child(micro(
        "/files name.md · add one by name from the composer",
    )))
}

pub fn explain(chat: &Chat) -> Div {
    let e = &chat.explain;
    let mut col = div()
        .w(px(COL_W))
        .pt(px(34.))
        .pb(px(60.))
        .flex()
        .flex_col();
    col = col.child(micro_upper("explain"));
    col = col.child(
        div()
            .mt(px(10.))
            .max_w(px(640.))
            .child(serif(e.title.clone(), 32., ink())),
    );
    col = col.child(div().mt(px(12.)).child(prose(e.lede.clone())));

    for block in &e.body {
        match block {
            crate::data::ExplainBlock::H3 { text } => {
                col = col.child(div().mt(px(28.)).child(serif(text.clone(), 19., ink())));
            }
            crate::data::ExplainBlock::P { text } => {
                col = col.child(div().mt(px(10.)).child(prose(text.clone())));
            }
            crate::data::ExplainBlock::Ul { items } => {
                let mut ul = div().mt(px(10.)).flex().flex_col().gap(px(7.));
                for item in items {
                    ul = ul.child(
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
                                    .child(item.clone()),
                            ),
                    );
                }
                col = col.child(ul);
            }
            crate::data::ExplainBlock::Note { text } => {
                col = col.child(
                    div()
                        .mt(px(22.))
                        .pl(px(14.))
                        .border_l(px(2.))
                        .border_color(rule())
                        .max_w(px(600.))
                        .text_size(px(13.5))
                        .italic()
                        .line_height(relative(1.6))
                        .text_color(muted())
                        .child(text.clone()),
                );
            }
        }
    }
    col
}

pub fn page(page: &Page) -> Div {
    let mut col = div()
        .w(px(COL_W))
        .pt(px(34.))
        .pb(px(60.))
        .flex()
        .flex_col();

    col = col.child(
        div()
            .flex()
            .items_center()
            .child(micro_upper(page.eyebrow.clone()))
            .child(div().flex_1())
            .child(micro(format!("{} · {}", page.version, page.frame_url))),
    );
    col = col.child(
        div()
            .mt(px(10.))
            .max_w(px(640.))
            .child(serif(page.title.clone(), 32., ink())),
    );
    col = col.child(div().mt(px(12.)).child(prose_muted(page.deck.clone())));

    col = col.child(hrule().mt(px(22.)));
    col = col.child(
        div()
            .mt(px(20.))
            .flex()
            .items_center()
            .gap(px(10.))
            .child(
                div()
                    .px(px(6.))
                    .py(px(2.))
                    .rounded(px(4.))
                    .bg(paper2())
                    .font_family(MONO)
                    .text_size(px(10.))
                    .text_color(ink())
                    .child(page.method.clone()),
            )
            .child(mono(page.path.clone(), 13., ink()))
            .child(micro(page.stable.clone())),
    );

    col = col.child(div().mt(px(24.)).child(micro_upper("params")));
    col = col.child(table_view(&page.params));

    col = col.child(div().mt(px(24.)).child(micro_upper("response")));
    col = col.child(code_card(None, None, None, &page.response));
    col = col.child(div().mt(px(8.)).child(micro(page.hint.clone())));

    col = col.child(hrule().mt(px(26.)));
    col = col.child(div().mt(px(18.)).child(micro_upper(page.rate.kicker.clone())));
    col = col.child(div().mt(px(6.)).child(prose_muted(page.rate.text.clone())));

    let mut reads = div().mt(px(12.)).flex().items_center().gap(px(6.));
    for (i, read) in page.figure.reads.iter().enumerate() {
        if i > 0 {
            reads = reads.child(mono("→", 11., faint()));
        }
        reads = reads.child(
            div()
                .px(px(8.))
                .py(px(4.))
                .rounded(px(5.))
                .bg(paper2())
                .font_family(MONO)
                .text_size(px(10.5))
                .text_color(body_ink())
                .child(read.clone()),
        );
    }
    col = col
        .child(div().mt(px(22.)).child(micro_upper("figure")))
        .child(reads)
        .child(div().mt(px(8.)).child(micro(page.figure.caption.clone())))
        .child(div().mt(px(2.)).child(micro(page.figure.figcap.clone())));

    col
}
