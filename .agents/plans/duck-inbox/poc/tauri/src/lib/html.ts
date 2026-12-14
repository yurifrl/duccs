// @ts-nocheck — verbatim port of mock.html renderers/data; typed at the shell boundary.
/* Render builders ported from .agents/plans/duck-inbox/mock.html.
   Pure functions returning HTML strings; the Solid shell mounts them. */
import {
  AGENTS, MARKET, SKILLS, SK_GROUPS, MKT_VERIFIED, MKT_FEATURED, PALETTE, REPO, CH, initialsFor,
} from "../fixtures/mockData";
import { state, type MenuSection } from "./state";

export const esc = (s: unknown) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const clock = () => new Date().toTimeString().slice(0, 5);
export const splitStat = (s: string) => s.split(" ");
export const reducedMotion =
  typeof window !== "undefined" && !!window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;


export function previewOf(ch: string) {
  const msgs = CH[ch].msgs;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.kind === "system") continue;
    if (m.kind === "edit") return "duck · " + m.title;
    if (m.kind === "agent") {
      if (!m.text && m.blocks && m.blocks.length) return AGENTS[m.agent].name + " · " + m.blocks[0].label;
      if (!m.text) continue;
      return AGENTS[m.agent].name + " · " + m.text.replace(/\s+/g, " ").slice(0, 52);
    }
    if (m.kind === "you") return "you · " + (m.text || "attached a file").slice(0, 52);
  }
  return "";
}

/* ---------- header + tabs ---------- */
export function fileListLabel(ch: string) {
  const w = state.watched[ch];
  return w.length ? w.join(" · ") : "nothing yet";
}

export function channelsHtml() {
  return Object.keys(CH).map((id) => {
    const c = CH[id];
    const on = state.ch === id ? " is-on" : "";
    const unread = state.unread.has(id) ? '<span class="unread" aria-label="unread"></span>' : "";
    return `<button class="chan${on}" data-ch="${id}">
      <span class="chan-line"><span class="h">#</span><b>${esc(id)}</b>${unread}<span class="n">${c.msgs.length}</span></span>
      <span class="chan-sub">${esc(previewOf(id))}</span>
    </button>`;
  }).join("");
}

export function rosterHtml() {
  const ids = Object.keys(AGENTS);
  return ids.map((id) => {
    const a = AGENTS[id];
    const inRoom = state.roster.includes(id);
    const star = state.starred.has(id);
    const acts = id === "duck"
      ? `<span class="owner">owner</span>`
      : `${inRoom ? `<button class="rm" data-rm="${id}" aria-label="remove ${esc(a.name)} from the room">×</button>` : `<button class="lib-plus" data-toroom="${id}" aria-label="add ${esc(a.name)} to the room">+</button>`}`;
    return `<li class="person lib-row">
      <button class="lib-open" data-edit-agent="${id}" aria-label="edit ${esc(a.name)}">
        <span class="ava a-${a.cls}">${a.initials}</span>
        <span class="pl"><b>${esc(a.name)}</b><span>${esc(a.role)}<span class="origin ${a.origin === "system" ? "is-sys" : "is-inst"}">${a.origin === "system" ? "system" : "installed"}</span></span></span>
      </button>
      <span class="lib-acts">
        <button class="star${star ? " is-on" : ""}" data-star="${id}" aria-label="star ${esc(a.name)}">★</button>
        ${acts}
      </span>
    </li>`;
  }).join("");
}

export function marketListHtml() {
  return MARKET.filter((m) => !AGENTS[m.id]).map((m) => `
    <li class="person lib-row">
      <span class="lib-open">
        <span class="ava a-${m.cls}">${initialsFor(m.name)}</span>
        <span class="pl"><b>${esc(m.name)}</b><span>${esc(m.role)}<span class="origin is-inst">install</span></span></span>
      </span>
      <span class="lib-acts"><button class="lib-plus" data-add-market="${m.id}" aria-label="add ${esc(m.name)}">+</button></span>
    </li>`).join("") || `<li class="wempty">every ready-made duck is installed</li>`;
}

