//! Small drawing primitives shared by the shell, the thread and the panels.
//! Everything here is a plain GPUI div with the paper palette applied; the kit
//! components are used where a real control is needed (tabs, input, kbd,
//! status bar, icons, scrollbars).

use gpui_kit::component::*;
use gpui_kit::*;

use crate::theme::*;

pub fn hrule() -> Div {
    div().h(px(1.)).w_full().flex_shrink_0().bg(rule())
}

pub fn micro(text: impl Into<String>) -> Div {
    div()
        .font_family(MONO)
        .text_size(px(9.5))
        .line_height(relative(1.5))
        .text_color(faint())
        .child(text.into())
}

pub fn micro_upper(text: impl Into<String>) -> Div {
    micro(text.into().to_uppercase())
}

pub fn micro_ink(text: impl Into<String>) -> Div {
    div()
        .font_family(MONO)
        .text_size(px(9.5))
        .line_height(relative(1.5))
        .text_color(ink())
        .child(text.into())
}

pub fn label(text: impl Into<String>) -> Div {
    div()
        .font_family(MONO)
        .text_size(px(10.5))
        .text_color(muted())
        .child(text.into())
}

pub fn mono(text: impl Into<String>, size: f32, color: Hsla) -> Div {
    div()
        .font_family(MONO)
        .text_size(px(size))
        .text_color(color)
        .child(text.into())
}

pub fn serif(text: impl Into<String>, size: f32, color: Hsla) -> Div {
    div()
        .font_family(SERIF)
        .text_size(px(size))
        .line_height(relative(1.18))
        .text_color(color)
        .child(text.into())
}

pub fn prose(text: impl Into<String>) -> Div {
    div()
        .max_w(px(600.))
        .text_size(px(15.))
        .line_height(relative(1.66))
        .text_color(ink())
        .child(text.into())
}

pub fn prose_muted(text: impl Into<String>) -> Div {
    div()
        .max_w(px(600.))
        .text_size(px(14.5))
        .line_height(relative(1.62))
        .text_color(muted())
        .child(text.into())
}

pub fn dot(size: f32, color: Hsla) -> Div {
    div()
        .w(px(size))
        .h(px(size))
        .flex_shrink_0()
        .rounded_full()
        .bg(color)
}

pub fn bullet(color: Hsla) -> Div {
    dot(5., color)
}

pub fn avatar(agent: &Agent, size: f32) -> Div {
    div()
        .w(px(size))
        .h(px(size))
        .flex_shrink_0()
        .rounded(px(size * 0.27))
        .bg(c(agent.soft))
        .flex()
        .items_center()
        .justify_center()
        .font_family(MONO)
        .text_size(px(size * 0.38))
        .text_color(c(agent.color))
        .child(agent.initials.to_string())
}

pub fn keycap(text: impl Into<String>) -> Div {
    div()
        .px(px(5.))
        .py(px(2.))
        .rounded(px(4.))
        .border_1()
        .border_color(rule())
        .bg(paper2())
        .font_family(MONO)
        .text_size(px(9.5))
        .text_color(muted())
        .child(text.into())
}

pub fn icon(name: IconName, size: f32, color: Hsla) -> Icon {
    Icon::new(name)
        .w(px(size))
        .h(px(size))
        .text_color(color)
}

/// A mono code line, with a trailing `//` comment set in italic faint.
pub fn code_line(line: &str, size: f32) -> Div {
    let line = line.replace('\t', "    ");
    let (code, comment) = match line.find("//") {
        Some(i) => (line[..i].to_string(), Some(line[i..].to_string())),
        None => (line, None),
    };
    let mut row = div()
        .flex()
        .items_start()
        .whitespace_nowrap()
        .font_family(MONO)
        .text_size(px(size))
        .line_height(relative(1.55))
        .text_color(body_ink())
        .child(code);
    if let Some(comment) = comment {
        row = row.child(div().italic().text_color(faint()).child(comment));
    }
    row
}

pub fn code_card(
    label: Option<&str>,
    note: Option<&str>,
    title: Option<&str>,
    lines: &[String],
) -> Div {
    let mut card = div()
        .mt(px(12.))
        .w_full()
        .overflow_hidden()
        .rounded(px(8.))
        .bg(code_bg())
        .px(px(14.))
        .py(px(12.))
        .flex()
        .flex_col()
        .gap(px(2.));
    if label.is_some() || note.is_some() {
        let mut head = div().flex().items_center().gap(px(10.)).mb(px(7.));
        if let Some(label) = label {
            head = head.child(micro_upper(label));
        }
        head = head.child(div().flex_1());
        if let Some(note) = note {
            head = head.child(micro(note));
        }
        card = card.child(head);
    }
    if let Some(title) = title {
        card = card.child(
            div()
                .mb(px(7.))
                .font_family(MONO)
                .text_size(px(10.))
                .text_color(faint())
                .child(title.to_string()),
        );
    }
    for line in lines {
        card = card.child(code_line(line, 11.5));
    }
    card
}

