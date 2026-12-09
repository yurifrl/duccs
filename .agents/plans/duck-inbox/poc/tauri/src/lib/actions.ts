// @ts-nocheck — verbatim port of mock.html renderers/data; typed at the shell boundary.
/* Behaviours ported from mock.html — mutate `state`, then bump() so the shell re-renders. */
import {
  AGENTS, CH, MARKET, REPO, SKILLS, initialsFor, slugify,
} from "../fixtures/mockData";
import { state, bump, toast } from "./state";
import {
  clock, dockHtml, esc, fileResultsHtml, menuSectionsHtml, threadHtml,
} from "./html";

const box = () => document.getElementById("box") as HTMLTextAreaElement | null;
const menuEl = () => document.getElementById("menu");

/* ---------- panels ---------- */
export function setTab(tab: string) {
  state.tab = tab;
  state.openHidden.clear();
  state.commentMode = false;
  state.commentTarget = null;
  if (["canvas", "files", "explain", "page"].includes(tab)) state.unseenTabs.delete(tab);
  bump();
}

export function setChannel(id: string) {
  state.ch = id;
  state.unread.delete(id);
  state.threadOpen = null;
  state.refs = [];
  state.openHidden.clear();
  bump();
  window.scrollTo(0, 0);
}

export function setSide(side: string) {
  state.side = side;
  state.mktQ = "";
  state.skillPick = null;
  state.mktCreate = false;
  bump();
}

/* ---------- canvas ---------- */
export function setVersion(v: number) {
  state.version[state.ch] = v;
  bump();
}

export function toggleCommentMode() {
  state.commentMode = !state.commentMode;
  if (!state.commentMode) state.commentTarget = null;
  bump();
}

export function targetComment(surface: string, id: string, title: string) {
  state.commentMode = true;
  state.commentTarget = { id, title, surface };
  bump();
  requestAnimationFrame(() => {
    const cb = document.getElementById("cbox-text");
    if (cb) cb.focus();
  });
}

export function cancelComment() {
  state.commentTarget = null;
  state.commentMode = false;
  bump();
}

export function postComment(text: string) {
  const t = state.commentTarget;
  if (!t || !text.trim()) return;
  const surface = t.surface || "canvas";
  const comp = surface === "canvas"
    ? (CH[state.ch].canvas.comps || []).find((c: { id: string }) => c.id === t.id)
    : null;
  state.comments.push({
    slug: "c" + (state.comments.length + 1),
    ch: state.ch,
    comp: t.id,
    compTitle: t.title || t.id,
    surface,
    ver: surface === "page" ? state.pageVersion : state.version[state.ch],
    text: text.trim(),
    when: clock(),
  });
  state.commentTarget = null;
  state.commentMode = false;
  if (comp) state.unseenTabs.add("canvas");
  setTab("thread");
  toast("comment posted to #" + state.ch);
}

export function toggleHidden(id: string) {
  if (state.openHidden.has(id)) {
    state.openHidden.delete(id);
    state.pinned.delete(id);
  } else {
    state.openHidden.add(id);
  }
  bump();
}

export function togglePin(id: string, on: boolean) {
  if (on) state.pinned.add(id);
  else state.pinned.delete(id);
  bump();
}

export function setFmFolded() {
  state.fmFolded = !state.fmFolded;
  bump();
}

/* ---------- page ---------- */
export function setNmode(m: string) {
  state.nmode = m;
  bump();
}

export function react(comp: string, emoji: string) {
  const key = state.ch + ":" + comp;
  const rs = state.reactions[key] || (state.reactions[key] = {});
  rs[emoji] = rs[emoji] ? rs[emoji] + 1 : 1;
  bump();
}

/* ---------- thread panel ---------- */
export function openThread(key: string) {
  for (const ch of Object.keys(CH)) {
    const msgs = CH[ch].msgs;
    for (let i = 0; i < msgs.length; i++) {
      if ((msgs[i].tid || ch + "#" + i) === key) {
        state.threadOpen = { key, parent: msgs[i], ch };
        bump();
        requestAnimationFrame(() => {
          const el = document.getElementById("tinput");
          if (el) el.focus();
        });
        return;
      }
    }
  }
}

