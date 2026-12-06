use crate::data::{Block, Cmd, Hidden, Message, Ref, Source, Table};
use crate::text::{blank, display_width, line, pad, truncate, wrap};
use crate::theme::*;
use ratatui::style::Style;
use ratatui::text::{Line, Span};

pub const MAX_READ: usize = 84;

pub fn reading(width: usize) -> usize {
    width.min(MAX_READ)
}

pub fn micro(s: &str) -> Line<'static> {
    line(s.to_uppercase(), bold(faint()))
}

pub fn title(s: &str) -> Line<'static> {
    line(s.to_string(), bold(ink()))
}

pub fn prose(s: &str, width: usize, style: Style) -> Vec<Line<'static>> {
    wrap(s, width).into_iter().map(|l| line(l, style)).collect()
}

pub fn initials(agent: &str) -> &'static str {
    match agent {
        "duck" => "du",
        "syntax" => "sy",
        "structures" => "st",
        "watch" => "wa",
        "canvas" => "ca",
        "explainer" => "ex",
        "docs" => "do",
        "html" => "ht",
        _ => "--",
    }
}

pub fn author(agent: &str, when: &str) -> Line<'static> {
    Line::from(vec![
        Span::styled(
            initials(agent),
            bold(Style::default().fg(ACCENT).bg(ACCENT_SOFT)),
        ),
        Span::raw(" "),
        Span::styled(agent.to_string(), bold(ink())),
        Span::styled(" · ", faint()),
        Span::styled(when.to_string(), faint()),
    ])
}

pub fn you_author(when: &str) -> Line<'static> {
    Line::from(vec![
        Span::styled("@", bold(Style::default().fg(ACCENT).bg(ACCENT_SOFT))),
        Span::raw(" "),
        Span::styled("you", bold(ink())),
        Span::styled(" · ", faint()),
        Span::styled(when.to_string(), faint()),
    ])
}

pub fn numbered_code(lines: &[String], width: usize) -> Vec<Line<'static>> {
    let width = width.max(8);
    lines
        .iter()
        .enumerate()
        .map(|(i, l)| {
            let prefix = format!(" {:>3}  ", i + 1);
            let room = width.saturating_sub(display_width(&prefix) + 1);
            let text = truncate(l, room);
            let used = display_width(&prefix) + display_width(&text);
            let mut spans = vec![
                Span::styled(prefix, faint().bg(CODE_BG)),
                Span::styled(text, Style::default().fg(INK).bg(CODE_BG)),
            ];
            if used < width {
                spans.push(Span::styled(" ".repeat(width - used), code_bg()));
            }
            Line::from(spans)
        })
        .collect()
}

pub fn plain_code(lines: &[String], width: usize) -> Vec<Line<'static>> {
    let width = width.max(8);
    lines
        .iter()
        .map(|l| {
            let text = format!(" {}", truncate(l, width.saturating_sub(2)));
            band(&text, width, code_bg())
        })
        .collect()
}

pub fn band(text: &str, width: usize, style: Style) -> Line<'static> {
    let padded = pad(&truncate(text, width), width);
    Line::from(Span::styled(padded, style))
}

fn hunk_starts(text: &str) -> (usize, usize) {
    let mut old = 0;
    let mut new = 0;
    for tok in text.split_whitespace() {
        if let Some(rest) = tok.strip_prefix('-') {
            if rest.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                old = rest
                    .split(',')
                    .next()
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(0);
            }
        } else if let Some(rest) = tok.strip_prefix('+') {
            if rest.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                new = rest
                    .split(',')
                    .next()
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(0);
            }
        }
    }
    (old, new)
}

