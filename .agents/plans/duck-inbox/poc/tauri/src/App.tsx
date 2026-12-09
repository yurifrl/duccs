/* Solid shell for the duck inbox render mock.
   The markup is the mock's own body markup (shell.ts); every dynamic region is filled by the
   ported string builders in html.ts, exactly like the original innerHTML renderers. */
import { createEffect, onMount } from "solid-js";
import { CH } from "./fixtures/mockData";
import { bump, state, tick, toastMsg } from "./lib/state";
import {
  agentPageHtml,
  canvasHtml,
  channelsHtml,
  decoratePage,
  dockHtml,
  explainHtml,
  fileResultsHtml,
  filesPageHtml,
  marketHtml,
  marketListHtml,
  pageHtml,
  rosterHtml,
  threadHtml,
} from "./lib/html";
import { SHELL } from "./lib/shell";
import {
  addWatch,
  cancelComment,
  closeFiles,
  closeSheet,
  closeThread,
  createSkill,
  deleteSelectedSkills,
  filterFiles,
  hideMenu,
  moveMenu,
  openAgentPage,
  openCommands,
  openFiles,
  openMention,
  openThread,
  pickMenuItem,
  postComment,
  postThreadReply,
  react,
  removeAgent,
  removeWatch,
  saveAgent,
  selectAllSkills,
  sendMessage,
  setChannel,
  setFmFolded,
  setMktFilter,
  setMktQ,
  setMktTab,
  setNmode,
  setSide,
  setSkillPick,
  setTab,
  setVersion,
  startSkillCreate,
  targetComment,
  threadPanelHtml,
  toggleCap,
  toggleCommentMode,
  toggleHidden,
  toggleHiddenMsg,
  togglePin,
  toggleSkillSel,
  unref,
  addMarket,
  attachSkill,
  detachSkill,
} from "./lib/actions";

const el = (id: string) => document.getElementById(id);
const all = <T extends Element>(sel: string) => Array.from(document.querySelectorAll<T>(sel));

