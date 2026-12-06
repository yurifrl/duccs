use crate::app::{App, Tab};
use crate::data::fixture;
use crate::text::{display_width, pad, truncate};
use crate::theme::{self, *};
use crate::views;
use ratatui::layout::{Alignment, Constraint, Layout, Rect};
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Clear, Paragraph};
use ratatui::Frame;

const RAIL_W: u16 = views::RAIL_WIDTH;

pub fn draw(frame: &mut Frame, app: &App) {
    let area = frame.area();
    frame.render_widget(Block::default().style(paper()), area);
    if area.width < 48 || area.height < 12 {
        let msg = Paragraph::new("duck · needs at least 48×12")
            .style(muted())
            .alignment(Alignment::Center);
        frame.render_widget(msg, area);
        return;
    }

    // rtg-style single-column fallback: the chat tree is the first thing to go
    // when the window cannot carry a reading column beside it.
    let narrow = area.width < 100;
    let (rail, separator, main) = if narrow {
        (Rect::default(), None, area)
    } else {
        let [rail, separator, main] = Layout::horizontal([
            Constraint::Length(RAIL_W),
            Constraint::Length(1),
            Constraint::Min(0),
        ])
        .areas(area);
        (rail, Some(separator), main)
    };
    if !narrow {
        draw_rail(frame, app, rail);
    }
    if let Some(separator) = separator {
        frame.render_widget(
            Paragraph::new(Span::styled("│".repeat(separator.height as usize), theme::rule())),
            separator,
        );
    }

    let [header, tabs, rule, body, working, composer, hint, status] = Layout::vertical([
        Constraint::Length(1),
        Constraint::Length(1),
        Constraint::Length(1),
        Constraint::Min(3),
        Constraint::Length(1),
        Constraint::Length(3),
        Constraint::Length(1),
        Constraint::Length(1),
    ])
    .areas(main);

    draw_header(frame, app, header, narrow);
    draw_tabs(frame, app, tabs);
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(
            "━".repeat(rule.width as usize),
            Style::default().fg(RULE),
        ))),
        rule,
    );

    // Reading column: 2 cells of breath on each side, capped at 84. When the
    // context column is open it takes its width out of the flow first, so the
    // thread is never painted under it.
    let (flow, context) = if app.context_open && area.width >= 104 {
        let [flow, context] = Layout::horizontal([
            Constraint::Min(0),
            Constraint::Length(views::CONTEXT_WIDTH),
        ])
        .areas(body);
        (flow, Some(context))
    } else {
        (body, None)
    };
    let [_, column, _] = Layout::horizontal([
        Constraint::Length(2),
        Constraint::Min(0),
        Constraint::Length(2),
    ])
    .areas(flow);
    let content_width = (column.width as usize).min(crate::widgets::MAX_READ);
    let lines = views::content(app, content_width);
    let total = lines.len();
    let visible = body.height as usize;
    let max_scroll = total.saturating_sub(visible);
    // Pure render: the scroll position is computed for this frame and never
    // written back. `scroll` counts lines up from the bottom.
    let from_top = max_scroll.saturating_sub(app.scroll.min(max_scroll));
    let end = (from_top + visible).min(total);
    let shown: Vec<Line> = if from_top < end {
        lines[from_top..end].to_vec()
    } else {
        Vec::new()
    };
    frame.render_widget(Paragraph::new(shown), column);

    draw_working(frame, app, working);
    let [_, composer, _] = Layout::horizontal([
        Constraint::Length(2),
        Constraint::Min(0),
        Constraint::Length(2),
    ])
    .areas(composer);
    draw_composer(frame, app, composer);
    draw_hint(frame, hint);
    draw_status(frame, app, total, status);
    if let Some(context) = context {
        draw_context(frame, app, context);
    }

    if app.help_open {
        draw_help(frame, area);
    }
}

/// Section kicker: faint label, optional count flush right.
fn rail_section(label: &str, count: Option<usize>, w: usize) -> Line<'static> {
    let mut spans = vec![Span::styled(format!(" {label}"), rail_faint())];
    if let Some(n) = count {
        let n = n.to_string();
        let gap = w.saturating_sub(2 + display_width(label) + display_width(&n) + 1);
        spans.push(Span::raw(" ".repeat(gap)));
        spans.push(Span::styled(n, rail_faint()));
        spans.push(Span::raw(" "));
    }
    Line::from(spans)
}