pub fn diff_lines(diff: &[(String, String)], width: usize) -> Vec<Line<'static>> {
    let width = width.max(10);
    let mut old = 0usize;
    let mut new = 0usize;
    let mut out = Vec::new();
    for (kind, text) in diff {
        if kind == "hunk" {
            let (o, n) = hunk_starts(text);
            old = o;
            new = n;
            out.push(band(
                &format!("  {}", truncate(text, width - 4)),
                width,
                faint().bg(CODE_BG),
            ));
            continue;
        }
        let (onum, nnum) = match kind.as_str() {
            "del" => {
                let v = format!("{:>4}", old);
                old += 1;
                (v, "    ".to_string())
            }
            "add" => {
                let v = format!("{:>4}", new);
                new += 1;
                ("    ".to_string(), v)
            }
            _ => {
                let v = (format!("{:>4}", old), format!("{:>4}", new));
                old += 1;
                new += 1;
                v
            }
        };
        let body = text
            .strip_prefix(|c: char| c == '+' || c == '-' || c == ' ')
            .unwrap_or(text)
            .replace('\t', "    ");
        let (marker, mstyle, tstyle) = match kind.as_str() {
            "add" => ("+", bold(accent()).bg(CODE_BG), accent().bg(CODE_BG)),
            "del" => ("-", bold(warning()).bg(CODE_BG), warning().bg(CODE_BG)),
            _ => (" ", muted().bg(CODE_BG), muted().bg(CODE_BG)),
        };
        let prefix = format!(" {} {} {} ", onum, nnum, marker);
        let room = width.saturating_sub(display_width(&prefix));
        let body = truncate(&body, room);
        let used = display_width(&prefix) + display_width(&body);
        let mut spans = vec![
            Span::styled(onum, faint().bg(CODE_BG)),
            Span::raw(" "),
            Span::styled(nnum, faint().bg(CODE_BG)),
            Span::raw(" "),
            Span::styled(marker, mstyle),
            Span::raw(" "),
            Span::styled(body, tstyle),
        ];
        if used < width {
            spans.push(Span::styled(" ".repeat(width - used), code_bg()));
        }
        out.push(Line::from(spans));
    }
    out
}

pub fn figure(width: usize) -> Vec<Line<'static>> {
    let left = ["3", "7", "10", "14"];
    let right = ["0 · 3", "1 · 7", "2 · 10", "3 · 14"];
    let mut out = Vec::new();
    let col = 10usize;
    out.push(Line::from(vec![
        Span::styled(format!("{:<width$}", "WALKED", width = col), bold(faint())),
        Span::styled("THE SHELF", bold(faint())),
    ]));
    for (l, r) in left.iter().zip(right.iter()) {
        let arrow = "──────────▶";
        out.push(Line::from(vec![
            Span::styled(format!("{:<width$}", l, width = col), ink()),
            Span::styled(arrow, faint()),
            Span::raw(" "),
            Span::styled(*r, ink()),
        ]));
    }
    let _ = width;
    out
}

pub fn table(t: &Table, width: usize) -> Vec<Line<'static>> {
    let cols = t.cols.len().max(1);
    let mut widths = vec![0usize; cols];
    for (i, c) in t.cols.iter().enumerate() {
        widths[i] = display_width(c);
    }
    for row in &t.rows {
        for (i, c) in row.iter().enumerate().take(cols) {
            widths[i] = widths[i].max(display_width(c));
        }
    }
    // Leave two spaces between columns and one leading marker column.
    let avail = width.saturating_sub(2 + cols.saturating_sub(1) * 2);
    let total: usize = widths.iter().sum();
    if total > avail && total > 0 {
        let mut left = avail;
        for i in 0..cols {
            let w = widths[i]
                .max(4)
                .min(left.saturating_sub(4 * (cols - 1 - i)));
            widths[i] = w;
            left = left.saturating_sub(w);
        }
    }
    let render = |cells: &[String], style: Style| -> Line<'static> {
        let mut spans = Vec::new();
        spans.push(Span::raw("  "));
        for i in 0..cols {
            let cell = cells.get(i).map(String::as_str).unwrap_or("");
            if i > 0 {
                spans.push(Span::raw("  "));
            }
            spans.push(Span::styled(
                pad(&truncate(cell, widths[i]), widths[i]),
                style,
            ));
        }
        Line::from(spans)
    };
    let mut out = Vec::new();
    if t.cols.iter().any(|c| !c.is_empty()) {
        out.push(render(&t.cols, bold(faint())));
        out.push(line(
            format!(
                "  {}",
                widths
                    .iter()
                    .map(|w| "─".repeat(*w))
                    .collect::<Vec<_>>()
                    .join("  ")
            ),
            rule(),
        ));
    }
    for row in &t.rows {
        out.push(render(row, ink()));
    }
    out
}