function renderAll() {
  // rail + side panels
  all<HTMLButtonElement>(".rail-btn").forEach((b) => {
    const on = b.dataset.side === state.side;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const room = el("room");
  if (room) {
    room.dataset.tab = state.tab;
    room.dataset.view = state.side === "market" ? "market" : "room";
  }
  for (const s of ["threads", "library", "market"]) {
    const n = el("side-" + s);
    if (n) n.hidden = state.side !== s;
  }

  const set = (id: string, html: string) => {
    const n = el(id);
    if (n) n.innerHTML = html;
  };
  const text = (id: string, v: string) => {
    const n = el(id);
    if (n) n.textContent = v;
  };

  set("channels", channelsHtml());
  set("roster", rosterHtml());
  set("market-list", marketListHtml());

  const ch = CH[state.ch];
  text("ch-tag", ch.tag);
  text("ch-name", state.ch);
  text("thread-count", String(ch.msgs.length));
  text("tab-version", "v" + state.version[state.ch]);
  text("tab-page", "v" + state.pageVersion);
  text("tab-watch", String(state.watched[state.ch].length));
  text("tab-explain", "v2");
  for (const t of ["canvas", "files", "explain", "page"]) {
    const d = el("dot-" + t);
    if (d) d.hidden = !state.unseenTabs.has(t);
  }
  for (const t of ["thread", "canvas", "files", "explain", "page"]) {
    const i = el("v-" + t) as HTMLInputElement | null;
    if (i) i.checked = state.tab === t;
  }
  const box = el("box") as HTMLTextAreaElement | null;
  if (box) box.placeholder = `message #${state.ch} — @ to mention a duck, /files name.md to pick a file`;

  set("thread", threadHtml());
  if (state.tab === "canvas") set("panel-canvas", canvasHtml());
  else set("panel-canvas", "");
  if (state.tab === "files") set("panel-files", filesPageHtml());
  else set("panel-files", "");
  if (state.tab === "explain") set("panel-explain", explainHtml());
  else set("panel-explain", "");
  if (state.tab === "page") {
    const p = el("panel-page");
    if (p) {
      p.innerHTML = pageHtml();
      decoratePage(p);
    }
  } else set("panel-page", "");

  // thread side panel
  const tp = el("tpanel");
  if (tp) {
    tp.hidden = !state.threadOpen;
    tp.classList.toggle("is-open", !!state.threadOpen);
    if (state.threadOpen) {
      const sub = el("tpanel-sub");
      const body = el("tpanel-body");
      const html = threadPanelHtml();
      if (sub) sub.innerHTML = html.sub;
      if (body) body.innerHTML = html.body;
    }
  }

  // composer refs + menu
  set("refs", refsHtml());
  const menu = el("menu");
  if (menu) {
    if (state.menu.mode) {
      menu.hidden = false;
      menu.innerHTML = state.menu.html || "";
      Array.from(menu.querySelectorAll<HTMLButtonElement>(".mi")).forEach((b, i) => b.classList.toggle("is-on", i === state.menu.active));
    } else {
      menu.hidden = true;
      menu.innerHTML = "";
    }
  }

  // files dock
  const dock = el("files-modal");
  if (dock) dock.hidden = !state.filesOpen;
  const zone = el("composer-zone");
  if (zone) zone.classList.toggle("is-docked", !!state.filesOpen);
  if (state.filesOpen) {
    const body = el("watched-list");
    if (body) body.innerHTML = dockHtml();
    set("file-results", fileResultsHtml((el("file-q") as HTMLInputElement | null)?.value || ""));
    text("files-title", "watching in #" + state.ch);
    text("files-count", `${state.watched[state.ch].length} watched in #${state.ch}`);
    const sub = el("files-sub");
    if (sub) {
      sub.innerHTML = `Duck reads what's watched here. <b>/files</b> in the composer opens this list; <b>/files name.md</b> attaches a file to the message. Adding a file queues its edits into <b>#${state.ch}</b>'s thread.`;
    }
  }

  // market
  all<HTMLButtonElement>(".mkt-tab").forEach((b) => b.classList.toggle("is-on", b.dataset.mkt === state.mktTab));
  text("mkt-agents-n", String(marketAgentsLeft()));
  text("mkt-skills-n", String(skillCount()));
  if (state.side === "market") {
    set("panel-market", marketHtml());
    set("mkt-roster", marketSideHtml());
  }

  // agent sheet
  const sheet = el("asheet");
  if (sheet) {
    sheet.hidden = !state.agentPage;
    sheet.classList.toggle("is-open", !!state.agentPage);
    if (state.agentPage) set("asheet-body", agentPageHtml());
  }
}

function refsHtml() {
  // local copy: composer reference chips
  return state.refs
    .map((r: { kind: string; id: string }, i: number) =>
      r.kind === "file"
        ? `<span class="ref"><i>file</i>${r.id}<button type="button" data-unref="${i}" aria-label="remove ${r.id}">×</button></span>`
        : `<span class="ref agent"><i>@</i>${r.id}<button type="button" data-unref="${i}" aria-label="remove ${r.id}">×</button></span>`)
    .join("");
}

import { AGENTS, MARKET, SKILLS } from "./fixtures/mockData";
import { marketSideHtml } from "./lib/html";
function marketAgentsLeft() {
  return MARKET.filter((m: { id: string }) => !AGENTS[m.id]).length;
}
function skillCount() {
  return SKILLS.length;
}

function wire() {
  const root = document.getElementById("root")!;

  // click delegation, mirroring the mock's single document listener
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const hit = (sel: string) => t.closest(sel) as HTMLElement | null;

    if (hit("[data-fmtoggle]")) return setFmFolded();
    const chan = hit("[data-ch]");
    if (chan) return setChannel(chan.dataset.ch!);
    const side = hit(".rail-btn");
    if (side) return setSide(side.dataset.side!);
    const vbtn = hit("[data-version]");
    if (vbtn) return setVersion(Number(vbtn.dataset.version));
    if (hit("[data-cmode]")) return toggleCommentMode();
    const gp = hit("[data-goto-page]");
    if (gp) return targetComment("page", gp.dataset.gotoPage!, gp.dataset.title || gp.dataset.gotoPage!);
    const gc = hit("[data-goto]");
    if (gc) return targetComment("canvas", gc.dataset.goto!, gc.dataset.title || gc.dataset.goto!);
    if (hit("[data-cpost]")) return postComment((el("cbox-text") as HTMLTextAreaElement | null)?.value || "");
    if (hit("[data-ccancel]")) return cancelComment();
    const tgl = hit("[data-toggle]");
    if (tgl) {
      const c = tgl.closest(".hidden-comp") as HTMLElement | null;
      if (c?.dataset.hid) return toggleHidden(c.dataset.hid);
    }
    const nm = hit("[data-nmode]");
    if (nm) return setNmode(nm.dataset.nmode!);
    const rx = hit("[data-react]");
    if (rx) return react(rx.dataset.react!, rx.dataset.emoji || rx.textContent || "");
    const rep = hit("[data-reply]");
    if (rep) return openThread(rep.dataset.reply!);
    const hm = hit("[data-hmsg]");
    if (hm) return toggleHiddenMsg(hm.dataset.hmsg!);
    if (hit("#tclose")) return closeThread();
    const mi = hit(".mi");
    if (mi) return pickMenuItem(Number(mi.dataset.idx));
    const ur = hit("[data-unref]");
    if (ur) return unref(Number(ur.dataset.unref));
    if (hit("#files-close")) return closeFiles();
    const add = hit("#file-results [data-add]");
    if (add) return addWatch(add.dataset.add!);
    const mkt = hit("[data-mkt]");
    if (mkt) return setMktTab(mkt.dataset.mkt!);
    const mf = hit("[data-mfilter]");
    if (mf) return setMktFilter(mf.dataset.mfilter!);
    if (hit("#mkt-create-agent")) return openAgentPage(null);
    const am = hit("[data-add-market]");
    if (am) return addMarket(am.dataset.addMarket!);
    const sad = hit("[data-sadd]");
    if (sad) return attachSkill(sad.dataset.sadd!, state.skillPick);
    const sdt = hit("[data-sdetach]");
    if (sdt) {
      const [aid, sid] = sdt.dataset.sdetach!.split(":");
      return detachSkill(aid, sid);
    }
    if (hit("[data-sall]")) return selectAllSkills();
    if (hit("[data-sdel]")) return deleteSelectedSkills();
    if (hit("[data-screate]")) return createSkill();
    if (hit("[data-skcreate]")) return startSkillCreate();
    const sp = hit("[data-spick]");
    if (sp) return setSkillPick(sp.dataset.spick!);
    const ed = hit("[data-edit-agent]");
    if (ed) return openAgentPage(ed.dataset.editAgent!);
    const rm = hit("[data-rm]");
    if (rm) return removeAgent(rm.dataset.rm!);
    if (hit("#agsave")) return saveAgent();
    if (hit("#agcancel") || hit("#agclose")) return closeSheet();
    if (hit("#agdel")) return removeAgent(state.agentPage?.id);
  });

  root.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    const pin = t.closest("[data-pin]") as HTMLInputElement | null;
    if (pin) {
      const c = pin.closest(".hidden-comp") as HTMLElement | null;
      if (c?.dataset.hid) return togglePin(c.dataset.hid, pin.checked);
    }
    const off = t.closest("[data-off]") as HTMLInputElement | null;
    if (off) return removeWatch(off.dataset.off!);
    const cap = t.closest("[data-cap]") as HTMLInputElement | null;
    if (cap) return toggleCap(cap.dataset.cap!, cap.checked);
    const sel = t.closest("[data-sel]") as HTMLInputElement | null;
    if (sel) return toggleSkillSel(sel.dataset.sel!);
    const tin = t.closest(".tab-in") as HTMLInputElement | null;
    if (tin) return setTab(tin.id.replace("v-", ""));
  });

  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "file-q") return filterFiles((t as HTMLInputElement).value);
    if (t.id === "box") {
      const box = t as HTMLTextAreaElement;
      grow(box);
      const caret = box.selectionStart || 0;
      const before = box.value.slice(0, caret);
      const mention = before.match(/(?:^|\s)@([\w./-]*)$/);
      if (mention) return openMention(mention[1]);
      if (box.value.startsWith("/") && !box.value.includes("\n")) return openCommands(box.value.slice(1));
      hideMenu();
      return;
    }
    if (t.id === "mkt-q") return setMktQ((t as HTMLInputElement).value);
  });

  root.addEventListener("keydown", (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key === "Escape") {
      if (state.filesOpen) closeFiles();
      if (state.threadOpen) closeThread();
      if (state.agentPage) closeSheet();
      hideMenu();
      return;
    }
    const t = ev.target as HTMLElement;
    if (t.id === "box") {
      if (state.menu.mode) {
        if (ev.key === "ArrowDown") return ev.preventDefault(), moveMenu(1);
        if (ev.key === "ArrowUp") return ev.preventDefault(), moveMenu(-1);
        if (ev.key === "Enter" && !ev.shiftKey) return ev.preventDefault(), pickMenuItem(state.menu.active);
      }
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        return sendMessage();
      }
    }
    if (t.id === "tinput" && ev.key === "Enter") {
      ev.preventDefault();
      return postThreadReply();
    }
    if (t.id === "file-q" && ev.key === "Enter") {
      ev.preventDefault();
      const first = document.querySelector("#file-results [data-add]") as HTMLElement | null;
      if (first) addWatch(first.dataset.add!);
    }
  });

  el("composer")?.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });
  el("tform")?.addEventListener("submit", (e) => {
    e.preventDefault();
    postThreadReply();
  });
}