/// The rail is a terminal list, not a browser sidebar: one glyph per row,
/// markers carry the meaning (▎ here, ● unread), counts sit in one right
/// column, and only the open chat spends a row on its preview.
fn draw_rail(frame: &mut Frame, app: &App, area: Rect) {
    frame.render_widget(Block::default().style(on_rail()), area);
    let w = area.width as usize;
    let chat = app.active();
    let chats = &fixture().chats;
    let mut out: Vec<Line> = Vec::new();

    out.push(Line::from(vec![
        Span::raw(" "),
        Span::styled("duck", bold(on_rail())),
        Span::styled(".", bold(Style::default().fg(ACCENT_SOFT).bg(RAIL))),
    ]));
    out.push(Line::from(Span::styled(" pair-programming,", rail_faint())));
    out.push(Line::from(Span::styled(" kept in pages", rail_faint())));
    out.push(Line::default());

    out.push(rail_section("CHATS", Some(chats.len()), w));
    for (i, c) in chats.iter().enumerate() {
        let active = i == app.chat;
        let marker = if active {
            Span::styled("▎", accent())
        } else if c.unread {
            Span::styled("●", accent())
        } else {
            Span::raw(" ")
        };
        let name = format!("#{}", c.id);
        let count = c.msgs.len().to_string();
        let used = 3 + display_width(&name) + display_width(&count) + 1;
        out.push(Line::from(vec![
            Span::raw(" "),
            marker,
            Span::raw(" "),
            Span::styled(
                name,
                if active {
                    bold(on_rail())
                } else {
                    rail_muted()
                },
            ),
            Span::raw(" ".repeat(w.saturating_sub(used))),
            Span::styled(count, if c.unread { accent() } else { rail_faint() }),
            Span::raw(" "),
        ]));
        if active {
            out.push(Line::from(vec![
                Span::raw("   "),
                Span::styled(truncate(&c.preview, w.saturating_sub(4)), rail_faint()),
            ]));
        }
    }

    out.push(Line::default());
    out.push(rail_section("THIS ROOM", None, w));
    out.push(Line::from(Span::styled(
        format!(" {}", truncate(&chat.tag, w.saturating_sub(2))),
        rail_muted(),
    )));
    out.push(Line::from(Span::styled(
        format!(" {}", truncate(&chat.tagline, w.saturating_sub(2))),
        rail_faint(),
    )));

    out.push(Line::default());
    out.push(rail_section("WATCHING", Some(chat.watched.len()), w));
    for file in &chat.watched {
        out.push(Line::from(Span::styled(
            format!(" {}", truncate(file, w.saturating_sub(2))),
            rail_muted(),
        )));
    }

    frame.render_widget(Paragraph::new(out), area);

    // affordances live at the bottom of the rail, not in the reading column
    let foot = Rect {
        x: area.x,
        y: area.y + area.height.saturating_sub(2),
        width: area.width,
        height: 2,
    };
    frame.render_widget(
        Paragraph::new(vec![
            Line::from(vec![
                Span::styled(" ▸ ", accent()),
                Span::styled("context", rail_muted()),
                Span::styled("  x", rail_faint()),
            ]),
            Line::from(vec![
                Span::styled(" ? ", rail_muted()),
                Span::styled("keys", rail_faint()),
            ]),
        ]),
        foot,
    );
}

fn draw_header(frame: &mut Frame, app: &App, area: Rect, narrow: bool) {
    let chat = app.active();
    let mut spans = Vec::new();
    spans.push(Span::raw(" "));
    if narrow {
        spans.push(Span::styled("duck", bold(ink())));
        spans.push(Span::styled(".", bold(accent())));
        spans.push(Span::raw("   "));
    }
    spans.push(Span::styled(format!("#{}", chat.id), bold(ink())));
    spans.push(Span::raw(" "));
    spans.push(Span::styled(
        pad(&format!(" {} ", chat.msgs.len()), 3),
        bold(Style::default().fg(ACCENT).bg(ACCENT_SOFT)),
    ));
    let left = Line::from(spans);
    let right = Line::from(Span::styled("duck · installed · v3  ", faint()));
    let [l, r] = Layout::horizontal([Constraint::Min(0), Constraint::Length(24)]).areas(area);
    frame.render_widget(Paragraph::new(left), l);
    frame.render_widget(Paragraph::new(right).alignment(Alignment::Right), r);
}

fn draw_tabs(frame: &mut Frame, app: &App, area: Rect) {
    let chat = app.active();
    let mut spans = vec![Span::raw(" ")];
    for (i, tab) in Tab::ALL.iter().enumerate() {
        if i > 0 {
            spans.push(Span::styled("  ", faint()));
        }
        let active = *tab == app.tab;
        if active {
            spans.push(Span::styled("▎", accent()));
        }
        let label = tab.label();
        let style = if active { bold(accent()) } else { muted() };
        spans.push(Span::styled(label, style));
        let count = match tab {
            Tab::Chat => format!(" {:>2}", chat.msgs.len()),
            Tab::Canvas => format!(" v{}", chat.canvas.times.len()),
            Tab::Files => format!(" {}", chat.watched.len()),
            Tab::Explain => " v1".to_string(),
            Tab::Page => format!(" {}", fixture().page.version),
        };
        spans.push(Span::styled(count, faint()));
    }
    let [l, r] = Layout::horizontal([Constraint::Min(0), Constraint::Length(9)]).areas(area);
    frame.render_widget(Paragraph::new(Line::from(spans)), l);
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled("? keys  ", faint()))).alignment(Alignment::Right),
        r,
    );
}