export function closeThread() {
  state.threadOpen = null;
  bump();
}

export function threadPanelHtml() {
  const t = state.threadOpen;
  if (!t) return { sub: "", body: "" };
  const m = t.parent;
  const a = m.agent ? AGENTS[m.agent] || AGENTS.duck : null;
  const who = a ? a.name : "you";
  const role = m.kind === "edit" ? "edit" : a ? a.role : "";
  const replies = state.threads[t.key] || [];
  const body = `
    <div class="tparent">
      <p class="tparent-h">${esc(who)} · ${esc(m.when || "")}</p>
      <p>${esc(m.text || m.title || m.blurb || (m.hidden && m.hidden.title) || "message")}</p>
    </div>
    ${replies.map((r: { who: string; when?: string; text: string }) => {
    const ra = r.who === "you" ? null : AGENTS[r.who] || AGENTS.duck;
    const nm = ra ? ra.name : "you";
    const cl = ra ? ra.cls : "you";
    const ini = ra ? ra.initials : "yo";
    return `<div class="treply"><span class="ava a-${cl}">${ini}</span><div class="treply-b"><div class="treply-h"><b>${esc(nm)}</b><span>${esc(r.when || "")}</span></div><p>${esc(r.text)}</p></div></div>`;
  }).join("") || `<p class="tsys">no replies yet — this thread starts with you</p>`}`;
  return {
    sub: `on <b>#${esc(t.ch)}</b> · ${esc(who)}${role ? `, ${esc(role)}` : ""}`,
    body,
  };
}

export function postThreadReply() {
  const t = state.threadOpen;
  const el = document.getElementById("tinput") as HTMLInputElement | null;
  if (!t || !el) return;
  const text = el.value.trim();
  if (!text) return;
  (state.threads[t.key] = state.threads[t.key] || []).push({ who: "you", text, when: clock() });
  el.value = "";
  bump();
}

export function toggleHiddenMsg(id: string) {
  if (state.openMsgs.has(id)) state.openMsgs.delete(id);
  else state.openMsgs.add(id);
  bump();
}

/* ---------- composer ---------- */
export function refsHtml() {
  return state.refs.map((r: { kind: string; id: string }, i: number) => {
    if (r.kind === "file") {
      return `<span class="ref"><i>file</i>${esc(r.id)}<button type="button" data-unref="${i}" aria-label="remove ${esc(r.id)}">×</button></span>`;
    }
    return `<span class="ref agent"><i>@</i>${esc(r.id)}<button type="button" data-unref="${i}" aria-label="remove ${esc(r.id)}">×</button></span>`;
  }).join("");
}

export function unref(i: number) {
  state.refs.splice(i, 1);
  bump();
}

export function attachFile(id: string) {
  const w = state.watched[state.ch];
  if (!w.includes(id)) {
    w.push(id);
    toast("watching " + id + " in #" + state.ch);
  }
  if (!state.refs.some((r: { kind: string; id: string }) => r.kind === "file" && r.id === id)) {
    state.refs.push({ kind: "file", id });
  }
  bump();
}

function resolveFile(arg: string) {
  const q = arg.toLowerCase();
  const pool = [...new Set([...state.watched[state.ch], ...Object.keys(REPO)])] as string[];
  return pool.find((f) => f.toLowerCase() === q) || pool.find((f) => f.toLowerCase().includes(q)) || null;
}

export function hideMenu() {
  state.menu = { items: [], active: 0, mode: null };
  const m = menuEl();
  if (m) {
    m.hidden = true;
    m.innerHTML = "";
  }
}

function showMenu() {
  const m = menuEl();
  if (!m) return;
  m.innerHTML = menuSectionsHtml(state.menu.sections);
  m.hidden = false;
  paintMenu();
}

function paintMenu() {
  const m = menuEl();
  if (!m) return;
  Array.from(m.querySelectorAll(".mi")).forEach((b, i) => {
    b.classList.toggle("is-on", i === state.menu.active);
  });
}

