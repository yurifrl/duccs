//! Window state, keyboard, and composition.

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;

use gpui_kit::base::input::InputEvent;
use gpui_kit::component::input::InputState;
use gpui_kit::*;

use crate::data::{Fixture, Message};
use crate::panels;
use crate::shell;
use crate::theme::*;
use crate::thread;

pub const COL_W: f32 = 720.;
pub const RAIL_W: f32 = 72.;
pub const SIDE_W: f32 = 288.;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum TabId {
    Chat,
    Canvas,
    Files,
    Explain,
    Page,
}

impl TabId {
    pub const ALL: [TabId; 5] = [
        TabId::Chat,
        TabId::Canvas,
        TabId::Files,
        TabId::Explain,
        TabId::Page,
    ];

    pub fn index(self) -> usize {
        match self {
            TabId::Chat => 0,
            TabId::Canvas => 1,
            TabId::Files => 2,
            TabId::Explain => 3,
            TabId::Page => 4,
        }
    }
}

actions!(
    duck,
    [
        ScrollDown,
        ScrollUp,
        ToTop,
        ToBottom,
        NextTab,
        PrevTab,
        Chat1,
        Chat2,
        Chat3,
        Chat4,
        Chat5,
        ToggleHelp,
        FocusComposer,
        Quit,
        NextVersion,
        PrevVersion,
        ToggleHidden,
        ToggleDiff,
        Escape
    ]
);

pub struct DuckApp {
    pub fixture: Fixture,
    pub chat: usize,
    pub tab: TabId,
    pub versions: Vec<usize>,
    pub open_hidden: HashSet<String>,
    pub diff_open: bool,
    pub help: bool,
    pub thread_scroll: ScrollHandle,
    pub panel_scroll: ScrollHandle,
    pub input: Entity<InputState>,
    pub focus: FocusHandle,
    pub capture: Option<PathBuf>,
    pending_send: bool,
    _input_events: Subscription,
}

impl DuckApp {
    pub fn new(
        window: &mut Window,
        cx: &mut Context<Self>,
        state: &str,
        capture: Option<PathBuf>,
    ) -> Self {
        let fixture = Fixture::load();
        let (chat, tab, bottom) = resolve(state);
        let versions = fixture
            .chats
            .iter()
            .map(|c| c.canvas.times.len().max(1))
            .collect();
        let placeholder = placeholder_for(&fixture.chats[chat]);
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(placeholder));
        let focus = cx.focus_handle();
        let input_events = cx.subscribe(&input, |this, _, event: &InputEvent, cx| match event {
            InputEvent::PressEnter { .. } => {
                this.pending_send = true;
                cx.notify();
            }
            InputEvent::Change | InputEvent::Focus | InputEvent::Blur => cx.notify(),
        });

        let thread_scroll = ScrollHandle::new();
        if bottom {
            let handle = thread_scroll.clone();
            cx.spawn(async move |this, cx| {
                cx.background_executor()
                    .timer(Duration::from_millis(350))
                    .await;
                // `scroll_to_bottom` only raises a flag the next paint consumes,
                // so the window has to be asked for that paint.
                handle.scroll_to_bottom();
                this.update(cx, |_, cx| cx.notify()).ok();
            })
            .detach();
        }

        if capture.is_some() {
            let executor = cx.background_executor().clone();
            cx.spawn_in(window, async move |this, cx| {
                executor.timer(Duration::from_millis(1400)).await;
                this.update_in(cx, |this, window, cx| {
                    if let Some(path) = &this.capture {
                        if let Ok(image) = window.render_to_image() {
                            let _ = image.save(path);
                        }
                        cx.quit();
                    }
                })
                .ok();
            })
            .detach();
        }

        cx.activate(true);
        window.activate_window();

