use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;

#[derive(Deserialize)]
pub struct Fixture {
    pub chats: Vec<Chat>,
    pub page: Page,
    #[allow(dead_code)]
    pub repo: HashMap<String, RepoMeta>,
}

#[derive(Deserialize)]
pub struct Chat {
    pub id: String,
    #[allow(dead_code)]
    pub tag: String,
    #[allow(dead_code)]
    pub tagline: String,
    pub preview: String,
    pub unread: bool,
    pub watched: Vec<String>,
    pub msgs: Vec<Message>,
    pub canvas: Canvas,
    pub explain: Explain,
}

#[derive(Deserialize, Default)]
pub struct Message {
    pub kind: String,
    pub agent: Option<String>,
    pub when: Option<String>,
    pub text: Option<String>,
    pub file: Option<String>,
    pub stat: Option<String>,
    pub title: Option<String>,
    pub blurb: Option<String>,
    #[serde(default)]
    pub diff: Vec<(String, String)>,
    #[serde(default)]
    pub variants: Vec<(String, String)>,
    #[serde(default)]
    pub refs: Vec<Ref>,
    pub figure: Option<String>,
    pub foot: Option<String>,
    #[serde(default)]
    pub replies: Vec<Reply>,
    pub hidden: Option<Hidden>,
    pub cmd: Option<Cmd>,
    #[serde(default)]
    pub blocks: Vec<Block>,
    pub source: Option<Source>,
}

#[derive(Deserialize)]
pub struct Ref {
    #[allow(dead_code)]
    pub kind: String,
    pub id: String,
}

#[derive(Deserialize)]
pub struct Reply {
    pub who: String,
    pub when: String,
    pub text: String,
}

#[derive(Deserialize)]
pub struct Hidden {
    pub title: String,
    pub body: HiddenBody,
}

#[derive(Deserialize, Default)]
pub struct HiddenBody {
    pub p: Option<String>,
    pub figcap: Option<String>,
    pub code: Option<Code>,
    pub quote: Option<String>,
    pub table: Option<Table>,
    pub fine: Option<String>,
}

#[derive(Deserialize)]
pub struct Code {
    pub k: String,
    pub lines: Vec<String>,
}

#[derive(Deserialize)]
pub struct Cmd {
    pub cmd: String,
    #[allow(dead_code)]
    pub label: String,
    #[allow(dead_code)]
    pub tab: String,
}

#[derive(Deserialize)]
pub struct Source {
    pub domain: String,
    pub path: String,
    #[allow(dead_code)]
    pub url: String,
    #[allow(dead_code)]
    pub head: Option<String>,
    pub quote: String,
    #[serde(default)]
    pub code: Vec<String>,
}

#[derive(Deserialize)]
pub struct Table {
    pub cols: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Deserialize, Default)]
pub struct Block {
    pub kind: String,
    pub label: Option<String>,
    pub note: Option<String>,
    pub title: Option<String>,
    pub cap: Option<String>,
    #[serde(default)]
    pub items: Vec<serde_json::Value>,
    pub dur: Option<String>,
    pub meta: Option<String>,
    pub pct: Option<u32>,
    #[serde(default)]
    pub lines: Vec<String>,
    pub cols: Option<Vec<String>>,
    pub rows: Option<Vec<Vec<String>>>,
    #[serde(default)]
    pub nodes: Vec<String>,
    pub text: Option<String>,
    pub foot: Option<String>,
}

#[derive(Deserialize)]
pub struct Canvas {
    pub title: String,
    pub deck: String,
    pub from: String,
    pub times: Vec<String>,
    pub comps: Vec<Comp>,
}

#[derive(Deserialize)]
pub struct Comp {
    #[allow(dead_code)]
    pub id: String,
    pub kind: String,
    pub kicker: Option<String>,
    pub line: Option<String>,
    pub cap: Option<String>,
    pub title: Option<String>,
    pub figcap: Option<String>,
    #[serde(default)]
    pub lines: Vec<String>,
    pub body: Option<HiddenBody>,
}

#[derive(Deserialize)]
pub struct Explain {
    pub title: String,
    pub lede: String,
    pub body: Vec<ExplainBlock>,
}

#[derive(Deserialize)]
pub struct ExplainBlock {
    pub kind: String,
    pub text: Option<String>,
    #[serde(default)]
    pub items: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub title: String,
    pub deck: String,
    pub frame_url: String,
    pub version: String,
    pub eyebrow: String,
    pub h: String,
    pub lede: String,
    pub method: String,
    pub path: String,
    pub stable: String,
    pub params: Table,
    pub response: Vec<String>,
    pub hint: String,
    pub rate: Rate,
    pub figure: PageFigure,
}

#[derive(Deserialize)]
pub struct Rate {
    pub kicker: String,
    pub text: String,
}

#[derive(Deserialize)]
pub struct PageFigure {
    pub reads: Vec<String>,
    pub caption: String,
    pub figcap: String,
}

#[derive(Deserialize)]
pub struct RepoMeta {
    #[allow(dead_code)]
    pub dir: String,
    #[allow(dead_code)]
    pub when: String,
}

static FIXTURE: LazyLock<Fixture> = LazyLock::new(|| {
    serde_json::from_str(include_str!("fixture.json")).expect("embedded fixture.json is valid")
});

pub fn fixture() -> &'static Fixture {
    &FIXTURE
}

pub fn chat_index(id: &str) -> usize {
    fixture().chats.iter().position(|c| c.id == id).unwrap_or(0)
}