export function openMention(qRaw: string) {
  const q = (qRaw || "").toLowerCase();
  const hits = state.roster
    .map((id: string) => ({ id, a: AGENTS[id] }))
    .filter(({ a }: { a: { name: string; role: string } }) => !q || (a.name + " " + a.role).toLowerCase().includes(q))
    .slice(0, 7);
  state.menu = {
    items: [], active: 0, mode: "mention",
    sections: hits.length ? [{
      title: q ? "ducks matching" : "mention a duck",
      items: hits.map(({ id, a }: { id: string; a: { name: string; role: string } }) => ({
        kind: "agent", id, label: a.name,
        desc: a.role + (id === "duck" ? " · owner" : " · blind"),
      })),
    }] : [],
  };
  showMenu();
}

export function openCommands(raw: string) {
  const text = (raw || "").replace(/^\s+/, "");
  const m = /^(\w*)\s*(.*)$/.exec(text) || ["", "", ""];
  const cmd = (m[1] || "").toLowerCase();
  const arg = (m[2] || "").toLowerCase();
  const watching = state.watched[state.ch];
  const pool = [...new Set([...watching, ...Object.keys(REPO)])] as string[];
  state.menu = { items: [], active: 0, mode: "cmd", sections: [] };
  if (!cmd) {
    state.menu.sections = [{
      title: "commands", items: [
        { kind: "cmd", id: "files", label: "/files", desc: "open the watch list — add, pause, remove" },
        { kind: "cmd", id: "fileshint", label: "/files name.md", desc: "pick a file and attach it to the message" },
        { kind: "cmd", id: "canvas", label: "/canvas", desc: "open the room's canvas" },
      ],
    }];
  } else if ("files".startsWith(cmd)) {
    const items: { kind: string; id: string; label: string; desc: string }[] = [];
    if (!arg) items.push({ kind: "cmd", id: "files", label: "/files", desc: "open the watch list — add, pause, remove" });
    pool.filter((f) => f.toLowerCase().includes(arg)).slice(0, 7).forEach((f) => {
      items.push({
        kind: "file", id: f, label: f,
        desc: watching.includes(f) ? "watching · attach to this message" : "not watched · add and attach",
      });
    });
    state.menu.sections = [{ title: arg ? "files matching" : "pick a file", items }];
  } else if ("canvas".startsWith(cmd)) {
    state.menu.sections = [{ title: "commands", items: [{ kind: "cmd", id: "canvas", label: "/canvas", desc: "open the room's canvas" }] }];
  }
  showMenu();
}

export function pickMenuItem(idx: number) {
  const it = state.menu.items[idx];
  if (!it) return;
  const el = box();
  if (state.menu.mode === "mention") {
    const a = AGENTS[it.id];
    hideMenu();
    if (!a || !el) return;
    const caret = el.selectionStart;
    const before = el.value.slice(0, caret).replace(/@[\w./-]*$/, "");
    const after = el.value.slice(caret);
    const ins = "@" + a.name + " ";
    el.value = before + ins + after;
    el.selectionStart = el.selectionEnd = before.length + ins.length;
    el.focus();
    return;
  }
  hideMenu();
  if (it.id === "files") { clearCommandText(); openFiles(); return; }
  if (it.id === "fileshint") {
    if (el) {
      el.value = "/files ";
      el.focus();
    }
    openCommands("files ");
    return;
  }
  if (it.kind === "file") { attachFile(it.id); clearCommandText(); if (el) el.focus(); return; }
  if (it.id === "canvas") { clearCommandText(); setTab("canvas"); }
}

export function moveMenu(delta: number) {
  const n = state.menu.items.length;
  if (!n) return;
  state.menu.active = (state.menu.active + delta + n) % n;
  paintMenu();
}

function clearCommandText() {
  const el = box();
  if (el) el.value = "";
}

