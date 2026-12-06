use crate::app::Tab;
use crate::data::{fixture, Chat, Comp, Page};
use crate::text::{blank, line, truncate, wrap};
use crate::theme::*;
use crate::widgets::{figure, micro, numbered_code, plain_code, prose, reading, table};
use ratatui::text::{Line, Span};

fn heading(text: &str) -> Line<'static> {
    line(text.to_string(), bold(ink()))
}

fn kicker(text: &str) -> Line<'static> {
    micro(text)
}

fn meta(parts: &[&str]) -> Line<'static> {
    let mut spans = Vec::new();
    for (i, p) in parts.iter().enumerate() {
        if i > 0 {
            spans.push(Span::styled(" · ", faint()));
        }
        spans.push(Span::styled((*p).to_string(), faint()));
    }
    Line::from(spans)
}

pub fn canvas(chat: &Chat, width: usize, open_hidden: bool) -> Vec<Line<'static>> {
    let c = &chat.canvas;
    let read = reading(width);
    let mut out = vec![kicker("canvas"), heading(&c.title), blank()];
    out.extend(prose(&c.deck, read, muted()));
    out.push(meta(&[&c.from, &c.times.join(" → ")]));
    let glance = c
        .comps
        .iter()
        .find(|x| x.kind == "hidden")
        .and_then(|x| x.body.as_ref());
    // The first idea stays above the glance; the shape and the code follow it.
    // A 40-row terminal cannot show the whole canvas at once, and the glance is
    // the decision summary, so it is promoted above the figure.
    for comp in c.comps.iter().filter(|x| x.kind == "principle") {
        out.push(blank());
        out.extend(comp_lines(comp, width));
    }
    if let Some(body) = glance {
        out.push(blank());
        out.push(kicker("glance"));
        out.push(heading("If after 2 passes it still isn't clear"));
        if let Some(t) = &body.table {
            out.push(blank());
            out.extend(table(t, width));
        }
        if let Some(f) = &body.fine {
            out.push(blank());
            out.extend(prose(f, read, faint()));
        }
    }
    for comp in &c.comps {
        if comp.kind == "hidden" || comp.kind == "principle" {
            continue;
        }
        out.push(blank());
        out.extend(comp_lines(comp, width));
    }
    out.push(blank());
    if open_hidden {
        out.push(line("⋯ hide", muted()));
        if let Some(body) = glance {
            if let Some(p) = &body.p {
                out.extend(prose(p, read, ink()));
            }
            if let Some(f) = &body.fine {
                out.extend(prose(f, read, faint()));
            }
        }
    } else {
        out.push(line("⋯ Generated from 12 passes — show", muted()));
    }
    out
}

fn comp_lines(c: &Comp, width: usize) -> Vec<Line<'static>> {
    let read = reading(width);
    let mut out = Vec::new();
    out.push(kicker(&c.kicker.clone().unwrap_or_else(|| c.kind.clone())));
    match c.kind.as_str() {
        "principle" => {
            if let Some(l) = &c.line {
                out.push(heading(l));
            }
            if let Some(cap) = &c.cap {
                out.extend(prose(cap, read, muted()));
            }
        }
        "figure" => {
            if let Some(t) = &c.title {
                out.push(heading(t));
            }
            out.push(blank());
            out.extend(figure(width));
            if let Some(f) = &c.figcap {
                out.push(line(f.clone(), faint()));
            }
        }
        "code" => {
            if let Some(t) = &c.title {
                out.push(heading(t));
            }
            out.push(blank());
            out.extend(numbered_code(&c.lines, width));
            if let Some(cap) = &c.cap {
                out.push(blank());
                out.extend(prose(cap, read, muted()));
            }
        }
        _ => {
            if let Some(t) = &c.title {
                out.push(heading(t));
            }
            if let Some(l) = &c.line {
                out.push(heading(l));
            }
            if !c.lines.is_empty() {
                out.extend(plain_code(&c.lines, width));
            }
            if let Some(cap) = &c.cap {
                out.extend(prose(cap, read, muted()));
            }
        }
    }
    out
}

pub fn files(chat: &Chat, all: &[Chat]) -> Vec<Line<'static>> {
    let mut out = vec![kicker("files"), heading("Watched by the duck."), blank()];
    let mut seen: Vec<String> = Vec::new();
    let mut rows = 0;
    for f in &chat.watched {
        seen.push(f.clone());
        out.push(file_row(f, "watching", all));
        rows += 1;
    }
    // The fixture ships two watched files per room. The third row is a repo
    // file the room may add, labelled so no fake watch is claimed.
    let mut repo: Vec<&String> = fixture().repo.keys().collect();
    repo.sort();
    for f in repo {
        if rows >= 3 {
            break;
        }
        if seen.contains(f) {
            continue;
        }
        seen.push(f.clone());
        out.push(file_row(f, "available", all));
        rows += 1;
    }
    out.push(blank());
    out.push(line("edits are picked up automatically", faint()));
    out.push(line(
        format!(
            "{} files watched · {} available",
            chat.watched.len(),
            seen.len() - chat.watched.len()
        ),
        faint(),
    ));
    out
}

pub fn build(
    chat: &Chat,
    tab: Tab,
    width: usize,
    folded: bool,
    open_hidden: bool,
) -> Vec<Line<'static>> {
    match tab {
        Tab::Chat => Vec::new(),
        Tab::Canvas => canvas(chat, width, open_hidden),
        Tab::Files => files(chat, &fixture().chats),
        Tab::Explain => explain(chat, width),
        Tab::Page => page(&fixture().page, width, folded),
    }
}