fn block_head(b: &Block) -> Option<Line<'static>> {
    let label = b.label.as_ref()?;
    let mut spans = vec![Span::styled(label.to_uppercase(), bold(faint()))];
    if let Some(note) = &b.note {
        spans.push(Span::styled(" · ", faint()));
        spans.push(Span::styled(note.clone(), faint()));
    }
    Some(Line::from(spans))
}

fn item_str(v: &serde_json::Value) -> Option<&str> {
    v.as_str()
}

pub fn block_lines(b: &Block, width: usize) -> Vec<Line<'static>> {
    let read = reading(width);
    let mut out = Vec::new();
    if let Some(h) = block_head(b) {
        out.push(h);
    }
    match b.kind.as_str() {
        "summary" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            for item in &b.items {
                if let Some(s) = item_str(item) {
                    for (i, l) in wrap(s, read.saturating_sub(2)).into_iter().enumerate() {
                        let prefix = if i == 0 { "· " } else { "  " };
                        out.push(Line::from(vec![
                            Span::styled(prefix, faint()),
                            Span::styled(l, muted()),
                        ]));
                    }
                }
            }
        }
        "code" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            out.extend(numbered_code(&b.lines, width));
        }
        "table" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            let t = Table {
                cols: b.cols.clone().unwrap_or_default(),
                rows: b.rows.clone().unwrap_or_default(),
            };
            out.extend(table(&t, width));
        }
        "stats" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            let mut spans = Vec::new();
            for item in &b.items {
                if let Some(obj) = item.as_object() {
                    let v = obj.get("v").and_then(|v| v.as_str()).unwrap_or("");
                    let k = obj.get("k").and_then(|v| v.as_str()).unwrap_or("");
                    if !spans.is_empty() {
                        spans.push(Span::raw("   "));
                    }
                    spans.push(Span::styled(v.to_string(), bold(ink())));
                    spans.push(Span::raw(" "));
                    spans.push(Span::styled(k.to_string(), muted()));
                }
            }
            out.push(Line::from(spans));
        }
        "diagram" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            let mut spans = Vec::new();
            for (i, n) in b.nodes.iter().enumerate() {
                if i > 0 {
                    spans.push(Span::styled("  →  ", faint()));
                }
                spans.push(Span::styled(n.clone(), ink()));
            }
            out.push(Line::from(spans));
        }
        "grid" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            let mut lefts = Vec::new();
            let mut rights = Vec::new();
            for item in &b.items {
                if let Some(o) = item.as_object() {
                    lefts.push(o.get("t").and_then(|v| v.as_str()).unwrap_or(""));
                    rights.push(o.get("d").and_then(|v| v.as_str()).unwrap_or(""));
                }
            }
            // Two equal columns, no borders.
            let col = read / 2;
            for (i, l) in lefts.iter().enumerate() {
                let r = rights.get(i).copied().unwrap_or("");
                out.push(Line::from(vec![
                    Span::styled(pad(l, col), bold(ink())),
                    Span::styled(truncate(r, col.saturating_sub(2)), muted()),
                ]));
            }
        }
        "video" => {
            let t = b.title.clone().unwrap_or_default();
            let dur = b.dur.clone().unwrap_or_default();
            let mut l = Line::from(Span::styled(t, bold(ink())));
            if !dur.is_empty() {
                let used = display_width(&spans_to_text(&l.spans));
                l.spans.push(Span::styled(
                    " ".repeat(width.saturating_sub(used + dur.len())),
                    paper(),
                ));
                l.spans.push(Span::styled(dur, faint()));
            }
            out.push(l);
        }
        "deck" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            if let Some(meta) = &b.meta {
                let pct = b.pct.unwrap_or(0) as usize;
                let bar_w = 24usize;
                let fill = (pct.min(100) * bar_w) / 100;
                out.push(Line::from(vec![
                    Span::styled(truncate(meta, width.saturating_sub(bar_w + 8)), muted()),
                    Span::raw("  "),
                    Span::styled("█".repeat(fill), muted()),
                    Span::styled("░".repeat(bar_w - fill), faint()),
                    Span::styled(format!(" {:>3}%", pct), faint()),
                ]));
            }
        }
        "image" | "mermaid" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            out.extend(plain_code(&b.lines, width));
        }
        "slides" => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            for item in &b.items {
                if let Some(s) = item_str(item) {
                    out.push(line(format!("  {s}"), muted()));
                }
            }
            for l in &b.lines {
                out.push(line(format!("  {l}"), muted()));
            }
            if let Some(f) = &b.foot {
                out.push(line(f.clone(), faint()));
            }
        }
        "warning" => {
            let mut spans = vec![Span::styled("! ", bold(warning()))];
            if let Some(t) = &b.title {
                spans.push(Span::styled(t.clone(), bold(ink())));
            }
            out.push(Line::from(spans));
            if let Some(t) = &b.text {
                out.extend(prose(t, read, muted()));
            }
        }
        _ => {
            if let Some(t) = &b.title {
                out.push(title(t));
            }
            if let Some(t) = &b.text {
                out.extend(prose(t, read, ink()));
            }
            for item in &b.items {
                if let Some(s) = item_str(item) {
                    out.push(line(format!("  {s}"), muted()));
                }
            }
            for l in &b.lines {
                out.push(line(format!("  {l}"), muted()));
            }
        }
    }
    if let Some(cap) = &b.cap {
        out.extend(prose(cap, read, faint()));
    }
    out
}