fn draw_working(frame: &mut Frame, app: &App, area: Rect) {
    let line = match app.tab {
        Tab::Chat => Line::from(vec![
            Span::raw(" "),
            Span::styled("●", accent()),
            Span::styled(
                " duck is reading…",
                Style::default().fg(MUTED).add_modifier(Modifier::ITALIC),
            ),
        ]),
        _ => Line::default(),
    };
    frame.render_widget(Paragraph::new(line), area);
}

fn draw_composer(frame: &mut Frame, app: &App, area: Rect) {
    let chat = app.active();
    let block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(RULE))
        .style(paper());
    let inner = block.inner(area);
    frame.render_widget(block, area);

    let mut spans: Vec<Span> = Vec::new();
    spans.push(Span::styled(format!(" message #{} — ", chat.id), faint()));
    if app.composer.is_empty() {
        spans.push(Span::styled(
            "@ to mention a duck, /files name.md",
            Style::default().fg(MUTED).add_modifier(Modifier::ITALIC),
        ));
    } else {
        spans.push(Span::styled(app.composer.clone(), ink()));
        if app.composer_focused {
            spans.push(Span::styled("▏", accent()));
        }
    }
    let send = "SEND ⏎ ";
    let used: usize = spans.iter().map(|s| display_width(&s.content)).sum();
    let gap = (inner.width as usize).saturating_sub(used + display_width(send));
    spans.push(Span::raw(" ".repeat(gap)));
    spans.push(Span::styled(send, bold(accent())));
    frame.render_widget(Paragraph::new(Line::from(spans)), inner);
}

fn draw_hint(frame: &mut Frame, area: Rect) {
    let text = "@ mention a duck · /files watch list · /files name.md pick a file · ⏎ send";
    frame.render_widget(
        Paragraph::new(Line::from(Span::styled(format!(" {}", text), faint()))),
        area,
    );
}

fn draw_status(frame: &mut Frame, app: &App, lines: usize, area: Rect) {
    let left = Line::from(vec![
        Span::raw(" "),
        Span::styled("●", accent()),
        Span::styled(" local · .rubber-duck", muted()),
    ]);
    let time = app
        .active()
        .canvas
        .times
        .last()
        .cloned()
        .unwrap_or_else(|| "09:26".into());
    let right = Line::from(Span::styled(
        format!("{} lines · deepseek-v4.1-flash · {}  ", lines, time),
        faint(),
    ));
    let [l, r] = Layout::horizontal([Constraint::Min(0), Constraint::Length(46)]).areas(area);
    frame.render_widget(Paragraph::new(left), l);
    frame.render_widget(Paragraph::new(right).alignment(Alignment::Right), r);
}

fn draw_context(frame: &mut Frame, app: &App, area: Rect) {
    if !app.context_open {
        return;
    }
    let width = area.width;
    frame.render_widget(Block::default().style(paper()), area);
    let [bar, panel] = Layout::horizontal([Constraint::Length(1), Constraint::Min(0)]).areas(area);
    frame.render_widget(
        Paragraph::new(vec![Line::from(Span::styled(
            "│".repeat(bar.height as usize),
            theme::rule(),
        ))]),
        bar,
    );
    let lines = crate::views::panels::context(app.active(), width.saturating_sub(1) as usize);
    frame.render_widget(Paragraph::new(lines), panel);
}

fn draw_help(frame: &mut Frame, area: Rect) {
    let w = 56.min(area.width);
    let h = 22.min(area.height);
    let x = area.x + (area.width - w) / 2;
    let y = area.y + (area.height - h) / 2;
    let popup = Rect {
        x,
        y,
        width: w,
        height: h,
    };
    frame.render_widget(Clear, popup);
    let block = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::default().fg(ACCENT))
        .style(paper());
    let inner = block.inner(popup);
    frame.render_widget(block, popup);

    let keys: Vec<(&str, &str)> = vec![
        ("1 – 5", "select a chat"),
        ("h / l", "previous / next tab"),
        ("tab", "cycle tabs"),
        ("j / k", "scroll the open panel"),
        ("g / G", "top / bottom"),
        ("/", "focus the composer"),
        ("esc", "leave the composer"),
        ("⏎", "send"),
        ("x", "toggle the context column"),
        ("f", "fold the page frontmatter"),
        ("v", "open the hidden block"),
        ("?", "close this panel"),
        ("q", "quit"),
    ];
    let mut lines = vec![
        Line::from(Span::styled("keys", bold(ink()))),
        Line::from(Span::styled("the inbox, without the mouse", faint())),
        Line::default(),
    ];
    for (k, v) in keys {
        lines.push(Line::from(vec![
            Span::styled(format!(" {:<9}", k), bold(accent())),
            Span::styled(v, muted()),
        ]));
    }
    lines.push(Line::default());
    lines.push(Line::from(Span::styled(
        "esc closes · nothing is persisted",
        faint(),
    )));
    frame.render_widget(Paragraph::new(lines), inner);
}