function grow(box: HTMLTextAreaElement) {
  box.style.height = "auto";
  box.style.height = Math.min(box.scrollHeight, 220) + "px";
}

function captureQuery() {
  const injected = (window as unknown as { __DUCK_STATE?: string }).__DUCK_STATE;
  return new URLSearchParams(injected ?? location.search);
}

function applyQuery() {
  const q = captureQuery();
  if (q.get("ch")) state.ch = q.get("ch")!;
  if (q.get("tab")) state.tab = q.get("tab")!;
  if (q.get("side")) state.side = q.get("side")!;
}

export default function App() {
  onMount(() => {
    const root = document.getElementById("root")!;
    root.innerHTML = SHELL;
    applyQuery();
    wire();
    bump();
    queueMicrotask(() => {
      const q = captureQuery();
      if (q.get("scroll") === "bottom") {
        let left = 6;
        const down = () => {
          const zone = document.getElementById("composer-zone");
          if (zone) zone.scrollIntoView({ block: "end" });
          window.scrollTo(0, document.documentElement.scrollHeight);
          if (--left > 0) setTimeout(down, 120);
        };
        setTimeout(down, 200);
      }
      if (q.get("mode") === "comment") toggleCommentMode();
      if (q.get("files") === "1") openFiles();
      if (q.get("thread")) openThread(q.get("thread")!);
    });
  });

  createEffect(() => {
    tick();
    renderAll();
  });

  createEffect(() => {
    const m = toastMsg();
    const n = el("toast");
    if (!n) return;
    n.textContent = m;
    n.hidden = !m;
  });

  return null;
}