pub fn table_view(t: &crate::data::Table) -> Div {
    let mut col = div().mt(px(12.)).w_full().flex().flex_col();
    let mut head = div().flex().w_full().py(px(6.)).border_b_1().border_color(rule());
    for cell in &t.cols {
        head = head.child(
            div()
                .flex_1()
                .font_family(MONO)
                .text_size(px(9.5))
                .text_color(faint())
                .child(cell.to_uppercase()),
        );
    }
    col = col.child(head);
    let rows = t.rows.len();
    for (i, row) in t.rows.iter().enumerate() {
        let mut r = div().flex().w_full().py(px(9.)).items_start();
        if i + 1 < rows {
            r = r.border_b_1().border_color(rule());
        }
        for (ci, cell) in row.iter().enumerate() {
            r = r.child(
                div()
                    .flex_1()
                    .text_size(px(13.5))
                    .line_height(relative(1.45))
                    .text_color(if ci == 0 { muted() } else { ink() })
                    .child(cell.clone()),
            );
        }
        col = col.child(r);
    }
    col
}

fn lane(label: &str, cells: Vec<Div>) -> Div {
    let mut row = div().flex().items_center().gap(px(8.));
    row = row.child(
        div()
            .w(px(88.))
            .font_family(MONO)
            .text_size(px(9.5))
            .text_color(faint())
            .child(label.to_string()),
    );
    for cell in cells {
        row = row.child(cell);
    }
    row
}

fn figure_cell(text: &str, filled: bool) -> Div {
    let mut d = div()
        .w(px(54.))
        .py(px(5.))
        .rounded(px(6.))
        .flex()
        .items_center()
        .justify_center()
        .font_family(MONO)
        .text_size(px(12.));
    d = if filled {
        d.bg(paper2()).text_color(ink())
    } else {
        d.text_color(body_ink())
    };
    d.child(text.to_string())
}

/// Four items above two lanes: the walk hands you both on the same step.
pub fn figure_loop(caption: &str) -> Div {
    let items = ["3", "7", "10", "14"];
    let positions = ["0", "1", "2", "3"];
    let mut col = div().mt(px(14.)).w_full().flex().flex_col().gap(px(7.));
    col = col.child(lane(
        "items",
        items.iter().map(|v| figure_cell(v, true)).collect(),
    ));
    col = col.child(lane(
        "position i",
        positions.iter().map(|v| figure_cell(v, false)).collect(),
    ));
    col = col.child(lane(
        "value v",
        items.iter().map(|v| figure_cell(v, false)).collect(),
    ));
    col = col.child(div().mt(px(3.)).child(micro_upper(caption)));
    col
}

/// Four slots, two collisions: one value in, one drawer out.
pub fn figure_shelf(caption: &str) -> Div {
    let walked = ["3", "7", "10", "14"];
    let drawers = [("0", "—"), ("1", "—"), ("2", "10 · 14"), ("3", "3 · 7")];

    let mut walk = div().flex().items_center().gap(px(6.));
    walk = walk.child(
        div()
            .w(px(88.))
            .font_family(MONO)
            .text_size(px(9.5))
            .text_color(faint())
            .child("walked"),
    );
    for (i, v) in walked.iter().enumerate() {
        if i > 0 {
            walk = walk.child(mono("→", 11., faint()));
        }
        walk = walk.child(figure_cell(v, true));
    }

    let mut shelf = div().flex().items_center().gap(px(6.));
    shelf = shelf.child(
        div()
            .w(px(88.))
            .font_family(MONO)
            .text_size(px(9.5))
            .text_color(faint())
            .child("shelf"),
    );
    for (slot, value) in drawers {
        shelf = shelf.child(
            div()
                .flex_1()
                .rounded(px(6.))
                .bg(paper2())
                .px(px(9.))
                .py(px(6.))
                .flex()
                .items_center()
                .gap(px(8.))
                .child(mono(slot, 10., faint()))
                .child(mono(value, 11.5, ink())),
        );
    }

    let mut col = div().mt(px(14.)).w_full().flex().flex_col().gap(px(8.));
    col = col.child(walk).child(shelf);
    col = col.child(div().mt(px(3.)).child(micro_upper(caption)));
    col
}

pub fn figure_named(kind: &str, caption: &str) -> Div {
    if kind.contains("shelf") {
        figure_shelf(caption)
    } else {
        figure_loop(caption)
    }
}