fn spans_to_text(spans: &[Span<'static>]) -> String {
    spans.iter().map(|s| s.content.as_ref()).collect()
}

pub fn refs_line(refs: &[Ref]) -> Option<Line<'static>> {
    if refs.is_empty() {
        return None;
    }
    let mut spans = vec![Span::styled("↳ ", faint())];
    for (i, r) in refs.iter().enumerate() {
        if i > 0 {
            spans.push(Span::styled(" · ", faint()));
        }
        spans.push(Span::styled(r.id.clone(), muted()));
    }
    Some(Line::from(spans))
}

pub fn source_lines(s: &Source, width: usize) -> Vec<Line<'static>> {
    let mut out = Vec::new();
    out.push(Line::from(vec![
        Span::styled(format!("{} · ", s.domain), faint()),
        Span::styled(s.path.clone(), muted()),
    ]));
    for l in wrap(&s.quote, reading(width)) {
        out.push(line(l, italic(muted())));
    }
    if !s.code.is_empty() {
        out.extend(plain_code(&s.code, width));
    }
    out
}

pub fn cmd_line(c: &Cmd, width: usize) -> Line<'static> {
    let text = format!(" $ {}  {} ", c.cmd, c.label);
    band(&truncate(&text, width), width, code_bg())
}

pub fn hidden_body_lines(h: &Hidden, width: usize, open: bool) -> Vec<Line<'static>> {
    if !open {
        return vec![line("⋯ 8 more lines — show", muted())];
    }
    let read = reading(width);
    let mut out = vec![line("⋯ hide", muted())];
    out.push(line(h.title.clone(), bold(ink())));
    if let Some(p) = &h.body.p {
        out.extend(prose(p, read, ink()));
    }
    if h.body.figcap.is_some() {
        out.push(blank());
        out.extend(figure(width));
    }
    if let Some(code) = &h.body.code {
        out.push(blank());
        out.push(line(code.k.clone(), faint()));
        out.extend(numbered_code(&code.lines, width));
    }
    if let Some(t) = &h.body.table {
        out.push(blank());
        out.extend(table(t, width));
    }
    if let Some(q) = &h.body.quote {
        out.push(blank());
        out.extend(prose(q, read, italic(muted())));
    }
    if let Some(f) = &h.body.fine {
        out.extend(prose(f, read, faint()));
    }
    out
}

