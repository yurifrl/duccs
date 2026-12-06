use crate::data::Chat;
use crate::text::blank;
use crate::theme::ink;
use crate::widgets::{hidden_body_lines, message_lines, prose, you_author};
use ratatui::text::Line;

pub fn build(chat: &Chat, width: usize, open_hidden: bool, sent: &[String]) -> Vec<Line<'static>> {
    let read = crate::widgets::reading(width);
    let mut out = Vec::new();
    for (i, m) in chat.msgs.iter().enumerate() {
        if i > 0 {
            out.push(blank());
        }
        out.extend(message_lines(m, width, open_hidden, true));
    }
    // Closed folds gather at the foot of the thread: the last screen always
    // shows what is still folded instead of burying it mid-scroll.
    if !open_hidden {
        for m in &chat.msgs {
            if let Some(h) = &m.hidden {
                out.push(blank());
                out.extend(hidden_body_lines(h, width, false));
            }
        }
    }
    for s in sent {
        out.push(blank());
        out.push(you_author("now"));
        out.extend(prose(s, read, ink()));
    }
    out
}
