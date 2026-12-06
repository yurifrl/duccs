use ratatui::style::Style;
use ratatui::text::{Line, Span};
use unicode_width::UnicodeWidthChar;

/// Greedy word wrap that honours explicit newlines and breaks overlong words.
pub fn wrap(text: &str, width: usize) -> Vec<String> {
    let width = width.max(8);
    let mut out = Vec::new();
    for para in text.split('\n') {
        if para.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut line = String::new();
        let mut col = 0usize;
        for word in para.split(' ') {
            let word_w = display_width(word);
            if col > 0 && col + 1 + word_w > width {
                out.push(std::mem::take(&mut line));
                col = 0;
            }
            if col > 0 {
                line.push(' ');
                col += 1;
            }
            if word_w > width {
                for ch in word.chars() {
                    let cw = ch.width().unwrap_or(0);
                    if col + cw > width && col > 0 {
                        out.push(std::mem::take(&mut line));
                        col = 0;
                    }
                    line.push(ch);
                    col += cw;
                }
            } else {
                line.push_str(word);
                col += word_w;
            }
        }
        out.push(line);
    }
    if out.is_empty() {
        out.push(String::new());
    }
    out
}

pub fn display_width(s: &str) -> usize {
    s.chars().map(|c| c.width().unwrap_or(0)).sum()
}

/// Clip to a display width, marking the cut with an ellipsis.
pub fn truncate(s: &str, width: usize) -> String {
    if display_width(s) <= width {
        return s.to_string();
    }
    if width == 0 {
        return String::new();
    }
    let mut out = String::new();
    let mut used = 0usize;
    for ch in s.chars() {
        let w = ch.width().unwrap_or(0);
        if used + w + 1 > width {
            break;
        }
        out.push(ch);
        used += w;
    }
    out.push('…');
    out
}

/// Pad to a display width (never truncates).
pub fn pad(s: &str, width: usize) -> String {
    let mut out = s.to_string();
    let used = display_width(s);
    if used < width {
        out.push_str(&" ".repeat(width - used));
    }
    out
}

pub fn line(text: impl Into<String>, style: Style) -> Line<'static> {
    Line::from(Span::styled(text.into(), style))
}

pub fn blank() -> Line<'static> {
    Line::default()
}