export function sendMessage() {
  const el = box();
  if (!el) return;
  const text = el.value.trim();
  const cmd = text.match(/^\/(\w+)(?:\s+(.+))?$/);
  if (cmd && "files".startsWith(cmd[1].toLowerCase())) {
    const arg = (cmd[2] || "").trim();
    if (!arg) { clearCommandText(); hideMenu(); openFiles(); return; }
    const f = resolveFile(arg);
    if (f) { attachFile(f); clearCommandText(); hideMenu(); return; }
    toast("no watched or repo file matches " + arg);
    return;
  }
  if (!text && !state.refs.length) return;
  const ch = state.ch;
  CH[ch].msgs.push({ kind: "you", text: text || "attached a file", refs: state.refs.slice(), when: clock() });
  state.refs = [];
  el.value = "";
  hideMenu();
  bump();
  setTimeout(() => {
    CH[ch].msgs.push({ kind: "agent", agent: "duck", when: clock(), text: "Noted. I'll fold this into the next canvas pass for #" + ch + "." });
    bump();
  }, 900);
}

/* ---------- files dock ---------- */
export function openFiles() {
  state.filesOpen = true;
  bump();
  requestAnimationFrame(() => {
    const q = document.getElementById("file-q");
    if (q) q.focus();
    const r = document.getElementById("file-results");
    if (r) r.innerHTML = fileResultsHtml("");
  });
}

export function closeFiles() {
  state.filesOpen = false;
  bump();
}

export function addWatch(f: string) {
  if (!REPO[f] || state.watched[state.ch].includes(f)) return;
  state.watched[state.ch].push(f);
  bump();
  const r = document.getElementById("file-results");
  if (r) r.innerHTML = fileResultsHtml("");
  toast("watching " + f);
}

export function removeWatch(f: string) {
  state.watched[state.ch] = state.watched[state.ch].filter((x: string) => x !== f);
  bump();
  toast("stopped watching " + f);
}

export function filterFiles(q: string) {
  const r = document.getElementById("file-results");
  if (r) r.innerHTML = fileResultsHtml(q);
}

export function dockBodyHtml() {
  return dockHtml();
}

/* ---------- market ---------- */
export function setMktTab(t: string) {
  state.mktTab = t;
  state.mktQ = "";
  state.skillPick = null;
  state.mktCreate = false;
  bump();
}

export function setMktFilter(f: string) {
  state.mktFilter = f;
  bump();
}

export function setMktQ(q: string) {
  state.mktQ = q;
  bump();
}

export function addMarket(id: string) {
  const m = MARKET.find((x: { id: string }) => x.id === id);
  if (!m || state.roster.includes(id)) return;
  AGENTS[m.id] = {
    name: m.name, title: m.role, role: m.role, initials: initialsFor(m.name), cls: m.cls,
    desc: m.desc, caps: (m.caps || []).slice(), instruction: m.instruction, reply: m.reply,
    skills: (m.skills || []).slice(), sources: [], origin: "installed",
  };
  state.roster.push(m.id);
  CH[state.ch].msgs.push({ kind: "system", text: m.name + " joined #" + state.ch + " · " + clock() });
  bump();
  toast(m.name + " joined the room");
}

export function removeAgent(id: string) {
  if (id === "duck") return;
  state.roster = state.roster.filter((x: string) => x !== id);
  CH[state.ch].msgs.push({ kind: "system", text: AGENTS[id].name + " left #" + state.ch + " · " + clock() });
  bump();
  toast(AGENTS[id].name + " left the room");
}

function ownersOf(sid: string) {
  return state.roster.filter((aid: string) => ((AGENTS[aid] && AGENTS[aid].skills) || []).includes(sid));
}

export function attachSkill(aid: string, sid: string) {
  const a = AGENTS[aid];
  if (!a) return;
  a.skills = Array.from(new Set([...(a.skills || []), sid]));
  state.skillPick = null;
  bump();
  toast(a.name + " learned " + (SKILLS.find((s: { id: string }) => s.id === sid) || { name: sid }).name);
}

export function detachSkill(aid: string, sid: string) {
  const a = AGENTS[aid];
  if (!a) return;
  a.skills = (a.skills || []).filter((x: string) => x !== sid);
  bump();
  toast(a.name + " dropped a skill");
}

export function toggleSkillSel(sid: string) {
  if (state.skillSel.has(sid)) state.skillSel.delete(sid);
  else state.skillSel.add(sid);
  bump();
}

