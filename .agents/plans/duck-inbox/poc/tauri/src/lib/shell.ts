/* Shell markup copied verbatim from mock.html (body markup, script removed). */
export const SHELL = `
<div class="app">

  <nav class="rail" aria-label="sections">
    <span class="rail-logo" aria-hidden="true">d</span>
    <button class="rail-btn is-on" data-side="threads" aria-label="chats" aria-pressed="true">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.2A2.2 2.2 0 0 1 5.7 3h8.6a2.2 2.2 0 0 1 2.2 2.2v6.1a2.2 2.2 0 0 1-2.2 2.2H9l-3.4 2.6v-2.6h-.1a2.2 2.2 0 0 1-2-2.2z"/><path d="M6.4 7.2h7.2M6.4 10h4.6"/></svg>
    </button>
    <button class="rail-btn" data-side="library" aria-label="library: ducks" aria-pressed="false">
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1.6"/><rect x="11" y="3" width="6" height="6" rx="1.6"/><rect x="3" y="11" width="6" height="6" rx="1.6"/><rect x="11" y="11" width="6" height="6" rx="1.6"/></svg>
    </button>
    <button class="rail-btn" data-side="market" aria-label="marketplace" aria-pressed="false">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.2 6.6h11.6l-.9 9.6a1.4 1.4 0 0 1-1.4 1.3H6.5a1.4 1.4 0 0 1-1.4-1.3z"/><path d="M7.6 6.6V5.2a2.4 2.4 0 0 1 4.8 0v1.4"/></svg>
    </button>
    <span class="rail-spacer"></span>
    <span class="rail-foot" title="local · .rubber-duck"><span class="live"></span></span>
  </nav>

  <aside class="side">
    <div class="side-view" id="side-threads">
      <header class="brand">
        <div class="logo">duck<span class="logo-dot">.</span></div>
        <p class="brand-sub">pair-programming, kept in pages</p>
      </header>

      <section class="side-sec">
        <p class="kicker side-kicker">chats</p>
        <nav class="channels" id="channels" aria-label="chats"></nav>
      </section>

      <footer class="side-foot"><span class="live"></span>local · .rubber-duck</footer>
    </div>

    <div class="side-view" id="side-library" hidden>
      <header class="lib-head">
        <p class="kicker side-kicker">ducks</p>
        <button class="lib-add" id="lib-add" aria-label="create a duck">+</button>
      </header>
      <p class="people-note">System ducks ship with duck. Algorithm ducks install from the marketplace. Open a row to edit it.</p>
      <ul class="roster" id="roster" aria-label="agent library"></ul>
      <section class="side-sec lib-market">
        <p class="kicker side-kicker">not installed</p>
        <ul class="roster" id="market-list" aria-label="ready-made ducks"></ul>
      </section>
      <footer class="side-foot"><span class="live"></span>everything lands in .rubber-duck</footer>
    </div>

    <div class="side-view" id="side-market" hidden>
      <header class="lib-head">
        <p class="kicker side-kicker">marketplace</p>
        <button class="lib-add" id="mkt-create-agent" aria-label="create a duck">+</button>
      </header>
      <p class="people-note">System ducks ship bundled; algorithm ducks install from here. Each comes with the instruction that makes it work.</p>
      <nav class="mkt-nav" aria-label="marketplace sections">
        <button class="mkt-tab is-on" data-mkt="agents">ducks <em id="mkt-agents-n">7</em></button>
        <button class="mkt-tab" data-mkt="skills">skills <em id="mkt-skills-n">6</em></button>
      </nav>
      <section class="side-sec">
        <p class="kicker side-kicker">your ducks</p>
        <ul class="roster" id="mkt-roster"></ul>
      </section>
      <footer class="side-foot"><span class="live"></span>installed in this room</footer>
    </div>
  </aside>

  <main class="room" id="room" data-tab="thread" data-view="room">
    <header class="room-head">
      <div class="room-title">
        <p class="crumbs">chat · <b id="ch-tag">walk it once</b></p>
        <h1><span class="h">#</span><span id="ch-name">one-pass</span></h1>
      </div>
    </header>

    <div class="tabs">
      <input class="tab-in" type="radio" name="view" id="v-thread" checked>
      <label class="tab" for="v-thread">chat <em id="thread-count">4</em></label>
      <input class="tab-in" type="radio" name="view" id="v-canvas">
      <label class="tab has-pin" for="v-canvas">canvas <span class="tdot" id="dot-canvas" hidden title="new output — open to clear the dot"></span><span class="v" id="tab-version">v3</span>
        <span class="pin ava-pin dn lf" tabindex="0" aria-label="about the canvas"><span class="ava-bub a-can">ca</span><span class="tip">The canvas tab is owned by the Canvas Duck — a system duck, like every duck here: duck sends it one instruction, it answers one message. It consolidates diagrams, code and hidden deep-dives into versions, never a summary.</span></span>
      </label>
      <input class="tab-in" type="radio" name="view" id="v-files">
      <label class="tab has-pin" for="v-files">files <span class="tdot" id="dot-files" hidden title="new output — open to clear the dot"></span><span class="v" id="tab-watch">3</span>
        <span class="pin ava-pin dn lf" tabindex="0" aria-label="about the files tab"><span class="ava-bub a-wat">fi</span><span class="tip">The files tab is owned by the File Watcher Duck — same contract as every duck here: one direct instruction in, one message out. It publishes the list duck is reading; <code>/files</code> in the composer edits it.</span></span>
      </label>
      <input class="tab-in" type="radio" name="view" id="v-explain">
      <label class="tab has-pin" for="v-explain">explain <span class="tdot" id="dot-explain" hidden title="new output — open to clear the dot"></span><span class="v" id="tab-explain">v2</span>
        <span class="pin ava-pin dn lf" tabindex="0" aria-label="about the explain tab"><span class="ava-bub a-can">ex</span><span class="tip">The explain tab is owned by the Explainer Duck — a system duck. It renders one markdown page per channel: prose and lists only, no diagrams. Rebuilt as versions like every duck output.</span></span>
      </label>
      <input class="tab-in" type="radio" name="view" id="v-page">
      <label class="tab has-pin" for="v-page">page <span class="tdot" id="dot-page" hidden title="new output — open to clear the dot"></span><span class="v" id="tab-page">v2</span>
        <span class="pin ava-pin dn lf" tabindex="0" aria-label="about the page tab"><span class="ava-bub a-htm">ht</span><span class="tip">The page tab is owned by the HTML Duck — a system duck. It renders one self-contained HTML page: arbitrary markup, inline SVG, its own CSS. Every element on it can be commented on; the note lands in the chat, pointing back at that element.</span></span>
      </label>
    </div>

    <section class="panel panel-thread" id="panel-thread" aria-label="thread">
      <div class="thread" id="thread"></div>
      <div class="composer-zone" id="composer-zone">
        <div class="dock" id="files-modal" hidden>
          <div class="dock-card" role="region" aria-labelledby="files-title">
            <header class="dock-head">
              <div>
                <p class="kicker">configure</p>
                <h2 id="files-title">files watching</h2>
              </div>
              <button class="x" id="files-close" aria-label="close">esc</button>
            </header>
            <p class="dock-sub" id="files-sub">Duck reads what's watched here. <b>/files</b> in the composer opens this list; <b>/files name.md</b> attaches a file to the message. Adding a file queues its edits into this room's thread.</p>
            <ul class="watched-list" id="watched-list"></ul>
            <div class="add-file">
              <label class="add-label" for="file-q">add a file</label>
              <input id="file-q" autocomplete="off" placeholder="search this repo — try limits_test.go">
              <div class="results" id="file-results"></div>
            </div>
            <footer class="dock-foot"><span id="files-count">2 watched in #one-pass</span><span>edits are picked up automatically</span></footer>
          </div>
        </div>
        <form class="composer" id="composer" autocomplete="off">
        <div class="composer-row">
          <span class="ava a-you">yo</span>
          <div class="composer-wrap">
            <div class="refs" id="refs"></div>
            <textarea id="box" rows="1" placeholder="message #one-pass — @ to mention a duck, /files name.md to pick a file"></textarea>
            <div class="menu" id="menu" hidden></div>
          </div>
          <button class="send" id="send" type="submit">send <span>↵</span></button>
          <span class="pin lf" tabindex="0" aria-label="about the composer">i<span class="tip"><b>@</b> mentions a duck. <b>/files</b> opens the watch list; <b>/files name.md</b> picks a file and attaches it to the message. <b>⏎</b> sends, <b>⇧⏎</b> starts a new line.</span></span>
        </div>
        <p class="composer-hint"><b>@</b> mention a duck · <b>/files</b> watch list · <b>/files name.md</b> pick a file · <b>⏎</b> send</p>
        </form>
      </div>
    </section>

    <section class="panel panel-canvas" id="panel-canvas" aria-label="canvas"></section>
    <section class="panel panel-files" id="panel-files" aria-label="files"></section>
    <section class="panel panel-explain" id="panel-explain" aria-label="explain"></section>
    <section class="panel panel-page" id="panel-page" aria-label="html page"></section>
    <section class="panel panel-market" id="panel-market" aria-label="marketplace"></section>
  </main>

    <aside class="asheet" id="asheet" aria-label="duck settings" hidden>
      <header class="asheet-head">
        <div>
          <p class="kicker">duck settings</p>
          <p class="asheet-sub">one instruction · blind to the code · owns its tabs</p>
        </div>
        <button type="button" class="x" id="agclose" aria-label="close duck settings">close ×</button>
      </header>
      <div class="asheet-body" id="asheet-body"></div>
    </aside>
</div>

<aside class="tpanel" id="tpanel" aria-label="thread" hidden>
  <header class="tpanel-head">
    <div>
      <p class="kicker">thread</p>
      <p class="tpanel-sub" id="tpanel-sub">one reply at a time, kept beside the chat</p>
    </div>
    <button type="button" class="x" id="tclose" aria-label="close thread">close ×</button>
  </header>
  <div class="tpanel-body" id="tpanel-body"></div>
  <form class="tpanel-compose" id="tform" autocomplete="off">
    <input id="tinput" placeholder="reply in thread…" aria-label="reply">
    <button class="tpanel-send" type="submit">send</button>
  </form>
</aside>

<div class="toast" id="toast" role="status" hidden></div>
`;