pub fn message_lines(
    m: &Message,
    width: usize,
    open_hidden: bool,
    defer_closed_folds: bool,
) -> Vec<Line<'static>> {
    let read = reading(width);
    let mut out = Vec::new();
    let when = m.when.clone().unwrap_or_default();
    match m.kind.as_str() {
        "system" => {
            if let Some(t) = &m.text {
                out.push(Line::from(vec![
                    Span::styled("· ", faint()),
                    Span::styled(truncate(t, read.saturating_sub(2)), italic(faint())),
                ]));
            }
        }
        "you" => {
            out.push(you_author(&when));
            if let Some(t) = &m.text {
                out.extend(prose(t, read, ink()));
            }
            if let Some(r) = refs_line(&m.refs) {
                out.push(r);
            }
            for b in &m.blocks {
                out.push(blank());
                out.extend(block_lines(b, width));
            }
            if let Some(s) = &m.source {
                out.push(blank());
                out.extend(source_lines(s, width));
            }
        }
        "edit" => {
            let agent = m.agent.clone().unwrap_or_else(|| "duck".into());
            out.push(author(&agent, &when));
            if let Some(t) = &m.title {
                out.push(title(t));
            }
            if let Some(b) = &m.blurb {
                out.extend(prose(b, read, muted()));
            }
            if let Some(file) = &m.file {
                let mut spans = vec![Span::styled(file.clone(), bold(ink()))];
                if let Some(stat) = &m.stat {
                    spans.push(Span::styled("   ", faint()));
                    for part in stat.split_whitespace() {
                        let style = if part.starts_with('+') {
                            accent()
                        } else if part.starts_with('−') || part.starts_with('-') {
                            warning()
                        } else {
                            faint()
                        };
                        spans.push(Span::styled(part.to_string(), style));
                        spans.push(Span::raw(" "));
                    }
                }
                out.push(Line::from(spans));
            }
            if !m.diff.is_empty() {
                out.push(blank());
                out.extend(diff_lines(&m.diff, width));
            }
            for b in &m.blocks {
                out.push(blank());
                out.extend(block_lines(b, width));
            }
        }
        _ => {
            let agent = m.agent.clone().unwrap_or_else(|| "duck".into());
            out.push(author(&agent, &when));
            if let Some(t) = &m.title {
                out.push(title(t));
            }
            if let Some(t) = &m.text {
                out.extend(prose(t, read, ink()));
            }
            for (v, d) in &m.variants {
                let mut spans = vec![
                    Span::raw(" "),
                    Span::styled(v.clone(), Style::default().fg(INK).bg(CODE_BG)),
                    Span::raw("  "),
                ];
                let used = display_width(v) + 4;
                spans.push(Span::styled(
                    truncate(d, width.saturating_sub(used)),
                    faint(),
                ));
                out.push(Line::from(spans));
            }
            if m.figure.as_deref() == Some("shelf") {
                out.push(blank());
                out.extend(figure(width));
            }
            if let Some(f) = &m.foot {
                out.extend(prose(f, read, italic(faint())));
            }
            if let Some(r) = refs_line(&m.refs) {
                out.push(r);
            }
            for b in &m.blocks {
                out.push(blank());
                out.extend(block_lines(b, width));
            }
            if let Some(s) = &m.source {
                out.push(blank());
                out.extend(source_lines(s, width));
            }
            if let Some(c) = &m.cmd {
                out.push(cmd_line(c, width));
            }
            if !m.replies.is_empty() {
                out.push(Line::from(vec![
                    Span::styled(format!("↳ {} replies", m.replies.len()), accent()),
                    Span::styled(
                        format!(
                            "  {}",
                            m.replies
                                .iter()
                                .map(|r| format!("{} {}", r.who, r.when))
                                .collect::<Vec<_>>()
                                .join(" · ")
                        ),
                        faint(),
                    ),
                ]));
                for r in &m.replies {
                    out.push(Line::from(vec![
                        Span::styled("  ", faint()),
                        Span::styled(r.who.clone(), bold(muted())),
                        Span::styled(" · ", faint()),
                        Span::styled(r.when.clone(), faint()),
                    ]));
                    for l in wrap(&r.text, read.saturating_sub(2)) {
                        out.push(Line::from(vec![
                            Span::styled("  ", faint()),
                            Span::styled(l, italic(muted())),
                        ]));
                    }
                }
            }
            if let Some(h) = &m.hidden {
                if open_hidden || !defer_closed_folds {
                    out.push(blank());
                    out.extend(hidden_body_lines(h, width, open_hidden));
                }
            }
        }
    }
    out
}