export function selectAllSkills() {
  const free = SKILLS.filter((sk: { id: string }) => !ownersOf(sk.id).length);
  const all = free.every((sk: { id: string }) => state.skillSel.has(sk.id));
  free.forEach((sk: { id: string }) => {
    if (all) state.skillSel.delete(sk.id);
    else state.skillSel.add(sk.id);
  });
  bump();
}

export function deleteSelectedSkills() {
  const n = state.skillSel.size;
  if (!n) { toast("select the skills you mean"); return; }
  for (const id of Array.from(state.skillSel) as string[]) {
    const i = SKILLS.findIndex((x: { id: string }) => x.id === id);
    if (i >= 0 && !ownersOf(id).length) SKILLS.splice(i, 1);
  }
  state.skillSel.clear();
  bump();
  toast("removed " + n + " skill" + (n === 1 ? "" : "s"));
}

export function startSkillCreate() {
  state.mktCreate = true;
  bump();
  requestAnimationFrame(() => {
    const n = document.getElementById("sk-name");
    if (n) n.focus();
  });
}

export function createSkill() {
  const nameEl = document.getElementById("sk-name") as HTMLInputElement | null;
  const descEl = document.getElementById("sk-desc") as HTMLInputElement | null;
  const name = (nameEl?.value || "").trim();
  const desc = (descEl?.value || "").trim();
  if (!name) { toast("name the skill first"); return; }
  const id = slugify(name);
  if (SKILLS.some((x: { id: string }) => x.id === id)) { toast("that skill already exists"); return; }
  SKILLS.push({ id, name, desc: desc || "one task, taught once.", tag: "yours" });
  state.mktCreate = false;
  state.mktQ = "";
  bump();
  toast("skill created — give it to a duck");
}

export function setSkillPick(sid: string) {
  state.skillPick = state.skillPick === sid ? null : sid;
  bump();
}

/* ---------- agent sheet ---------- */
export function openAgentPage(id: string | null) {
  const base = id ? AGENTS[id] : null;
  state.agentPage = {
    id: id || null,
    draft: base ? {
      id, name: base.name, title: base.title || base.role, desc: base.desc || "",
      cls: base.cls, caps: (base.caps || []).slice(), instruction: base.instruction || "",
      origin: base.origin || "installed",
      replies: base.reply || "", memories: base.memories || "", skills: (base.skills || []).slice(),
      sources: (base.sources || []).slice(),
    } : {
      id: null, name: "", title: "", desc: "", cls: "duck", caps: [], instruction: "",
      replies: "", memories: "", skills: [], sources: [], origin: "installed",
    },
  };
  state.threadOpen = null;
  bump();
}

export function closeSheet() {
  state.agentPage = null;
  bump();
}

export function saveAgent() {
  const p = state.agentPage;
  if (!p) return;
  const d = p.draft;
  const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim() || "";
  d.name = val("ag-name");
  d.title = val("ag-title");
  d.desc = val("ag-desc");
  d.instruction = val("ag-instr");
  d.replies = val("ag-rep");
  if (!d.name) { toast("give the duck a name first"); return; }
  const id = p.id || slugify(d.name);
  AGENTS[id] = {
    name: d.name, title: d.title || "duck", role: d.title || d.name,
    origin: d.origin || "installed", initials: initialsFor(d.name), cls: d.cls, desc: d.desc,
    caps: d.caps, instruction: d.instruction, reply: d.replies || "Noted.",
    memories: d.memories, skills: (d.skills || []).slice(), sources: (d.sources || []).slice(),
  };
  if (!state.roster.includes(id)) {
    state.roster.push(id);
    CH[state.ch].msgs.push({ kind: "system", text: d.name + " joined #" + state.ch + " · " + clock() });
  }
  const wasNew = !p.id;
  state.agentPage = null;
  bump();
  toast((wasNew ? "added " : "saved ") + d.name);
}

export function toggleCap(id: string, on: boolean) {
  const p = state.agentPage;
  if (!p) return;
  p.draft.caps = on ? Array.from(new Set([...p.draft.caps, id])) : p.draft.caps.filter((c: string) => c !== id);
}

/* ---------- re-render helper used after thread mutations ---------- */
export function refreshThread() {
  const el = document.getElementById("thread");
  if (el) el.innerHTML = threadHtml();
  bump();
}