function hiddenBodyHtml(b) {
  const fig = b.fig ? `<div class="fig">${b.fig.svg}</div><p class="figcap">${esc(b.fig.figcap)}</p>` : "";
  const quote = b.quote ? `<p class="hquote">${esc(b.quote)}</p>` : "";
  const p = b.p ? `<p class="hbody-p">${esc(b.p)}</p>` : "";
  const code = b.code
    ? `<p class="code-k">${esc(b.code.k)}</p><pre class="code">${b.code.lines.map((l) =>
        `<span class="cl"><b>${esc(l)}</b></span>`).join("")}</pre>`
    : "";
  return `${p}${fig}${code}${quote}`;
}
function jsonPin(part) {
  return `<span class="jsonpin"><span class="pin" tabindex="0" aria-label="vercel json">i<span class="tip tip-json"><pre>${esc(JSON.stringify(part, null, 1))}</pre></span></span></span>`;
}
function sourceHtml(s) {
  const code = s.code ? `<pre class="src-code">${s.code.map((l) => esc(l)).join("\n")}</pre>` : "";
  return `<figure class="src">
    <figcaption class="src-head">
      <span class="src-fav">${esc(s.domain.split(".")[0].slice(0, 2))}</span>
      <span class="src-id"><b>${esc(s.domain)}</b><span>${esc(s.path)}</span></span>
      <span class="src-tag">source</span>
    </figcaption>
    <blockquote class="src-q">
      <p class="src-h">${esc(s.head)}</p>
      <p class="src-p">${esc(s.quote)}</p>
      ${code}
    </blockquote>
    <footer class="src-foot"><span>${esc(s.foot)}</span><span class="src-url">${esc(s.url)}</span></footer>
  </figure>`;
}
function catalogJson(m) {
  if (state.ch !== "messages-catalog" || m.part) return "";
  let part;
  if (m.hidden) part = { role: "assistant", parts: [{ type: "data-hidden", data: { title: m.hidden.title, promise: m.hidden.promise } }] };
  else if (m.kind === "edit") part = { role: "assistant", parts: [{ type: "tool-diff", state: "output-available", input: { file: m.file, stat: m.stat }, output: { title: m.title, blurb: m.blurb } }] };
  else if (!m.text && m.blocks && m.blocks.length) part = { role: "assistant", parts: m.blocks.map((b) => b.part || { type: "data-" + b.kind, data: { kind: b.kind } }) };
  else if (m.source) part = { role: "assistant", parts: [
    { type: "source-url", sourceId: m.source.url, url: m.source.url, title: m.source.head },
    { type: "text", text: m.text },
    { type: "data-quote", data: { quote: m.source.quote, domain: m.source.domain } }
  ] };
  else part = { role: "assistant", parts: [{ type: "text", text: m.text }] };
  return jsonPin(part);
}
function blockPin(part) {
  return `<span class="pin lf" tabindex="0" aria-label="vercel json">i<span class="tip tip-json"><pre>${esc(JSON.stringify(part, null, 1))}</pre></span></span>`;
}
function blockHtml(b) {
  let body = "";
  if (b.kind === "summary") {
    body = `<ul class="bx-sum">${b.items.map((t, i) => `<li><i>${i + 1}</i><span>${esc(t)}</span></li>`).join("")}</ul>`;
  } else if (b.kind === "video") {
    body = `<div class="bx-vid"><span class="bx-play">&#9654;</span><span class="bx-dur">${esc(b.dur)}</span></div>`;
  } else if (b.kind === "deck") {
    body = `<div class="bx-deck"><div class="bx-deck-top"><b>${esc(b.title)}</b><span>${esc(b.meta)}</span></div><div class="bx-meter"><span style="width:${Number(b.pct) || 30}%"></span></div><div class="bx-chips">${b.chips.map((c) => `<span>${esc(c)}</span>`).join("")}</div></div>`;
  } else if (b.kind === "image") {
    body = `<div class="bx-img">${b.svg}</div>`;
  } else if (b.kind === "stats") {
    body = `<div class="bx-stats">${b.items.map((it) => `<div class="bx-stat"><b>${esc(it.v)}</b><span>${esc(it.k)}</span></div>`).join("")}</div>`;
  } else if (b.kind === "diagram" || b.kind === "mermaid") {
    body = `<div class="bx-svg">${b.svg}</div>`;
  } else if (b.kind === "grid") {
    body = `<div class="bx-grid${b.cols === 4 ? " is-four" : ""}">${b.items.map((it) => `<div class="bx-cell"><b>${esc(it.t)}</b><span>${esc(it.d)}</span></div>`).join("")}</div>`;
  } else if (b.kind === "slides") {
    body = `<div class="bx-slide"><div><p class="bx-slide-k">${esc(b.kicker)}</p><p class="bx-slide-t">${esc(b.title)}</p></div><div class="bx-slide-f"><span>${b.i} / ${b.n}</span><span>${esc(b.foot)}</span></div></div>`;
  } else if (b.kind === "warning") {
    body = `<div class="bx-warn"><span class="bx-warn-ic">!</span><p><b>${esc(b.title)}</b>${esc(b.text)}</p></div>`;
  } else if (b.kind === "table") {
    body = `<table class="mini-table"><thead><tr>${b.cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c, j) => `<td>${j === 0 ? `<b>${esc(c)}</b>` : esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  } else if (b.kind === "code") {
    body = `<pre class="code">${b.lines.map((l, i) => `<span class="cl"><i>${String(i + 1).padStart(2, "0")}</i><b>${esc(l)}</b></span>`).join("")}</pre>`;
  }
  return `<div class="blk blk-${esc(b.kind)}">${blockPin(b.part || {})}<p class="blk-h"><b>${esc(b.label || b.kind)}</b>${b.note ? `<span>${esc(b.note)}</span>` : ""}</p>${body}${b.cap ? `<p class="bx-cap"><b>fig.</b>${esc(b.cap)}</p>` : ""}</div>`;
}

function duckNames() {
  return state.roster.map((id) => AGENTS[id].name).sort((a, b) => b.length - a.length);
}
function mentionize(text) {
  let out = esc(text);
  for (const name of duckNames()) {
    out = out.split("@" + esc(name)).join(`<span class="mention">@${esc(name)}</span>`);
  }
  return out;
}
function refsHtml(refs) {
  if (!refs || !refs.length) return "";
  return `<div class="refs-line">${refs.map((r) => {
    if (r.kind === "file") {
      return `<span class="ref"><i>file</i>${esc(r.id)}</span>`;
    }
    return `<span class="ref agent"><i>@</i>${esc(r.id)}</span>`;
  }).join("")}</div>`;
}
function msgKey(m, i) { return m.tid || (state.ch + "#" + i); }
function replyActs(key) {
  const n = (state.threads[key] || []).length;
  return `<div class="msg-acts"><button type="button" class="tact${n ? " has" : ""}" data-reply="${esc(key)}">${n ? `${n} ${n === 1 ? "reply" : "replies"}` : "reply in thread"}</button></div>`;
}

function msgHtml(m, i) {
  if (m.kind === "system") return `<div class="sys">${esc(m.text)}</div>`;
  if (m.kind === "you") {
    return `<article class="msg you">
      <span class="ava a-you">yo</span>
      <div class="msg-body">
        <div class="msg-head"><b class="who">you</b>${m.part ? jsonPin(m.part) : catalogJson(m)}<span class="when">${esc(m.when || "")}</span></div>
        <div class="bubble"><p>${mentionize(m.text)}</p>${refsHtml(m.refs)}</div>
        ${replyActs(msgKey(m, i))}
      </div>
    </article>`;
  }
  const a = AGENTS[m.agent] || AGENTS.duck;
  const blind = a.cls === "duck" ? "" :
    `<span class="blindtag">blind<span class="pin lf" tabindex="0" aria-label="what blind means">i<span class="tip">${esc(a.name)} never reads the code or the thread. duck forwards one direct instruction; it answers one message.</span></span></span>`;
  const head = `<div class="msg-head">
      <b class="who w-${a.cls}">${a.name}</b>
      <span class="role">${a.role}</span>
      ${blind}${catalogJson(m)}
      ${m.kind === "edit" ? '<span class="tag tag-edit">edit</span>' : ""}
      ${m.kind === "edit" ? `<span class="ftag"><i>file</i>${esc(m.file)}</span>` : ""}
      ${m.part ? jsonPin(m.part) : ""}
      <span class="when">${esc(m.when || "")}</span>
    </div>`;

  if (m.kind === "edit") {
    const [ad, de] = splitStat(m.stat);
    const diff = m.diff.map(([cls, text]) => `<span class="dl ${cls}">${esc(text)}</span>`).join("");
    return `<article class="msg">
      <span class="ava a-${a.cls}">${a.initials}</span>
      <div class="msg-body">${head}
        <div class="edit">
          <h3>${esc(m.title)}</h3>
          <p class="sub">${esc(m.blurb)}</p>
          <details class="dbox">
            <summary>
              <span class="dfile">${esc(m.file)}</span>
              <span class="dstat"><b class="ad">${esc(ad)}</b><b class="de">${esc(de)}</b></span>
              <span class="dcta"><span class="dopen">view diff</span><span class="dclose">hide diff</span><span class="dchev">+</span></span>
            </summary>
            <pre class="diff">${diff}</pre>
          </details>
        </div>
        ${replyActs(msgKey(m, i))}
      </div>
    </article>`;
  }

  if (m.hidden) {
    const hid = `${state.ch}:m${i}`;
    if (!state.openMsgs.has(hid)) {
      return `<article class="msg">
        <span class="ava a-${a.cls}">${a.initials}</span>
        <div class="msg-body">${head}
          <button class="hstrip" data-hmsg="${hid}" aria-expanded="false">
            <span class="htag">hidden</span>
            <span class="htitle">${esc(m.hidden.title)}</span>
            <span class="hsub">${esc(m.hidden.promise)}</span>
            <span class="hopen">${catalogJson(m)}open <i>+</i></span>
          </button>
          ${replyActs(msgKey(m, i))}
        </div>
      </article>`;
    }
    return `<article class="msg">
      <span class="ava a-${a.cls}">${a.initials}</span>
      <div class="msg-body">${head}
        <div class="hidden-card">
          <div class="hcard-top">
            <span class="ava a-${a.cls}">${a.initials}</span>
            <span class="htag">hidden</span>
            <span class="htitle">${esc(m.hidden.title)}</span>
            <span class="hsub"><b>${a.name}</b> · ${esc(m.hidden.promise)}</span>
            ${m.hidden.part ? jsonPin(m.hidden.part) : catalogJson(m)}
            <button class="hclose" data-hmsg="${hid}">hide <i>−</i></button>
          </div>
          <div class="hidden-body">${hiddenBodyHtml(m.hidden.body)}</div>
        </div>
        ${replyActs(msgKey(m, i))}
      </div>
    </article>`;
  }

  const fig = m.fig ? `<div class="msg-fig"><div class="fig">${m.fig.svg}</div>
      <p class="figcap"><b>fig. 1</b>${esc(m.fig.figcap)}</p></div>` : "";
  const syn = m.syn ? `<div class="syn-card">
      <div class="syn-head"><span>${esc(m.syn.k || "syntax")}</span><span>${esc(m.syn.note || "what it says")}</span></div>
      ${m.syn.lines.map(([code, note]) => `<div class="syn-line"><code>${esc(code)}</code><span>${esc(note)}</span></div>`).join("")}
    </div>` : "";
  const cmd = m.cmd ? `<button class="cmd-pill" data-files-tab="${esc(m.cmd.tab)}"><b>${esc(m.cmd.cmd)}</b><span>${m.cmd.tab === "files" ? "watching " + state.watched[state.ch].length : esc(m.cmd.label)}</span></button>` : "";
  const variants = m.variants ? `<div class="variants">${m.variants.map(([code, note]) =>
      `<div class="variant"><code>${esc(code)}</code><span>${esc(note)}</span></div>`).join("")}</div>` : "";
  const brief = m.brief ? `<p class="brief"><span>brief</span>${esc(m.brief)}</p>` : "";
  const src = m.source ? sourceHtml(m.source) : "";
  return `<article class="msg">
    <span class="ava a-${a.cls}">${a.initials}</span>
    <div class="msg-body">${head}
      <div class="agent-card ac-${a.cls}">
        ${m.text ? `<p>${esc(m.text)}</p>` : ""}
        ${src}
        ${fig}
        ${syn}
        ${cmd}
        ${variants}
        ${(m.blocks || []).map(blockHtml).join("")}
        ${m.foot ? `<p class="afoot">${esc(m.foot)}</p>` : ""}
        ${brief}
      </div>
      ${replyActs(msgKey(m, i))}
    </div>
  </article>`;
}
function commentHtml(c) {
  const surface = c.surface || "canvas";
  const attr = surface === "page" ? `data-goto-page="${esc(c.comp)}"` : `data-goto="${esc(c.comp)}"`;
  return `<article class="msg msg-c">
    <span class="ava a-you">yo</span>
    <div class="msg-body">
      <div class="msg-head"><b class="who">you</b><span class="role">${surface} comment</span><span class="when">${esc(c.when)}</span></div>
      <div class="review">
        <button class="review-ref" ${attr}>
          <span class="rr-k">on ${surface}</span>
          <span class="rr-t">${esc(c.compTitle)}</span>
          <span class="rr-v">${surface === "page" ? "html" : "v" + c.ver}</span>
        </button>
        <p class="review-t">${esc(c.text)}</p>
        <div class="review-foot"><span>${esc(c.ch)} · ${esc(c.comp)}</span><button ${attr}>open in ${surface}</button></div>
      </div>
    </div>
  </article>`;
}

export function threadHtml() {
  const msgs = CH[state.ch].msgs.map((m, i) => msgHtml(m, i)).join("");
  const cs = state.comments.filter((c) => c.ch === state.ch).map(commentHtml).join("");
  return msgs + cs;
}

function pinTip(text) {
  return `<span class="pin lf" tabindex="0" aria-label="note">i<span class="tip">${text}</span></span>`;
}
function compHtml(c) {
  const kicker = c.kicker ? `<p class="kicker">${esc(c.kicker.replace(/^\d+\s*·\s*/, ""))}</p>` : "";
  if (c.kind === "principle") {
    return `<article class="comp c-principle principle">${kicker}<p class="pline">${esc(c.line)}</p><p class="pcap">${esc(c.cap)}</p></article>`;
  }
  if (c.kind === "figure") {
    return `<article class="comp c-figure">
      <header class="comp-head"><div>${kicker}<h3>${esc(c.title)}</h3></div></header>
      <div class="fig">${c.svg}</div>
      <p class="figcap">${esc(c.figcap || c.cap || "")}</p>
    </article>`;
  }
  if (c.kind === "code") {
    const lines = c.lines.map((l) => `<span class="cl"><b>${esc(l)}</b></span>`).join("");
    return `<article class="comp c-code">
      <header class="comp-head"><div>${kicker}<h3>${esc(c.title)}</h3></div></header>
      <pre class="code">${lines}</pre>
      <p class="ccap">${esc(c.cap)}</p>
    </article>`;
  }
  const hid = `${state.ch}:${c.id}`;
  const pinned = state.pinned.has(hid);
  const open = pinned || state.openHidden.has(hid);
  return `<article class="comp c-hidden hidden-comp${open ? " is-open" : ""}" data-hid="${hid}">
    ${pinTip("Hidden components close when you leave the room or switch tabs. Pin one open and it stays.")}
    <header class="comp-head">
      <div>${kicker}<h3>${esc(c.title)}</h3><span class="comp-by"><span class="ava a-${(AGENTS[c.agent] || AGENTS.structures).cls}">${(AGENTS[c.agent] || AGENTS.structures).initials}</span><b>${(AGENTS[c.agent] || AGENTS.structures).name}</b><span class="by-note">sent this</span></span></div>
      <div class="hid-ctl">
        <button class="hbtn" data-toggle="${hid}">${open ? "close" : "open"} <span class="hchev">${open ? "−" : "+"}</span></button>
      </div>
    </header>
    <div class="comp-body">${c.body}</div>
    <footer class="comp-foot">
      <label class="keep"><input type="checkbox" data-pin="${hid}" ${pinned ? "checked" : ""}><span>don't hide when I leave</span></label>
      <span class="cf-note">${pinned ? "pinned open" : "closes when you leave"}</span>
    </footer>
  </article>`;
}
function wrapComp(c) {
  const n = state.comments.filter((x) => x.ch === state.ch && x.comp === c.id).length;
  let html = compHtml(c);
  html = html.replace('<article class="comp', `<article data-comp="${esc(c.id)}" data-title="${esc(c.title || c.line || c.kicker || c.id)}" class="comp`);
  if (n) html = html.replace(/(<article[^>]*>)/, `$1<button class="ccount" data-goto="${esc(c.id)}" aria-label="${n} comment${n === 1 ? "" : "s"}">${n}</button>`);
  return html;
}
function pageHead({ tab, ch, title, deck, duck, extra }) {
  const folded = !!state.fmFolded;
  const kv = extra.map((x) => `<div><dt>${esc(x.k)}</dt><dd>${x.v}</dd></div>`).join("");
  return `<header class="pg-hero">
    <div class="fm${folded ? " is-folded" : ""}">
      <div class="fm-top">
        <span class="ava-bub a-${duck.cls}">${esc(duck.initials)}</span>
        <div class="fm-by"><b>${esc(duck.name)}</b><span>${esc(tab)} · blind</span></div>
        <span class="fm-tag">meta</span>
        <button type="button" class="fm-fold" data-fmtoggle aria-expanded="${folded ? "false" : "true"}">${folded ? "meta +" : "fold −"}</button>
      </div>
      <dl class="fm-kv">${kv}</dl>
    </div>
    <p class="fm-gen"><b>generated</b> everything below this line is written by ${esc(duck.name)} on every pass — hand edits are overwritten</p>
    <div class="pg-head">
      <p class="kicker">${esc(tab)} · #${esc(ch)}</p>
      <h2>${esc(title)}</h2>
      <p class="pg-deck">${deck}</p>
    </div>
  </header>`;
}

export function canvasHtml() {
  const c = CH[state.ch].canvas;
  const v = state.version[state.ch];
  const comps = c.comps.filter((x) => x.since <= v);
  const vs = c.times.map((t, i) =>
    `<button class="vbtn${i + 1 === v ? " is-on" : ""}" data-version="${i + 1}">v${i + 1} <i>${t}</i></button>`).join("");
  const total = state.comments.filter((x) => x.ch === state.ch).length;
  const tgt = state.commentTarget && (state.commentTarget.surface || "canvas") === "canvas" ? state.commentTarget : null;
  const cbox = tgt ? commentBoxHtml("canvas") : "";
  return `<div class="pg canvas${state.commentMode ? " is-commenting" : ""}">
    ${pageHead({ tab: "canvas", ch: state.ch, title: c.title, deck: esc(c.deck),
      duck: { cls: "can", initials: AGENTS.canvas.initials, name: AGENTS.canvas.name },
      extra: [
        { k: "components", v: String(comps.length) },
        { k: "folds", v: esc(c.from.replace(/^from\s+/, "")) },
        { k: "watching", v: state.watched[state.ch].length + " files" },
        { k: "versions", v: `<span class="fm-vers">${vs}</span>` }
      ] })}
      <div class="camode">
        <button type="button" class="cbtn${state.commentMode ? " is-on" : ""}" data-cmode>comment on canvas${total ? ` <em>${total}</em>` : ""}</button>
        <span class="chint">${state.commentMode ? "click an element, write the note, post it — the thread gets a message that points back here." : "select an element and leave a note, like commenting a diff. the canvas is the output of the Canvas Duck; the thread keeps the conversation."}</span>
      </div>
      ${cbox}
    <div class="comps">${comps.map(wrapComp).join("")}</div>
    <footer class="canvas-foot">
      <span>${esc(c.from)}</span>
      <span><b>v${v}</b> · rebuilt ${c.times[v - 1]} · ${comps.length} components</span>
      <span>hidden closes on leave · pinned stays open</span>
    </footer>
  </div>`;
}

export function filesPageHtml() {
  const w = state.watched[state.ch];
  const rows = w.length ? w.map((f) => {
    const meta = REPO[f] || { dir: "", when: "recently" };
    return `<li class="wpage-row">
      <div><span class="wfile">${esc(f)}</span><span class="wdir">${esc(meta.dir || "./")}</span></div>
      <span class="wst">watching</span>
      <span class="wwhen">${esc(meta.when || "")}</span>
    </li>`;
  }).join("") : `<li class="wpage-row"><div><span class="wfile">nothing yet</span><span class="wdir">./</span></div><span class="wst">idle</span><span class="wwhen">—</span></li>`;
  return `<div class="pg wpage">
    ${pageHead({ tab: "files", ch: state.ch, title: "What this room is allowed to read.",
      deck: 'The watcher publishes this list and nothing else. Edits are picked up automatically; <code>/files</code> in the composer edits the list without leaving the chat.',
      duck: { cls: "wat", initials: "fi", name: AGENTS.watch.name },
      extra: [
        { k: "watching", v: w.length + " files" },
        { k: "version", v: "v3 · 09:26" }
      ] })}
    <p class="wpage-k">watching · ${w.length}</p>
    <ul class="wpage-list">${rows}</ul>
    <p class="wpage-fine">Every tab in this strip is some duck's output: the Canvas Duck writes the diagram page, the File Watcher Duck writes this list. <code>/files</code> edits it; the duck republishes.</p>
  </div>`;

}
export const MD_ONEPASS = {
  title: "The walk, in plain words.",
  lede: "One pass over the list gives you a position and the value together. Everything else on this page follows from that.",
  body: `<h3>What one pass buys you</h3>
    <p>A range loop hands both lanes on the same step. Nothing has to be looked up again, and nothing has to be tracked in a flag.</p>
    <ul>
      <li><b>position</b> — where you are.</li>
      <li><b>value</b> — what’s there, already copied.</li>
      <li><b>one condition</b> — whether it is the thing you came for.</li>
    </ul>
    <h3>Where a second pass hides</h3>
    <p>It hides in a comparison you run twice, in a guard written after the loop instead of before, and in a shelf you fill and then read.</p>
    <p class="md-note">If you need only one hand, say so with a blank. The blank is a promise, not a shortcut.</p>`
};

export function explainHtml() {
  const c = CH[state.ch].canvas;
  const custom = state.ch === "one-pass" ? MD_ONEPASS : null;
  const title = custom ? custom.title : c.title;
  const lede = custom ? custom.lede : c.deck;
  const body = custom ? custom.body : `<h3>What this page covers</h3>
    <ul>${c.comps.map((x) => `<li><b>${esc(x.title || x.line || x.kicker)}</b></li>`).join("")}</ul>
    <p class="md-note">One idea per page, short prose and a list. The canvas is where diagrams live.</p>`;
  return `<div class="pg mdpage">
    ${pageHead({ tab: "explain", ch: state.ch, title, deck: esc(lede),
      duck: { cls: "can", initials: "ex", name: "Explainer Duck" },
      extra: [
        { k: "format", v: "markdown" },
        { k: "posted", v: "09:27" },
        { k: "version", v: "v2 · 09:27" }
      ] })}
    <article class="md">${body}</article>
    <footer class="canvas-foot"><span>v2 · rebuilt 09:27</span><span>markdown only — no diagrams, no recap</span></footer>
  </div>`;

}
export function commentBoxHtml(where: string) {
  const t = state.commentTarget;
  if (!t) return "";
  return `<div class="cbox">
      <p class="cbox-k"><span>comment on</span><b>${esc(t.title || t.id)}</b><em>${where === "page" ? "html" : "v" + state.version[state.ch]} · #${esc(state.ch)}</em></p>
      <textarea id="cbox-text" placeholder="what should change here? it lands in the chat, pointing back at this element."></textarea>
      <div class="cbox-row">
        <button type="button" class="cbox-send" data-cpost disabled>post to chat</button>
        <span>⏎ posts · shift+⏎ new line</span>
        <button type="button" class="cbox-x" data-ccancel>cancel</button>
      </div>
    </div>`;
}

export function pageHtml() {
  const duck = AGENTS.html;
  const total = state.comments.filter((x) => x.ch === state.ch && (x.surface || "canvas") === "page").length;
  const tgt = state.commentTarget && state.commentTarget.surface === "page" ? state.commentTarget : null;
  const notes = state.comments.filter((x) => x.ch === state.ch && (x.surface || "canvas") === "page");
  const noteCards = notes.map((c) => {
    const rs = state.reactions[state.ch + ":" + c.comp] || {};
    const rch = Object.keys(rs).filter((k) => rs[k]).map((k) => `<span>${k} ${rs[k]}</span>`).join("");
    return `<article class="mnote">
      <header class="mnote-h"><b>${esc(c.compTitle)}</b><span class="mv">v${c.ver}</span><span class="mw">${esc(c.when)}</span></header>
      <p>${esc(c.text)}</p>
      <footer class="mnote-f"><button type="button" data-goto-page="${esc(c.comp)}">locate</button>${rch ? `<span class="mr">${rch}</span>` : ""}</footer>
    </article>`;
  }).join("");
  return `<div class="pg docpage nm-${state.nmode}${state.commentMode ? " is-commenting" : ""}">
    ${pageHead({ tab: "page", ch: state.ch,
      title: "One HTML page, written by the HTML Duck.",
      deck: "The duck writes the markup; the room keeps the conversation. Every block below is an element a comment can point at.",
      duck: { cls: "htm", initials: duck.initials, name: duck.name },
      extra: [
        { k: "type", v: "html" },
        { k: "elements", v: "5 blocks" },
        { k: "watching", v: state.watched[state.ch].length + " files" },
        { k: "versions", v: `<span class="fm-vers"><span class="vtag">v1 09:34</span><span class="vtag is-on">v2 09:45</span></span>` }
      ] })}
    <div class="hp-stage">
      <div class="annot-bar" role="toolbar" aria-label="page annotations">
        <span class="meta-chip">meta</span>
        <button type="button" class="cbtn${state.commentMode ? " is-on" : ""}" data-cmode><span class="ab-ic">✎</span> comment${total ? ` <em>${total}</em>` : ""}</button>
        <span class="nmode" role="group" aria-label="how notes appear">
          <button type="button" class="nmbtn${state.nmode === "open" ? " is-on" : ""}" data-nmode="open">open notes</button>
          <button type="button" class="nmbtn${state.nmode === "hover" ? " is-on" : ""}" data-nmode="hover">tooltips</button>
        </span>
        <span class="annot-reacts" aria-label="react to the selected block">
          <button type="button" class="react" data-react="👍" aria-label="react with thumbs up" title="react on the selected block">👍</button>
          <button type="button" class="react" data-react="❤️" aria-label="react with a heart" title="react on the selected block">❤️</button>
          <button type="button" class="react" data-react="👀" aria-label="react with eyes" title="react on the selected block">👀</button>
        </span>
        <span class="chint">${state.commentMode ? "click a block — the note floats over the frame, the chat keeps a card that points back." : "annotations live above and around the frame; the html inside is the duck's page."}</span>
        <span class="annot-count">${total ? total + " note" + (total === 1 ? "" : "s") : "no notes yet"}</span>
      </div>
      <div class="hp-frame">
        <div class="hp-bar"><span class="hp-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="hp-url">html duck · sandboxed frame</span><span class="hp-k">v2</span></div>
        <div class="htmlpage">
      <section class="hp-hero" data-comp="hp-hero" data-title="hero — GET /walk">
        <p class="hp-kicker">api reference · alpha</p>
        <h3>GET /walk</h3>
        <p class="hp-lede">Walk a list once and hand back every value with its position. The endpoint is pure: same input, same walk, no state kept between calls.</p>
        <div class="hp-meta"><span class="hp-method">GET</span><span class="hp-path">/v1/walk</span><span class="hp-badge">stable</span></div>
      </section>
      <div class="hp-cols">
        <article class="hp-card" data-comp="hp-params" data-title="parameters table">
          <h4>parameters</h4>
          <table class="hp-table">
            <thead><tr><th>name</th><th>type</th><th>notes</th></tr></thead>
            <tbody>
              <tr><td><code>items</code></td><td>[]int</td><td>walked left to right, once</td></tr>
              <tr><td><code>want</code></td><td>int · optional</td><td>stops on the first match</td></tr>
            </tbody>
          </table>
        </article>
        <article class="hp-card" data-comp="hp-response" data-title="response shape">
          <h4>response</h4>
          <pre class="hp-code">{
  "value": 7,
  "index": 3,
  "reads": 4
}</pre>
          <p class="hp-hint">reads counts one read per item — never a second pass.</p>
        </article>
      </div>
      <aside class="hp-note" data-comp="hp-note" data-title="rate-limit note">
        <p class="hp-kicker">rate limit</p>
        <p>One walk is one request. Retries cost nothing until the walk starts; once it does, the first answer wins and the tail is dropped.</p>
      </aside>
      <figure class="hp-meter" data-comp="hp-meter" data-title="diagram — one read per item">
        <svg viewBox="0 0 620 118" role="img" aria-label="Three items read once, left to right.">
          <line x1="30" y1="62" x2="590" y2="62" stroke="#d8d1c2" stroke-width="1"/>
          <g fill="#fffdf8" stroke="#b9ae99"><circle cx="130" cy="62" r="14"/><circle cx="310" cy="62" r="14"/><circle cx="490" cy="62" r="14"/></g>
          <g font-family="ui-monospace,monospace" font-size="10" fill="#736c5f" text-anchor="middle">
            <text x="130" y="66">1</text><text x="310" y="66">2</text><text x="490" y="66">3</text>
            <text x="130" y="34">read</text><text x="310" y="34">read</text><text x="490" y="34">read</text>
            <text x="310" y="98">one pass · one read per item</text>
          </g>
          <g stroke="#c9c0ae" stroke-width="1" fill="none"><path d="M146 56 C 190 34, 250 34, 294 56"/><path d="M326 56 C 370 34, 430 34, 474 56"/></g>
        </svg>
        <figcaption class="hp-figcap"><b>fig.</b> three items, three reads, no second pass</figcaption>
      </figure>
        </div>
        ${tgt ? `<div class="annot-cbox">${commentBoxHtml("page")}</div>` : ""}
      </div>
      ${notes.length ? `<div class="meta-notes"${state.nmode === "hover" ? " hidden" : ""}>
        <p class="mn-k"><span class="meta-chip">meta</span> annotations · ${notes.length} open note${notes.length === 1 ? "" : "s"} — not part of the page</p>
        ${noteCards}
      </div>` : ""}
    </div>
    <footer class="canvas-foot">
      <span>from ${esc(duck.name)}</span>
      <span><b>v2</b> · rebuilt 09:45 · html</span>
      <span>comment any block · notes land in the chat</span>
    </footer>
  </div>`;
}
export function decoratePage(el: HTMLElement) {
  el.querySelectorAll("[data-comp]").forEach((node) => {
    const mine = notes.filter((x) => x.comp === node.dataset.comp);
    const n = mine.length;
    const rs = state.reactions[state.ch + ":" + node.dataset.comp] || {};
    if (n || Object.keys(rs).length) node.classList.add("is-annotated");
    if (n) {
      const b = document.createElement("button");
      b.className = "ccount";
      b.dataset.gotoPage = node.dataset.comp;
      b.textContent = String(n);
      b.setAttribute("aria-label", n + " comment" + (n === 1 ? "" : "s"));
      node.appendChild(b);
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "apin";
      pin.dataset.gotoPage = node.dataset.comp;
      pin.setAttribute("aria-label", n + " note" + (n === 1 ? "" : "s") + " — open the note");
      const tip = document.createElement("span");
      tip.className = "atip";
      tip.innerHTML = "<b>meta · " + (node.dataset.title || node.dataset.comp) + "</b>" + mine.map((c) => c.text).join(" ");
      pin.innerHTML = "<span>" + n + "</span>";
      pin.appendChild(tip);
      node.appendChild(pin);
    }
    Object.keys(rs).forEach((emoji, i) => {
      if (!rs[emoji]) return;
      const chip = document.createElement("span");
      chip.className = "preact";
      chip.style.left = 10 + i * 40 + "px";
      chip.textContent = emoji + " " + rs[emoji];
      node.appendChild(chip);
    });
  });
  if (tgt) {
    const boxEl = el.querySelector(".annot-cbox");
    const frame = el.querySelector(".hp-frame");
    const node = el.querySelector('[data-comp="' + tgt.id + '"]');
    if (boxEl && frame && node) {
      const f = frame.getBoundingClientRect(), nn = node.getBoundingClientRect(), bb = boxEl.getBoundingClientRect();
      let top = nn.top - f.top + 8;
      let left = nn.right - f.left + 12;
      if (left + bb.width > f.width - 10) left = Math.max(10, nn.left - f.left - bb.width - 12);
      if (top + bb.height > f.height - 10) top = Math.max(10, nn.bottom - f.top - bb.height - 8);
      boxEl.style.top = Math.max(10, top) + "px";
      boxEl.style.left = Math.max(10, left) + "px";
      boxEl.classList.add("is-anchored");
    }
  }
}

export function mktMatches(m, q: string) {
  if (!q) return true;
  return (m.name + " " + m.role + " " + m.desc + " " + (m.tags || []).join(" ")).toLowerCase().includes(q);
}

function mktInRoom(id) { return !!AGENTS[id]; }
function addBtn(id) {
  return mktInRoom(id)
    ? '<span class="mkt-add is-in">in room</span>'
    : `<button type="button" class="mkt-add" data-add-market="${id}">+ add</button>`;
}
function mktCard(m) {
  return `<article class="mkt-card">
    <span class="hex" style="background:var(--${m.cls})">${esc(initialsFor(m.name))}</span>
    ${addBtn(m.id)}
    <p class="mkt-name">${esc(m.name)}</p>
    <p class="mkt-by">by ${esc(m.author || "duck")}</p>
    <p class="mkt-d">${esc(m.desc)}</p>
    <div class="mkt-tags"><i>${(m.skills || []).length} skills</i><i>${m.routines || 1} routines</i>${MKT_VERIFIED.has(m.id) ? "<i>verified</i>" : ""}</div>
  </article>`;
}
function mktRow(m) {
  return `<div class="mkt-row">
    <span class="hex sm" style="background:var(--${m.cls})">${esc(initialsFor(m.name))}</span>
    <div class="mr-b"><b>${esc(m.name)}</b><span>${esc(m.desc)}</span></div>
    ${addBtn(m.id)}
  </div>`;
}
function duckRow(a) {
  const sys = a.origin === "system";
  return `<div class="mkt-row">
    <span class="hex sm" style="background:var(--${a.cls})">${esc(a.initials)}</span>
    <div class="mr-b"><b>${esc(a.name)}</b><span>${esc(a.desc || a.role)}</span></div>
    <span class="origin ${sys ? "is-sys" : "is-inst"}">${sys ? "system" : "installed"}</span>
  </div>`;
}
function skillRow(sk, attached) {
  const owners = ownersOf(sk.id);
  const pick = state.skillPick === sk.id
    ? `<div class="sk-pick"><span>give to</span>${state.roster.map((aid) => `<button type="button" class="sk-to" data-sto="${sk.id}:${aid}">${esc(AGENTS[aid].name)}</button>`).join("")}<span>esc cancels</span></div>`
    : "";
  if (attached) {
    return `<div class="sk-row">
      <div class="sk-b"><b>${esc(sk.name)}</b><span>${esc(sk.desc)}</span>
        <div class="sk-pick"><span>on</span>${owners.map((aid) => `<button type="button" class="sk-to" data-sdetach="${sk.id}:${aid}" title="remove from ${esc(AGENTS[aid].name)}">${esc(AGENTS[aid].name)} ×</button>`).join("")}</div>
      </div>
      <span class="sk-on">${owners.length === 1 ? "1 duck" : owners.length + " ducks"}</span>
    </div>`;
  }
  return `<div class="sk-row">
    <input type="checkbox" class="sk-cb" data-sel="${sk.id}" ${state.skillSel.has(sk.id) ? "checked" : ""} aria-label="select ${esc(sk.name)}">
    <div class="sk-b"><b>${esc(sk.name)}</b><span>${esc(sk.desc)}</span>${pick}</div>
    <button type="button" class="mkt-add" data-sadd="${sk.id}">+ add</button>
  </div>`;
}

export function marketSideHtml() {
  return state.roster.map((id) => {
    const a = AGENTS[id];
    const n = (a.skills || []).length;
    return `<li class="person"><span class="ava a-${a.cls}">${a.initials}</span><div class="pl"><b>${esc(a.name)}</b><span>${esc(a.title || a.role)} · ${n} sk</span></div><span class="origin ${a.origin === "system" ? "is-sys" : "is-inst"}">${a.origin === "system" ? "sys" : "inst"}</span><button class="edit-a" data-edit-agent="${id}" aria-label="edit ${esc(a.name)}">✎</button></li>`;
  }).join("");
}

export function marketHtml() {
  const q = state.mktQ.trim().toLowerCase();
  const f = (m) => mktMatches(m, q) && (state.mktFilter !== "verified" || MKT_VERIFIED.has(m.id));
  const filters = `<div class="mkt-filters" role="group" aria-label="filter">
      ${["all", "verified", "public"].map((k) => `<button type="button" class="mf${state.mktFilter === k ? " is-on" : ""}" data-mfilter="${k}">${k}</button>`).join("")}
    </div>`;
  if (state.mktTab === "agents") {
    const featured = MARKET.filter((m) => MKT_FEATURED.includes(m.id) && f(m));
    const groups = SK_GROUPS.map((g) => ({ ...g, items: g.ids.map((id) => MARKET.find((m) => m.id === id)).filter((m) => m && !MKT_FEATURED.includes(m.id) && f(m)) })).filter((g) => g.items.length);
    const sys = state.roster.map((id) => AGENTS[id]).filter((a) => a.origin === "system" && (!q || (a.name + " " + (a.desc || "")).toLowerCase().includes(q)));
    const inst = state.roster.map((id) => AGENTS[id]).filter((a) => a.origin !== "system" && (!q || (a.name + " " + (a.desc || "")).toLowerCase().includes(q)));
    return `<div class="mktpage">
      <header class="mkt-hero">
        <div><p class="kicker">marketplace · ducks</p>
          <h2>Ducks, ready to join.</h2>
          <p class="mkt-deck">System ducks ship with duck — always bundled, never installed. Algorithm ducks install from here: each is a name, a title, one direct instruction, and the tabs it may publish. Installing adds the contract only; none of them read your code.</p></div>
        ${filters}
      </header>
      <div class="mkt-search"><div class="ms-wrap"><i>⌕</i><input id="mkt-q" value="${esc(state.mktQ)}" placeholder="search ducks — or paste a link" aria-label="search the marketplace"></div>
        <button type="button" class="ms-create" data-mcreate="duck">create a duck</button></div>
      ${sys.length ? `<p class="mkt-sec-h"><span>system ducks</span><em>bundled · always here</em></p><div class="mkt-rows">${sys.map(duckRow).join("")}</div>` : ""}
      ${inst.length ? `<p class="mkt-sec-h"><span>installed in this room</span><em>${inst.length}</em></p><div class="mkt-rows">${inst.map(duckRow).join("")}</div>` : ""}
      ${featured.length ? `<p class="mkt-sec-h"><span>featured</span><em>picked by duck</em></p><div class="mkt-cards">${featured.map(mktCard).join("")}</div>` : ""}
      ${groups.map((g) => `<p class="mkt-sec-h"><span>${esc(g.title)}</span><em>${g.items.length}</em></p><div class="mkt-rows">${g.items.map(mktRow).join("")}</div>`).join("")}
      ${!sys.length && !inst.length && !featured.length && !groups.length ? '<p class="rempty">nothing matches that search</p>' : ""}
    </div>`;
  }
  const att = SKILLS.map((sk) => ({ sk, owners: ownersOf(sk.id) })).filter((x) => x.owners.length && mktMatches(x.sk, q));
  const free = SKILLS.filter((sk) => !ownersOf(sk.id).length && mktMatches(sk, q));
  const freeTags = Array.from(new Set(free.map((sk) => sk.tag)));
  return `<div class="mktpage">
    <header class="mkt-hero">
      <div><p class="kicker">marketplace · skills</p>
        <h2>Skills teach one thing.</h2>
        <p class="mkt-deck">A skill is a small instruction attached to a duck's instruction — how to read a diff, how to rebuild a canvas, how to write an explainer. Ducks start empty; a skill is the first thing they know.</p></div>
      ${filters}
    </header>
    <div class="mkt-search"><div class="ms-wrap"><i>⌕</i><input id="mkt-q" value="${esc(state.mktQ)}" placeholder="search skills — or paste a link" aria-label="search skills"></div>
      <button type="button" class="ms-create" data-mcreate="skill">create a skill</button></div>
    <p class="mkt-sec-h"><span>your skills</span><em>${att.length} attached</em></p>
    ${att.length ? `<div class="mkt-rows">${att.map((x) => skillRow(x.sk, true)).join("")}</div>`
      : `<div class="sk-empty"><span class="se-ic">✦</span><div><b>No duck has a skill yet.</b><span>A skill is one task, taught once. Add one below, give it to a duck, and it shows up under knows.</span></div></div>`}
    <p class="mkt-sec-h"><span>skills not on any duck</span><em>${free.length} available</em></p>
    <div class="sk-btns"><button type="button" class="sk-link" data-sall>select all</button><button type="button" class="sk-link" data-sdel>delete</button></div>
    ${free.length ? freeTags.map((tag) => `<p class="mkt-row-tag sk-on" style="padding:10px 2px 2px">${esc(tag)}</p>` + `<div class="mkt-rows">${free.filter((sk) => sk.tag === tag).map((sk) => skillRow(sk, false)).join("")}</div>`).join("")
      : '<p class="rempty" style="padding:12px 2px">every skill is on a duck</p>'}
    ${state.mktCreate ? `<div class="sk-create"><input id="sk-name" placeholder="skill name" aria-label="skill name"><input id="sk-desc" class="wide" placeholder="what it teaches, in one line" aria-label="skill description"><button type="button" class="mkt-add" data-screate>create</button></div>` : ""}
  </div>`;

}

export function dockHtml() {
  const watched = state.watched[state.ch];
  return watched.length ? watched.map((f) => {
    const meta = REPO[f] || { dir: "", when: "edited recently" };
    return `<li class="wrow">
      <div class="wmain"><b>${esc(f)}</b><span>${esc(meta.dir || "./")} · ${esc(meta.when)}</span></div>
      <label class="wswitch" title="stop watching ${esc(f)}">
        <input type="checkbox" checked data-off="${esc(f)}">
        <span class="track"><span class="thumb"></span></span>
      </label>
    </li>`;
  }).join("") : `<li class="wempty">nothing watched here yet — add a file below</li>`;
}

export function fileResultsHtml(qRaw: string) {
  const q = (qRaw || "").toLowerCase();
  const watched = state.watched[state.ch];
  const avail = Object.keys(REPO).filter((f) => !watched.includes(f) && f.toLowerCase().includes(q));
  return avail.length ? avail.slice(0, 7).map((f) => {
    const meta = REPO[f];
    return `<button class="fres" type="button" data-add="${esc(f)}"><b>${esc(f)}</b><span>${esc(meta.dir || "./")} · ${esc(meta.when)}</span><em>add</em></button>`;
  }).join("") : `<p class="rempty">nothing left to add — every repo file is watched here</p>`;
}

export const CAP_DEFS = [
  { id: "canvas", name: "canvas", desc: "a versioned page consolidated from the room" },
  { id: "files", name: "files tab", desc: "publishes the list of watched files" },
  { id: "markdown", name: "markdown", desc: "a plain explainer tab rendered from markdown" },
  { id: "docs", name: "docs", desc: "reads documentation URLs and quotes them inline" },
  { id: "html", name: "html page", desc: "renders a self-contained HTML page; every element is commentable" }
];

export function agentPageHtml() {
  const ap = state.agentPage;
  if (!ap) return;
  const d = ap.draft;
  const editing = !!ap.id;
  const hasDocs = (d.caps || []).includes("docs");
  const srcCfg = hasDocs ? `<section class="knows src-cfg"><p class="knows-k">documentation sources</p>
          <ul class="src-list">${(d.sources || []).map((u, i) => `<li><span class="src-u">${esc(u)}</span><button type="button" class="src-x" data-srm="${i}" aria-label="remove source">×</button></li>`).join("") || `<li class="src-empty">no URLs yet — this duck has nothing to quote.</li>`}</ul>
          <div class="src-add"><input class="fi ag-src" id="ag-src" placeholder="paste a documentation URL"><button type="button" class="src-add-btn" data-sadd>add</button></div>
        </section>` : "";
  const caps = CAP_DEFS.map((c) => `<label class="cap"><input type="checkbox" data-cap="${c.id}" ${d.caps.includes(c.id) ? "checked" : ""}><span class="cap-box"></span><span class="cap-a">${esc(c.name)}</span><span class="cap-d">${esc(c.desc)}</span></label>`).join("");
  const sw = PALETTE.map((p) => `<button type="button" class="sw${d.cls === p.cls ? " is-on" : ""}" data-cls="${p.cls}" style="--sw:${p.hex}" aria-label="${p.label}"></button>`).join("");
  const avail = MARKET.filter((m) => !AGENTS[m.id]);
  const market = avail.length ? avail.map((m) => `<article class="mc">
      <span class="ava a-${m.cls}">${initialsFor(m.name)}</span>
      <div class="mc-b"><p class="mc-top"><b>${esc(m.name)}</b><span class="mc-role">${esc(m.role)}</span><span class="mc-tag">install</span></p>
        <p class="mc-d">${esc(m.desc)}</p>
        <p class="mc-t">${m.tags.map((t) => `<i>${esc(t)}</i>`).join("")}</p></div>
      <button type="button" class="mc-add" data-add-market="${m.id}">add</button>
    </article>`).join("") : `<p class="rempty">every ready-made duck is installed</p>`;
  const mems = d.memories ? d.memories.split("\n").filter(Boolean).length : 0;
  return `<div class="apage">
    <header class="ap-hero">
      <span class="ava big a-${d.cls}">${esc(initialsFor(d.name || "duck"))}</span>
      <div><p class="kicker">${editing ? "edit duck · " + esc(d.name) : "new duck"} <span class="origin ${d.origin === "system" ? "is-sys" : "is-inst"}">${d.origin === "system" ? "system duck" : "installed duck"}</span></p>
        <h2>${editing ? esc(d.name) : "Give a duck one job."}</h2>
        <p class="ap-deck">A blind duck: name, one instruction, a reply shape, and the tabs it may publish. ${d.origin === "system" ? "Bundled with duck — a system duck, always here." : "Installed from the marketplace — an algorithm duck for this room."}</p></div>
    </header>
    <div class="ap-wrap">
      <form class="ap-form" id="agform" autocomplete="off">
        <div class="frow"><label class="fl" for="ag-name">name</label><input class="fi" id="ag-name" value="${esc(d.name)}" placeholder="reviewer"></div>
        <div class="frow"><label class="fl" for="ag-title">title</label><input class="fi" id="ag-title" value="${esc(d.title)}" placeholder="the one who reads the diff"></div>
        <div class="frow"><label class="fl" for="ag-desc">description</label><textarea class="fi" id="ag-desc" rows="2" placeholder="what this duck does, in one line the room can read">${esc(d.desc)}</textarea></div>
        <div class="frow"><span class="fl">color</span><div class="swrow" id="ag-colors">${sw}</div></div>
        <div class="frow"><label class="fl" for="ag-instr">instructions</label><textarea class="fi" id="ag-instr" rows="3" placeholder="the single direct instruction this duck receives">${esc(d.instruction)}</textarea></div>
        <div class="frow"><label class="fl" for="ag-rep">replies</label><input class="fi" id="ag-rep" value="${esc(d.replies)}" placeholder="one line back, always"></div>
        <div class="frow"><label class="fl" for="ag-mem">memory</label><textarea class="fi" id="ag-mem" rows="3" placeholder="${mems} memories — one per line">${esc(d.memories)}</textarea></div>
      </form>
      <div class="ap-side">
        <section class="knows"><p class="knows-k">knows</p>
          <div class="knows-row"><span class="ava sm a-${d.cls}">${esc(initialsFor(d.name || "duck"))}</span><div><b>${esc(d.name || "new duck")}</b><span>${esc(d.title || "one direct instruction")}</span></div><em>${mems} mem</em></div>
          <ul class="knows-list"><li><i>◆</i>instructions</li><li><i>◇</i>${mems} memories</li><li><i>✦</i>${(d.skills || []).length} skills${(d.skills || []).length ? " · " + d.skills.map((sid) => { const sk = SKILLS.find((x) => x.id === sid); return sk ? sk.name : sid; }).join(" · ") : ""}</li><li><i>✎</i>${(d.instruction || "").split(" ").filter(Boolean).length} words of instruction</li></ul>
        </section>
        ${srcCfg}
        <section class="caps"><p class="knows-k">capabilities</p>
          <div class="caplist">${caps}</div>
          <p class="cap-note">A capability is a tab the duck may create and edit. The Canvas Duck keeps the canvas; the Explainer Duck keeps a markdown tab; no duck edits another's.</p>
        </section>
        <section class="mkt"><p class="knows-k">duck marketplace</p>${market}</section>
        <div class="ap-actions">
          <button type="button" class="btn-save" id="agsave">${editing ? "save changes" : "add duck"}</button>
          <button type="button" class="btn-cancel" id="agcancel">cancel</button>
          ${editing && ap.id !== "duck" ? `<button type="button" class="btn-del" id="agdel">remove from room</button>` : ""}
        </div>
      </div>
    </div>
  </div>`;
}

export function menuSectionsHtml(sections: MenuSection[]) {
  return sections.map((sec) => {
    const items = sec.items.map((it) => {
      const idx = state.menu.items.length;
      state.menu.items.push(it);
      return `<button class="mi" type="button" data-idx="${idx}"><span class="mi-k">${it.kind === "agent" ? "@" : it.kind === "cmd" ? "/" : "file"}</span><b>${esc(it.label)}</b><span class="mi-d">${esc(it.desc)}</span></button>`;
    }).join("");
    return `<p class="mi-sec">${esc(sec.title)}</p>${items}`;
  }).join("") || `<p class="mi-empty">nothing matches</p>`;
}
