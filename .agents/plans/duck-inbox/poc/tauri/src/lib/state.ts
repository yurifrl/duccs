/* In-memory render state, ported from mock.html. No persistence, no network. */
import { createSignal } from "solid-js";
import { WATCH0 } from "../fixtures/mockData";

export type Comment = {
  slug?: string;
  id?: string;
  ch: string;
  comp: string;
  surface?: string;
  compTitle: string;
  ver: number;
  when: string;
  text: string;
};

export type Reply = { who: string; text: string; when?: string };

export type MenuItem = { kind: string; id: string; label: string; desc?: string };
export type MenuSection = { title: string; items: MenuItem[] };

export type AgentDraft = {
  id: string | null;
  name: string;
  title: string;
  desc: string;
  cls: string;
  caps: string[];
  instruction: string;
  origin: string;
  replies: string;
  memories: string;
  skills: string[];
  sources: string[];
};

export type CommentTarget = { id: string; title: string; surface: string };

export type State = {
  ch: string;
  tab: string;
  roster: string[];
  watched: Record<string, string[]>;
  refs: { kind: string; id: string }[];
  openHidden: Set<string>;
  openMsgs: Set<string>;
  pinned: Set<string>;
  comments: Comment[];
  reactions: Record<string, Record<string, number>>;
  nmode: string;
  threads: Record<string, Reply[]>;
  threadOpen: { key: string; parent: Record<string, unknown>; ch: string } | null;
  commentMode: boolean;
  commentTarget: CommentTarget | null;
  commentSeq: number;
  fmFolded: boolean;
  pageVersion: number;
  version: Record<string, number>;
  unread: Set<string>;
  menu: { items: MenuItem[]; active: number; mode: string | null; html?: string };
  side: string;
  starred: Set<string>;
  filesOpen: boolean;
  mktTab: string;
  mktQ: string;
  mktFilter: string;
  mktCreate: boolean;
  skillPick: string | null;
  skillSel: Set<string>;
  unseenTabs: Set<string>;
  agentPage: { id: string | null; draft: AgentDraft } | null;
};

export const state: State = {
  ch: "one-pass",
  side: "threads",
  starred: new Set(["duck"]),
  tab: "thread",
  roster: ["duck", "syntax", "structures", "canvas", "watch", "docs", "explainer", "html"],
  watched: JSON.parse(JSON.stringify(WATCH0)),
  refs: [],
  openHidden: new Set(),
  openMsgs: new Set(),
  pinned: new Set(),
  comments: [
    { slug: "c1", ch: "one-pass", comp: "fig-loop", compTitle: "Two lanes, walked together", ver: 3, when: "09:24", text: "the two lanes are the whole point — keep them side by side, not one under the other." },
    { slug: "c2", ch: "one-pass", comp: "code-walk", compTitle: "Guard, then walk", ver: 3, when: "09:31", text: "show the index too, not just the value." },
    { slug: "c3", ch: "messages-catalog", comp: "bx-json", compTitle: "the message, as data", ver: 1, when: "10:02", text: "this block is the key to the whole catalog — say so in the note." },
    { slug: "c4", ch: "one-pass", comp: "hp-hero", compTitle: "GET /walk", ver: 2, when: "09:40", text: "call out that reads is per item, not per pass.", surface: "page" }
  ],
  reactions: {},
  nmode: "open",
  threads: {
    "one-pass#1": [
      { who: "you", text: "why the two lanes and not a single pass with a flag?", when: "09:22" },
      { who: "duck", text: "because the flag is the thing you forget to reset. two lanes cannot drift.", when: "09:23" }
    ]
  },
  threadOpen: null,
  commentMode: false,
  commentTarget: null,
  commentSeq: 4,
  fmFolded: false,
  pageVersion: 2,
  version: { "one-pass": 3, "the-shelf": 3, "guard-clauses": 3, "reading-lines": 3, "messages-catalog": 1 },
  unread: new Set(["reading-lines", "messages-catalog"]),
  menu: { items: [], active: 0, mode: null },
  filesOpen: false,
  mktTab: "agents",
  mktQ: "",
  mktFilter: "all",
  mktCreate: false,
  skillPick: null,
  skillSel: new Set(),
  unseenTabs: new Set(["canvas", "files", "explain", "page"]),
  agentPage: null
};

export const [tick, setTick] = createSignal(0);
export const bump = () => setTick((n) => n + 1);

export const [toastMsg, setToastMsg] = createSignal("");
let toastTimer: number | undefined;
export function toast(msg: string) {
  setToastMsg(msg);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setToastMsg(""), 1900);
}

export const [menuOpen, setMenuOpen] = createSignal(false);