fn diffstat(file: &str, all: &[Chat]) -> (usize, usize) {
    let mut add = 0;
    let mut del = 0;
    for chat in all {
        for m in &chat.msgs {
            if m.file.as_deref() != Some(file) {
                continue;
            }
            for (kind, text) in &m.diff {
                match kind.as_str() {
                    "add" => add += 1,
                    "del" => del += 1,
                    _ => {
                        let _ = text;
                    }
                }
            }
        }
    }
    (add, del)
}

fn file_row(file: &str, state: &str, all: &[Chat]) -> Line<'static> {
    let (add, del) = diffstat(file, all);
    let stat = if add == 0 && del == 0 {
        "—".to_string()
    } else {
        format!("+{add} −{del}")
    };
    Line::from(vec![
        Span::styled(file.to_string(), ink()),
        Span::raw("  "),
        Span::styled(state.to_string(), faint()),
        Span::raw("  "),
        Span::styled(stat, muted()),
    ])
}

pub fn explain(chat: &Chat, width: usize) -> Vec<Line<'static>> {
    let e = &chat.explain;
    let read = reading(width);
    let mut out = vec![kicker("explain"), heading(&e.title), blank()];
    out.extend(prose(&e.lede, read, muted()));
    for b in &e.body {
        out.push(blank());
        match b.kind.as_str() {
            "h3" => {
                if let Some(t) = &b.text {
                    out.push(heading(t));
                }
            }
            "ul" => {
                for item in &b.items {
                    for (i, l) in wrap(item, read.saturating_sub(2)).into_iter().enumerate() {
                        out.push(Line::from(vec![
                            Span::styled(if i == 0 { "· " } else { "  " }, faint()),
                            Span::styled(l, ink()),
                        ]));
                    }
                }
            }
            "note" => {
                if let Some(t) = &b.text {
                    out.push(line("note", bold(faint())));
                    out.extend(prose(t, read, italic(muted())));
                }
            }
            _ => {
                if let Some(t) = &b.text {
                    out.extend(prose(t, read, ink()));
                }
            }
        }
    }
    out
}

pub fn page(page: &Page, width: usize, folded: bool) -> Vec<Line<'static>> {
    let read = reading(width);
    let mut out = vec![kicker("page"), blank()];
    out.push(Line::from(vec![
        Span::styled("title", faint()),
        Span::raw("    "),
        Span::styled(page.title.clone(), bold(ink())),
    ]));
    out.push(Line::from(vec![
        Span::styled("deck", faint()),
        Span::raw("     "),
        Span::styled(truncate(&page.deck, read.saturating_sub(9)), muted()),
    ]));
    out.push(Line::from(vec![
        Span::styled("frame", faint()),
        Span::raw("    "),
        Span::styled(page.frame_url.clone(), muted()),
    ]));
    out.push(Line::from(vec![
        Span::styled("version", faint()),
        Span::raw("  "),
        Span::styled(page.version.clone(), muted()),
        Span::raw("   "),
        Span::styled(if folded { "fold +" } else { "fold −" }, faint()),
    ]));
    if folded {
        out.push(blank());
        out.push(line("frontmatter folded — f opens it", faint()));
        return out;
    }
    out.push(line("─".repeat(width.min(34)), rule()));
    out.push(blank());
    // The business card: eyebrow, title, one lede.
    out.push(line(page.eyebrow.to_uppercase(), bold(faint())));
    out.push(line(page.h.clone(), bold(ink())));
    out.extend(prose(&page.lede, read, muted()));
    out.push(blank());
    out.push(Line::from(vec![
        Span::styled(page.method.clone(), bold(accent())),
        Span::raw(" "),
        Span::styled(page.path.clone(), ink()),
        Span::raw("  "),
        Span::styled(page.stable.clone(), faint()),
    ]));
    out.push(blank());
    out.push(kicker("params"));
    out.extend(table(&page.params, width));
    out.push(blank());
    out.push(kicker("response"));
    out.extend(plain_code(&page.response, width));
    out.push(blank());
    out.extend(prose(&page.hint, read, italic(faint())));
    out.push(blank());
    out.push(Line::from(Span::styled(
        page.rate.kicker.to_uppercase(),
        bold(faint()),
    )));
    out.extend(prose(&page.rate.text, read, muted()));
    out.push(blank());
    out.push(kicker("figure"));
    let reads: Vec<String> = page
        .figure
        .reads
        .iter()
        .map(|r| r.trim().to_string())
        .collect();
    let mut spans = Vec::new();
    for (i, r) in reads.iter().enumerate() {
        if i > 0 {
            spans.push(Span::styled("  ", faint()));
        }
        spans.push(Span::styled(r.clone(), ink()));
    }
    out.push(Line::from(spans));
    out.extend(prose(&page.figure.caption, read, muted()));
    out.push(line(page.figure.figcap.clone(), faint()));
    out
}

pub fn context(chat: &Chat, width: usize) -> Vec<Line<'static>> {
    let mut out = vec![
        kicker("context"),
        line(format!("#{}", chat.id), bold(ink())),
        line(chat.tagline.clone(), muted()),
        blank(),
        kicker("watched"),
    ];
    for f in &chat.watched {
        out.push(line(format!("  {f}"), muted()));
    }
    out.push(blank());
    out.push(kicker("versions"));
    out.push(Line::from(vec![
        Span::styled("canvas", muted()),
        Span::raw("  "),
        Span::styled(format!("v{}", chat.canvas.times.len()), faint()),
    ]));
    out.push(Line::from(vec![
        Span::styled("explain", muted()),
        Span::raw(" "),
        Span::styled("v1", faint()),
    ]));
    out.push(Line::from(vec![
        Span::styled("page", muted()),
        Span::raw("    "),
        Span::styled("v2", faint()),
    ]));
    out.push(blank());
    out.push(kicker("reading"));
    out.push(line(truncate(&chat.preview, width), faint()));
    out
}
