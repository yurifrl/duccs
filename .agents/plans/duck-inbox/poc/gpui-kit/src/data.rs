//! The fixture: five rooms, their threads, canvases, explainers, the page, and
//! the repo file table. Every string here is lifted verbatim from the terminal
//! POC's `data.ts`, which in turn came from the web mock.

use std::collections::HashMap;

use serde::Deserialize;

#[derive(Deserialize, Clone, Debug)]
pub struct Fixture {
    pub chats: Vec<Chat>,
    pub page: Page,
    pub repo: HashMap<String, RepoMeta>,
}

impl Fixture {
    pub fn load() -> Self {
        serde_json::from_str(include_str!("data.json")).expect("fixture parses")
    }
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub tag: String,
    pub tagline: String,
    pub preview: String,
    pub unread: bool,
    pub watched: Vec<String>,
    pub msgs: Vec<Message>,
    pub canvas: Canvas,
    pub explain: Explain,
}

impl Chat {
    /// Two letters for the dark rail, e.g. `one-pass` -> `op`.
    pub fn monogram(&self) -> String {
        self.id
            .split('-')
            .filter_map(|part| part.chars().next())
            .take(2)
            .collect()
    }

    pub fn hidden_keys(&self) -> Vec<String> {
        self.msgs
            .iter()
            .enumerate()
            .filter(|(_, m)| m.hidden.is_some())
            .map(|(i, _)| format!("{}#{i}", self.id))
            .collect()
    }
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub kind: String,
    #[serde(default)]
    pub agent: Option<String>,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub file: Option<String>,
    #[serde(default)]
    pub stat: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub blurb: Option<String>,
    #[serde(default)]
    pub foot: Option<String>,
    #[serde(default)]
    pub figure: Option<String>,
    #[serde(default)]
    pub figcap: Option<String>,
    #[serde(default)]
    pub hidden: Option<Hidden>,
    #[serde(default)]
    pub diff: Vec<(String, String)>,
    #[serde(default)]
    pub variants: Vec<(String, String)>,
    #[serde(default)]
    pub refs: Vec<Ref>,
    #[serde(default)]
    pub replies: Vec<Reply>,
    #[serde(default)]
    pub source: Option<Source>,
    #[serde(default)]
    pub cmd: Option<Cmd>,
    #[serde(default)]
    pub blocks: Vec<Block>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Ref {
    pub kind: String,
    pub id: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Reply {
    pub who: String,
    pub text: String,
    pub when: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub domain: String,
    pub path: String,
    pub url: String,
    pub head: String,
    pub quote: String,
    #[serde(default)]
    pub code: Vec<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Cmd {
    pub cmd: String,
    pub label: String,
    pub tab: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Hidden {
    pub title: String,
    #[serde(default)]
    pub promise: Option<String>,
    pub body: HiddenBody,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HiddenBody {
    #[serde(default)]
    pub p: Option<String>,
    #[serde(default)]
    pub fine: Option<String>,
    #[serde(default)]
    pub quote: Option<String>,
    #[serde(default)]
    pub figcap: Option<String>,
    #[serde(default)]
    pub code: Option<CodeBody>,
    #[serde(default)]
    pub table: Option<Table>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct CodeBody {
    pub k: String,
    pub lines: Vec<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Table {
    pub cols: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub kind: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub cap: Option<String>,
    #[serde(default)]
    pub kicker: Option<String>,
    #[serde(default)]
    pub meta: Option<String>,
    #[serde(default)]
    pub meta_line: Option<String>,
    #[serde(default)]
    pub pct: Option<u32>,
    #[serde(default)]
    pub dur: Option<String>,
    #[serde(default)]
    pub foot: Option<String>,
    #[serde(default)]
    pub i: Option<u32>,
    #[serde(default)]
    pub n: Option<u32>,
    #[serde(default)]
    pub lines: Vec<String>,
    #[serde(default)]
    pub nodes: Vec<String>,
    #[serde(default)]
    pub items: Vec<Item>,
    #[serde(default)]
    pub cols: Vec<String>,
    #[serde(default)]
    pub rows: Vec<Vec<String>>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum Item {
    Text(String),
    Pair { t: String, d: String },
    Stat { v: String, k: String },
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Canvas {
    pub title: String,
    pub deck: String,
    pub from: String,
    pub times: Vec<String>,
    pub comps: Vec<Comp>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Comp {
    pub id: String,
    pub since: usize,
    pub kind: String,
    #[serde(default)]
    pub kicker: String,
    #[serde(default)]
    pub line: Option<String>,
    #[serde(default)]
    pub cap: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub figcap: Option<String>,
    #[serde(default)]
    pub lines: Vec<String>,
    #[serde(default)]
    pub body: Option<HiddenBody>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Explain {
    pub title: String,
    pub lede: String,
    pub body: Vec<ExplainBlock>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ExplainBlock {
    H3 { text: String },
    P { text: String },
    Note { text: String },
    Ul { items: Vec<String> },
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub eyebrow: String,
    pub title: String,
    pub deck: String,
    pub version: String,
    pub frame_url: String,
    pub method: String,
    pub path: String,
    pub stable: String,
    pub params: Table,
    pub response: Vec<String>,
    pub hint: String,
    pub rate: Rate,
    pub figure: Figure,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Rate {
    pub kicker: String,
    pub text: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Figure {
    pub reads: Vec<String>,
    pub caption: String,
    pub figcap: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct RepoMeta {
    pub dir: String,
    pub when: String,
}