        Self {
            fixture,
            chat,
            tab,
            versions,
            open_hidden: HashSet::new(),
            diff_open: true,
            help: false,
            thread_scroll,
            panel_scroll: ScrollHandle::new(),
            input,
            focus,
            capture,
            pending_send: false,
            _input_events: input_events,
        }
    }

    pub fn select_chat(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        if index >= self.fixture.chats.len() || index == self.chat {
            return;
        }
        self.chat = index;
        let placeholder = placeholder_for(&self.fixture.chats[index]);
        self.input.update(cx, |state, cx| {
            state.set_placeholder(placeholder, window, cx);
            state.set_value("", window, cx);
        });
        self.thread_scroll.set_offset(point(px(0.), px(0.)));
        cx.notify();
    }

    pub fn goto_tab(&mut self, tab: TabId, cx: &mut Context<Self>) {
        if self.tab == tab {
            return;
        }
        self.tab = tab;
        self.panel_scroll.set_offset(point(px(0.), px(0.)));
        cx.notify();
    }

    pub fn goto_tab_str(&mut self, name: &str, cx: &mut Context<Self>) {
        let tab = match name {
            "canvas" => TabId::Canvas,
            "files" => TabId::Files,
            "explain" => TabId::Explain,
            "page" => TabId::Page,
            _ => TabId::Chat,
        };
        self.goto_tab(tab, cx);
    }

    pub fn cycle_tab(&mut self, delta: i32, cx: &mut Context<Self>) {
        let n = TabId::ALL.len() as i32;
        let next = ((self.tab.index() as i32 + delta).rem_euclid(n)) as usize;
        self.goto_tab(TabId::ALL[next], cx);
    }

    pub fn cycle_version(&mut self, delta: i32, cx: &mut Context<Self>) {
        let n = self.fixture.chats[self.chat].canvas.times.len().max(1) as i32;
        let cur = self.versions[self.chat] as i32;
        self.versions[self.chat] = ((cur - 1 + delta).rem_euclid(n) + 1) as usize;
        cx.notify();
    }

    pub fn toggle_help(&mut self, cx: &mut Context<Self>) {
        self.help = !self.help;
        cx.notify();
    }

    pub fn toggle_diff(&mut self, cx: &mut Context<Self>) {
        self.diff_open = !self.diff_open;
        cx.notify();
    }

    pub fn toggle_hidden(&mut self, cx: &mut Context<Self>) {
        let keys = self.fixture.chats[self.chat].hidden_keys();
        if keys.is_empty() {
            return;
        }
        let all_open = keys.iter().all(|key| self.open_hidden.contains(key));
        for key in keys {
            if all_open {
                self.open_hidden.remove(&key);
            } else {
                self.open_hidden.insert(key);
            }
        }
        cx.notify();
    }

    pub fn toggle_key(&mut self, key: &str, cx: &mut Context<Self>) {
        if !self.open_hidden.remove(key) {
            self.open_hidden.insert(key.to_string());
        }
        cx.notify();
    }

    pub fn watch(&mut self, name: &str, cx: &mut Context<Self>) {
        let chat = &mut self.fixture.chats[self.chat];
        if !chat.watched.iter().any(|w| w == name) {
            chat.watched.push(name.to_string());
        }
        cx.notify();
    }

    pub fn unwatch(&mut self, name: &str, cx: &mut Context<Self>) {
        let chat = &mut self.fixture.chats[self.chat];
        chat.watched.retain(|w| w != name);
        cx.notify();
    }

    pub fn focus_composer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let handle = self.input.read(cx).focus_handle(cx).clone();
        window.focus(&handle, cx);
        cx.notify();
    }

    pub fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.input.read(cx).value().trim().to_string();
        if text.is_empty() {
            return;
        }
        self.fixture.chats[self.chat].msgs.push(Message {
            kind: "you".to_string(),
            when: Some("now".to_string()),
            text: Some(text),
            ..Default::default()
        });
        self.input.update(cx, |state, cx| {
            state.set_value("", window, cx);
        });
        window.focus(&self.focus, cx);
        self.thread_scroll.scroll_to_bottom();
        cx.notify();
    }

    pub fn scroll_by(&self, dy: f32) {
        let handle = self.scroll_handle();
        let offset = handle.offset();
        let max = handle.max_offset();
        let limit = if max.y > px(0.) { max.y } else { px(0.) };
        let y = (offset.y + px(dy)).max(px(0.)).min(limit);
        handle.set_offset(point(offset.x, y));
    }

    pub fn scroll_handle(&self) -> &ScrollHandle {
        if self.tab == TabId::Chat {
            &self.thread_scroll
        } else {
            &self.panel_scroll
        }
    }

    fn thread_body(&self, cx: &mut Context<Self>) -> AnyElement {
        let chat = &self.fixture.chats[self.chat];
        let content = thread::render(chat, &self.open_hidden, self.diff_open, cx);
        self.scroll_body(content, &self.thread_scroll, "thread-scroll", cx)
    }

    fn panel_body(&self, cx: &mut Context<Self>) -> AnyElement {
        let chat = &self.fixture.chats[self.chat];
        let content = match self.tab {
            TabId::Canvas => panels::canvas(chat, self.versions[self.chat]),
            TabId::Files => panels::files(chat, &self.fixture.repo, cx),
            TabId::Explain => panels::explain(chat),
            TabId::Page => panels::page(&self.fixture.page),
            TabId::Chat => unreachable!(),
        };
        self.scroll_body(content, &self.panel_scroll, "panel-scroll", cx)
    }

    fn scroll_body(
        &self,
        content: Div,
        handle: &ScrollHandle,
        id: &'static str,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        div()
            .id(format!("{id}-body"))
            .flex_1()
            .min_h(px(0.))
            .flex()
            .flex_col()
            .key_context("Thread")
            .track_focus(&self.focus)
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, _, window, cx| {
                    window.focus(&this.focus, cx);
                }),
            )
            .on_action(cx.listener(|this, _: &ScrollDown, _, cx| {
                this.scroll_by(72.);
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ScrollUp, _, cx| {
                this.scroll_by(-72.);
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ToTop, _, cx| {
                this.scroll_handle().set_offset(point(px(0.), px(0.)));
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &ToBottom, _, cx| {
                this.scroll_handle().scroll_to_bottom();
                cx.notify();
            }))
            .on_action(cx.listener(|this, _: &NextTab, _, cx| this.cycle_tab(1, cx)))
            .on_action(cx.listener(|this, _: &PrevTab, _, cx| this.cycle_tab(-1, cx)))
            .on_action(cx.listener(|this, _: &Chat1, window, cx| this.select_chat(0, window, cx)))
            .on_action(cx.listener(|this, _: &Chat2, window, cx| this.select_chat(1, window, cx)))
            .on_action(cx.listener(|this, _: &Chat3, window, cx| this.select_chat(2, window, cx)))
            .on_action(cx.listener(|this, _: &Chat4, window, cx| this.select_chat(3, window, cx)))
            .on_action(cx.listener(|this, _: &Chat5, window, cx| this.select_chat(4, window, cx)))
            .on_action(cx.listener(|this, _: &ToggleHelp, _, cx| this.toggle_help(cx)))
            .on_action(cx.listener(|this, _: &ToggleHidden, _, cx| this.toggle_hidden(cx)))
            .on_action(cx.listener(|this, _: &ToggleDiff, _, cx| this.toggle_diff(cx)))
            .on_action(cx.listener(|this, _: &NextVersion, _, cx| this.cycle_version(1, cx)))
            .on_action(cx.listener(|this, _: &PrevVersion, _, cx| this.cycle_version(-1, cx)))
            .on_action(cx.listener(|this, _: &FocusComposer, window, cx| {
                this.focus_composer(window, cx)
            }))
            .on_action(cx.listener(|this, _: &Quit, _, cx| {
                let _ = this;
                cx.quit();
            }))
            .child(
                div()
                    .id(id)
                    .flex_1()
                    .min_h(px(0.))
                    .track_scroll(handle)
                    .overflow_y_scroll()
                    .child(
                        div()
                            .w_full()
                            .flex()
                            .flex_shrink_0()
                            .justify_center()
                            .child(content),
                    ),
            )
            .into_any_element()
    }
}

impl Render for DuckApp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if self.pending_send {
            self.pending_send = false;
            self.send(window, cx);
        }

        let focused = self.input.read(cx).focus_handle(cx).is_focused(window);
        let can_send = !self.input.read(cx).value().trim().is_empty();
        let chat = &self.fixture.chats[self.chat];

        let body = if self.tab == TabId::Chat {
            self.thread_body(cx)
        } else {
            self.panel_body(cx)
        };

        let mut main = div()
            .flex_1()
            .min_w(px(0.))
            .h_full()
            .flex()
            .flex_col()
            .child(shell::room_head(chat))
            .child(shell::tabs(chat, self.tab, self.versions[self.chat], cx))
            .child(body)
            .child(shell::working_strip(chat));

        if self.tab == TabId::Chat {
            main = main.child(shell::composer(&self.input, chat, focused, can_send, cx));
        }
        main = main.child(shell::status_bar(chat, self.tab, cx));

        let mut root = div()
            .key_context("Duck")
            .size_full()
            .flex()
            .bg(paper())
            .text_color(ink())
            .on_action(cx.listener(|this, _: &Escape, window, cx| {
                if this.help {
                    this.toggle_help(cx);
                } else {
                    window.focus(&this.focus, cx);
                    cx.notify();
                }
            }))
            .child(shell::rail(&self.fixture.chats, self.chat, cx))
            .child(shell::sidebar(&self.fixture.chats, self.chat, cx))
            .child(main);

        if self.help {
            root = root.child(shell::help(cx));
        }
        root
    }
}

fn placeholder_for(chat: &crate::data::Chat) -> String {
    format!(
        "message #{} — @ to mention a duck, /files name.md to pick a file",
        chat.id
    )
}

/// `--state` maps to a room, a tab, and whether the column starts at the bottom.
pub fn resolve(state: &str) -> (usize, TabId, bool) {
    match state {
        "thread-bottom" => (0, TabId::Chat, true),
        "canvas" => (0, TabId::Canvas, false),
        "files" => (0, TabId::Files, false),
        "page" => (0, TabId::Page, false),
        "catalog" => (4, TabId::Chat, false),
        _ => (0, TabId::Chat, false),
    }
}
