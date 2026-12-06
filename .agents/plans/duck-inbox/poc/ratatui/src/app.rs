use crate::data::{fixture, Chat};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tab {
    Chat,
    Canvas,
    Files,
    Explain,
    Page,
}

impl Tab {
    pub const ALL: [Tab; 5] = [Tab::Chat, Tab::Canvas, Tab::Files, Tab::Explain, Tab::Page];

    pub fn index(self) -> usize {
        match self {
            Tab::Chat => 0,
            Tab::Canvas => 1,
            Tab::Files => 2,
            Tab::Explain => 3,
            Tab::Page => 4,
        }
    }

    pub fn from_index(i: usize) -> Tab {
        Tab::ALL[i.min(Tab::ALL.len() - 1)]
    }

    pub fn label(self) -> &'static str {
        match self {
            Tab::Chat => "chat",
            Tab::Canvas => "canvas",
            Tab::Files => "files",
            Tab::Explain => "explain",
            Tab::Page => "page",
        }
    }
}

pub struct App {
    pub chat: usize,
    pub tab: Tab,
    /// Lines scrolled up from the bottom. `0` follows the newest line;
    /// `usize::MAX / 2` pins the top. Rendering clamps it to the content.
    pub scroll: usize,
    pub context_open: bool,
    pub help_open: bool,
    pub hidden_open: bool,
    pub folded: bool,
    pub composer: String,
    pub composer_focused: bool,
    pub sent: Vec<String>,
    pub quit: bool,
}

impl Default for App {
    fn default() -> Self {
        App {
            chat: 0,
            tab: Tab::Chat,
            scroll: 0,
            context_open: false,
            help_open: false,
            hidden_open: false,
            folded: false,
            composer: String::new(),
            composer_focused: false,
            sent: Vec::new(),
            quit: false,
        }
    }
}

impl App {
    pub fn at(chat: usize, tab: Tab, scroll: usize) -> App {
        App {
            chat,
            tab,
            scroll,
            ..App::default()
        }
    }

    pub fn active(&self) -> &'static Chat {
        &fixture().chats[self.chat.min(fixture().chats.len() - 1)]
    }

    pub fn set_tab(&mut self, tab: Tab) {
        if tab == self.tab {
            return;
        }
        self.tab = tab;
        self.scroll = if tab == Tab::Chat { 0 } else { usize::MAX / 2 };
    }

    pub fn set_chat(&mut self, i: usize) {
        if i == self.chat || i >= fixture().chats.len() {
            return;
        }
        self.chat = i;
        self.scroll = 0;
        self.sent.clear();
        self.composer.clear();
    }

    pub fn key(&mut self, key: KeyEvent) {
        if key.kind != crossterm::event::KeyEventKind::Press {
            return;
        }
        if key.code == KeyCode::Char('c') && key.modifiers.contains(KeyModifiers::CONTROL) {
            self.quit = true;
            return;
        }
        if self.help_open {
            match key.code {
                KeyCode::Esc | KeyCode::Char('?') | KeyCode::Char('q') => self.help_open = false,
                _ => {}
            }
            return;
        }
        if self.composer_focused {
            match key.code {
                KeyCode::Esc => self.composer_focused = false,
                KeyCode::Enter => self.send(),
                KeyCode::Backspace => {
                    self.composer.pop();
                }
                KeyCode::Char(c) => self.composer.push(c),
                _ => {}
            }
            return;
        }
        match key.code {
            KeyCode::Char('q') => self.quit = true,
            KeyCode::Char('?') => self.help_open = true,
            KeyCode::Char('x') => self.context_open = !self.context_open,
            KeyCode::Char('/') => self.composer_focused = true,
            KeyCode::Char('j') | KeyCode::Down => self.scroll = self.scroll.saturating_sub(1),
            KeyCode::Char('k') | KeyCode::Up => self.scroll = self.scroll.saturating_add(1),
            KeyCode::Char('g') => self.scroll = usize::MAX / 2,
            KeyCode::Char('G') => self.scroll = 0,
            KeyCode::Char('h') => self.shift_tab(-1),
            KeyCode::Char('l') => self.shift_tab(1),
            KeyCode::Char('f') => self.folded = !self.folded,
            KeyCode::Char('v') => self.hidden_open = !self.hidden_open,
            KeyCode::Tab => self.shift_tab(1),
            KeyCode::BackTab => self.shift_tab(-1),
            KeyCode::Char(c @ '1'..='5') => self.set_chat((c as usize) - ('1' as usize)),
            _ => {}
        }
    }

    fn shift_tab(&mut self, delta: isize) {
        let n = Tab::ALL.len() as isize;
        let i = (self.tab.index() as isize + delta).rem_euclid(n) as usize;
        self.set_tab(Tab::from_index(i));
    }

    fn send(&mut self) {
        let text = self.composer.trim().to_string();
        if text.is_empty() {
            return;
        }
        self.composer.clear();
        self.sent.push(text);
        self.scroll = 0;
    }
}
