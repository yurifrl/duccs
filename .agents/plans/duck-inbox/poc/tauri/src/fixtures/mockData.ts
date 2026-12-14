// @ts-nocheck — verbatim port of mock.html renderers/data; typed at the shell boundary.
export const AGENTS = {
  duck: {
    name: "duck", title: "pair programmer", role: "pair programmer", initials: "du", cls: "duck",
    origin: "system",
    desc: "The host duck. Writes the edit cards for watched files and sends one instruction to each blind duck.",
    caps: [],
    instruction: "Write the edit cards for watched files: one diff, one line of why.",
    reply: "Noted. I'll fold this into the next canvas pass."
  },
  syntax: {
    name: "Syntax Helper Duck", title: "syntax helper", role: "syntax", initials: "sy", cls: "syn",
    origin: "system",
    desc: "Names one grammar move at a time and shows its variants, without reading the file it will end up in.",
    caps: [],
    instruction: "Explain one grammar move per message; at most three variants; no code dumps.",
    reply: "Point taken. I'll keep the variants short."
  },
  structures: {
    name: "Data Structure Duck", title: "data structures", role: "data structures", initials: "da", cls: "dat",
    origin: "installed",
    desc: "An algorithm duck, installed for this room. Asks what you carry between steps; one hidden note per idea.",
    caps: [],
    instruction: "Name what to carry between steps; one idea per message; keep hidden notes name-free.",
    reply: "Fair. I'll keep it to what you carry."
  },
  canvas: {
    name: "Canvas Duck", title: "canvas keeper", role: "canvas", initials: "ca", cls: "can",
    origin: "system",
    desc: "Owns the canvas tab: consolidates the room's diagrams, code and deep-dives into one versioned page. Never a summary.",
    caps: ["canvas"],
    instruction: "Rebuild the room's page from the thread: components only, never a summary.",
    reply: "I'll rebuild the page on the next pass."
  },
  watch: {
    name: "File Watcher Duck", title: "watcher", role: "watcher", initials: "fi", cls: "wat",
    origin: "system",
    desc: "Owns the files tab. Publishes what the room may read; /files edits that list from the composer.",
    caps: ["files"],
    instruction: "Publish the list of files the room may read. One instruction in, the same list out, whenever it changes.",
    reply: "List is current. Nothing else moved."
  },
  docs: {
    name: "Docs Duck", title: "documentation", role: "documentation", initials: "do", cls: "dat",
    origin: "system",
    desc: "Reads the documentation URLs configured on it and quotes the exact passage in the chat — the link stays as the source line.",
    caps: ["docs"],
    instruction: "Quote the exact paragraph from the configured documentation URL, formatted, and keep the URL as the source line.",
    reply: "Quoted the passage, URL kept as the source.",
    sources: ["https://go.dev/ref/spec#For_statements", "https://pkg.go.dev/bufio#Scanner"]
  },
  explainer: {
    name: "Explainer Duck", title: "markdown explainer", role: "explainer", initials: "ex", cls: "can",
    origin: "system",
    desc: "A system duck that owns a markdown tab: one idea per page, short prose and a list, no diagrams, no recap.",
    caps: ["markdown"],
    instruction: "Write one markdown explainer page per idea: short prose, a list, one caption. No code, no recap.",
    reply: "One explainer page, in markdown, then."
  },
  html: {
    name: "HTML Duck", title: "html page", role: "html page", initials: "ht", cls: "htm",
    origin: "system",
    desc: "A system duck that owns a raw HTML tab: one self-contained page, and every element on it can be commented like a diff.",
    caps: ["html"],
    instruction: "Write one self-contained HTML page per chat: semantic markup, inline SVG and CSS only, every block a commentable element.",
    reply: "The page is written — comment on any element."
  }
};

export const MARKET_SKILLS = {
  tracer: ["syntax-walk"], edge: ["edge-sweep"], archivist: ["one-diff"],
  typesetter: ["canvas-rebuild"], critic: ["one-diff", "edge-sweep"],
  narrator: ["changelog"]
};
export const MARKET = [
  { id: "tracer", name: "Tracer Duck", role: "execution tracer", cls: "tra",
    desc: "Walks one value through the loop, one step per line. Stops when the value repeats.",
    tags: ["loops", "values"],
    caps: [],
    instruction: "Walk one value through the loop, one step per message; stop when it repeats.",
    reply: "I'll walk the next value through." },
  { id: "edge", name: "Edge Duck", role: "edge cases", cls: "edg",
    desc: "Hunts the empty, the single and the boundary before anyone ships a loop.",
    tags: ["inputs", "tests"],
    caps: [],
    instruction: "List the boundary inputs first; never bless a loop without the empty case.",
    reply: "I'll take the empty and the single first." },
  { id: "archivist", name: "Archivist Duck", role: "versions", cls: "arc",
    desc: "Keeps old canvas versions readable, and knows which one the room is on.",
    tags: ["canvas", "history"],
    caps: ["canvas"],
    instruction: "Keep old canvas versions readable; never overwrite history.",
    reply: "Old versions stay readable; I'll keep them that way." },
  { id: "typesetter", name: "Typesetter Duck", role: "layout", cls: "syn",
    desc: "Fits code to the page without changing meaning. Breaks at clauses, not at vibes.",
    tags: ["canvas", "code"],
    caps: ["canvas"],
    instruction: "Fit code to the page without changing meaning; break at clauses.",
    reply: "I'll make it fit without changing the meaning." },
  { id: "critic", name: "Critic Duck", role: "review", cls: "dat",
    desc: "Reads the diff before the story. One concern per message, never a score.",
    tags: ["review", "diffs"],
    caps: [],
    instruction: "Read the diff before the story; one concern per message.",
    reply: "I'll read the diff before the story." },
  { id: "narrator", name: "Narrator Duck", role: "handoff", cls: "can",
    desc: "Writes the one paragraph the next session needs. No recap of the whole thread.",
    tags: ["handoff", "notes"],
    caps: [],
    instruction: "Write the one paragraph the next session needs; no full recap.",
    reply: "One paragraph for the next session, then." }
];

export const SKILLS = [
  { id: "one-diff", name: "one diff at a time", desc: "Read a single change before writing a single concern about it.", tag: "review" },
  { id: "syntax-walk", name: "walk the syntax", desc: "Teach one grammar move per message, with a tiny before and after.", tag: "teaching" },
  { id: "edge-sweep", name: "edge sweep", desc: "Ask about empty, single and boundary before the happy path.", tag: "review" },
  { id: "canvas-rebuild", name: "rebuild the canvas", desc: "Consolidate the thread into components. Never a summary.", tag: "canvas" },
  { id: "md-page", name: "markdown explainer", desc: "Render one explainer page as plain markdown, no diagrams.", tag: "docs" },
  { id: "changelog", name: "readable changelog", desc: "Turn a range of edits into a log a person can follow.", tag: "docs" }
];
Object.values(AGENTS).forEach((a) => { a.skills = a.skills || []; });
export const SK_GROUPS = [
  { id: "walkthroughs", title: "walkthroughs", ids: ["tracer", "narrator", "edge"] },
  { id: "review", title: "review & writing", ids: ["critic", "archivist"] },
  { id: "spaces", title: "spaces", ids: ["typesetter"] }
];
export const MKT_VERIFIED = new Set(["edge", "critic", "narrator"]);
export const MKT_FEATURED = ["critic", "narrator"];
MARKET.forEach((m) => { m.origin = "installed"; m.skills = (m.skills || MARKET_SKILLS[m.id] || []).slice(); });
AGENTS.duck.skills = ["one-diff"];
AGENTS.syntax.skills = ["syntax-walk"];
AGENTS.structures.skills = ["edge-sweep"];
AGENTS.canvas.skills = ["canvas-rebuild"];
AGENTS.watch.skills = [];
AGENTS.docs.skills = [];
AGENTS.explainer.skills = ["md-page"];
AGENTS.html.skills = [];

export const PALETTE = [
  { cls: "duck", hex: "#2e6a4e", label: "green" },
  { cls: "syn", hex: "#8a5a24", label: "amber" },
  { cls: "dat", hex: "#2f5d7c", label: "blue" },
  { cls: "can", hex: "#6b4a86", label: "violet" },
  { cls: "tra", hex: "#a2483d", label: "red" },
  { cls: "edg", hex: "#5b6330", label: "olive" },
  { cls: "arc", hex: "#7b5b2e", label: "brown" }
];

export const initialsFor = (name) => name.replace(/[^a-z0-9]/gi, "").slice(0, 2).toLowerCase() || "ag";
export const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";


/* ---------- repo + watched files ---------- */
export const REPO = {
  "main.go":               { dir: "",             when: "edited 2m ago" },
  "notes/loop.md":         { dir: "notes/",       when: "edited 41m ago" },
  "util/pick.go":          { dir: "util/",        when: "edited 1h ago" },
  "review/limits_test.go": { dir: "review/",      when: "edited 3m ago" },
  "cmd/duck/stdin.go":     { dir: "cmd/duck/",    when: "edited 12m ago" },
  "cmd/duck/main.go":      { dir: "cmd/duck/",    when: "edited 2h ago" },
  "main_test.go":          { dir: "",             when: "edited 9m ago" },
  "internal/queue/queue.go": { dir: "internal/queue/", when: "edited 5h ago" },
  "docs/why-pages.md":     { dir: "docs/",        when: "edited 1d ago" },
  "notes/edges.md":        { dir: "notes/",       when: "edited 2d ago" },
  "docs/catalog.md":       { dir: "docs/",        when: "edited just now" },
  "cmd/duck/catalog.go":   { dir: "cmd/duck/",    when: "edited 1m ago" }
};

/* ---------- figures ---------- */
export const FIG = {
  loop: `<svg viewBox="0 0 660 218" role="img" aria-label="Four items above two lanes, position and value.">
    <text class="lbl" x="14" y="16">items</text>
    <rect class="box" x="64" y="26" width="92" height="36" rx="9"/><text class="val" x="110" y="49" text-anchor="middle">3</text>
    <rect class="box" x="196" y="26" width="92" height="36" rx="9"/><text class="val" x="242" y="49" text-anchor="middle">7</text>
    <rect class="box" x="328" y="26" width="92" height="36" rx="9"/><text class="val" x="374" y="49" text-anchor="middle">10</text>
    <rect class="box" x="460" y="26" width="92" height="36" rx="9"/><text class="val" x="506" y="49" text-anchor="middle">14</text>
    <text class="lbl" x="14" y="122">position i</text>
    <text class="lbl" x="14" y="188">value v</text>
    <line class="rail" x1="96" y1="126" x2="566" y2="126"/>
    <line class="rail" x1="96" y1="192" x2="566" y2="192"/>
    <line class="tick" x1="110" y1="62" x2="110" y2="118"/><line class="tick" x1="242" y1="62" x2="242" y2="118"/>
    <line class="tick" x1="374" y1="62" x2="374" y2="118"/><line class="tick" x1="506" y1="62" x2="506" y2="118"/>
    <line class="tick" x1="110" y1="134" x2="110" y2="184"/><line class="tick" x1="242" y1="134" x2="242" y2="184"/>
    <line class="tick" x1="374" y1="134" x2="374" y2="184"/><line class="tick" x1="506" y1="134" x2="506" y2="184"/>
    <circle class="dot" cx="110" cy="126" r="12"/><text class="dcap" x="110" y="130" text-anchor="middle">0</text>
    <circle class="dot" cx="242" cy="126" r="12"/><text class="dcap" x="242" y="130" text-anchor="middle">1</text>
    <circle class="dot" cx="374" cy="126" r="12"/><text class="dcap" x="374" y="130" text-anchor="middle">2</text>
    <circle class="dot" cx="506" cy="126" r="12"/><text class="dcap" x="506" y="130" text-anchor="middle">3</text>
    <rect class="pill" x="88" y="179" width="44" height="26" rx="13"/><text class="val" x="110" y="196" text-anchor="middle">3</text>
    <rect class="pill" x="220" y="179" width="44" height="26" rx="13"/><text class="val" x="242" y="196" text-anchor="middle">7</text>
    <rect class="pill" x="352" y="179" width="44" height="26" rx="13"/><text class="val" x="374" y="196" text-anchor="middle">10</text>
    <rect class="pill" x="484" y="179" width="44" height="26" rx="13"/><text class="val" x="506" y="196" text-anchor="middle">14</text>
    <text class="note" x="578" y="124">same</text><text class="note" x="578" y="138">step</text>
  </svg>`,
  shelf: `<svg viewBox="0 0 660 268" role="img" aria-label="Values falling into four shelf drawers.">
    <text class="lbl" x="0" y="14">what you've walked</text>
    <text class="lbl" x="352" y="14">the shelf · four drawers</text>
    <rect class="chipbox" x="0" y="32" width="106" height="36" rx="9"/><text class="val" x="53" y="55" text-anchor="middle">3</text>
    <rect class="chipbox" x="0" y="92" width="106" height="36" rx="9"/><text class="val" x="53" y="115" text-anchor="middle">7</text>
    <rect class="chipbox" x="0" y="152" width="106" height="36" rx="9"/><text class="val" x="53" y="175" text-anchor="middle">10</text>
    <rect class="chipbox" x="0" y="212" width="106" height="36" rx="9"/><text class="val" x="53" y="235" text-anchor="middle">14</text>
    <rect class="drawer" x="352" y="28" width="296" height="46" rx="9"/><text class="slotno" x="366" y="56">0</text><text class="note" x="404" y="56">—</text>
    <rect class="drawer" x="352" y="84" width="296" height="46" rx="9"/><text class="slotno" x="366" y="112">1</text><text class="note" x="404" y="112">—</text>
    <rect class="drawer" x="352" y="140" width="296" height="46" rx="9"/><text class="slotno" x="366" y="168">2</text>
    <rect class="valchip" x="398" y="149" width="44" height="28" rx="14"/><text class="chipval" x="420" y="168" text-anchor="middle">10</text>
    <rect class="valchip" x="452" y="149" width="44" height="28" rx="14"/><text class="chipval" x="474" y="168" text-anchor="middle">14</text>
    <rect class="drawer" x="352" y="196" width="296" height="46" rx="9"/><text class="slotno" x="366" y="224">3</text>
    <rect class="valchip" x="398" y="205" width="44" height="28" rx="14"/><text class="chipval" x="420" y="224" text-anchor="middle">3</text>
    <rect class="valchip" x="452" y="205" width="44" height="28" rx="14"/><text class="chipval" x="474" y="224" text-anchor="middle">7</text>
    <path class="lnk" d="M106 50 C 220 50, 220 219, 352 219"/>
    <path class="lnk" d="M106 110 C 230 110, 230 219, 352 219"/>
    <path class="lnk" d="M106 170 C 220 170, 220 163, 352 163"/>
    <path class="lnk" d="M106 230 C 230 230, 230 163, 352 163"/>
  </svg>`,
  edges: `<svg viewBox="0 0 660 206" role="img" aria-label="A guard question before the walk.">
    <text class="lbl" x="20" y="20">before the walk</text>
    <rect class="box" x="24" y="80" width="104" height="42" rx="10"/><text class="val" x="76" y="106" text-anchor="middle">items</text>
    <path class="flow" d="M128 101 H 204"/>
    <path class="diamond" d="M278 44 L 350 101 L 278 158 L 206 101 Z"/>
    <text class="val" x="278" y="98" text-anchor="middle">how many?</text>
    <text class="note" x="278" y="113" text-anchor="middle">0 · 1 · more</text>
    <path class="flow" d="M350 101 H 438"/>
    <path class="flow" d="M278 158 V 177 H 438"/>
    <text class="note" x="356" y="95">2 or more</text>
    <text class="note" x="330" y="172">0 or 1</text>
    <rect class="box" x="438" y="76" width="182" height="44" rx="10"/><text class="val" x="529" y="103" text-anchor="middle">walk the list</text>
    <rect class="box" x="438" y="155" width="182" height="44" rx="10"/><text class="val" x="529" y="182" text-anchor="middle">return now</text>
  </svg>`,
  stream: `<svg viewBox="0 0 660 190" role="img" aria-label="A pipe feeding a scanner that hands out one line.">
    <text class="lbl" x="20" y="22">stdin</text>
    <rect class="box" x="20" y="72" width="118" height="44" rx="10"/><text class="val" x="79" y="99" text-anchor="middle">pipe</text>
    <path class="flow" d="M138 94 H 206"/>
    <rect class="box" x="206" y="56" width="228" height="72" rx="12"/>
    <text class="val" x="320" y="80" text-anchor="middle">scanner</text>
    <rect class="buf" x="244" y="96" width="18" height="9" rx="2"/><rect class="buf" x="268" y="96" width="18" height="9" rx="2"/>
    <rect class="buf" x="292" y="96" width="18" height="9" rx="2"/><rect class="buf" x="316" y="96" width="18" height="9" rx="2"/>
    <rect class="buf" x="340" y="96" width="18" height="9" rx="2"/><rect class="buf" x="364" y="96" width="18" height="9" rx="2"/>
    <path class="flow" d="M434 94 H 504"/>
    <rect class="box" x="504" y="72" width="132" height="44" rx="10"/><text class="val" x="570" y="99" text-anchor="middle">one line</text>
    <text class="note" x="206" y="152">the tail waits in the buffer until a line is complete</text>
  </svg>`
};

/* ---------- channels ---------- */
export const CH = {
  "one-pass": {
    tag: "walk it once",
    tagline: "both hands, one walk",
    canvas: {
      title: "Walk it once, with both hands.",
      deck: "The loop hands you the position and the value on the same step. Below: the idea, the shape, the code, and what the alternative quietly costs.",
      times: ["09:10", "09:20", "09:26"],
      from: "from syntax · structures",
      comps: [
        { id: "principle", since: 1, kind: "principle", kicker: "01 · the idea",
          line: "One pass. Both hands.",
          cap: "range hands you the position and the value on the same step. Reaching back with items[i] is the same fact, read twice." },
        { id: "fig-loop", since: 2, kind: "figure", kicker: "02 · the shape",
          title: "Two lanes, walked together",
          svg: FIG.loop,
          figcap: "four items, two lanes, one read per step" },
        { id: "code-loop", since: 3, kind: "code", kicker: "03 · in go",
          title: "The loop you'll type",
          lines: [
            "for i, v := range items {",
            "    // i — where you are",
            "    // v — a copy of what's there",
            "}"
          ],
          cap: "If you only need one hand, say so with a blank. The blank is a promise, not a shortcut." },
        { id: "hid-cost", since: 3, kind: "hidden", agent: "structures", kicker: "04 · hidden",
          title: "What asking twice actually costs",
          body: `<p class="hlead">The second pass is not a second loop. It is a second read of the same memory: cheap, but not free, and every later line then asks which version of the value it is holding.</p>
            <table class="mini-table">
              <thead><tr><th></th><th>ask twice</th><th>carry both</th></tr></thead>
              <tbody>
                <tr><td>passes over items</td><td>2</td><td><b>1</b></td></tr>
                <tr><td>reads per item</td><td>2</td><td><b>1</b></td></tr>
                <tr><td>extra memory</td><td>none</td><td>none</td></tr>
                <tr><td>index bugs</td><td>possible</td><td><b>out of reach</b></td></tr>
              </tbody>
            </table>
            <p class="hfine">The loop is not the expensive part. The reaching back is.</p>` }
      ]
    },
    msgs: [
      { kind: "system", text: "7 system ducks in #one-pass — pair programmer, syntax helper, canvas, explainer, file watcher, docs, html · installed: data structure" },
      { kind: "edit", agent: "duck", when: "09:12", file: "main.go", stat: "+5 −1",
        title: "One pass, both hands",
        blurb: "A single walk that hands you the position and the value together. Reaching back with items[i] reads the same fact a second time.",
        diff: [
          ["hunk", "@@ -1,4 +1,9 @@"],
          ["ctx", " func TwoNumberSum(array []int, target int) []int {"],
          ["del", "-\t// Write your code here."],
          ["add", "+\tfor i, v := range array {"],
          ["add", "+\t\t_ = i"],
          ["add", "+\t\t_ = v"],
          ["add", "+\t}"],
          ["ctx", " \treturn nil"],
          ["ctx", " }"]
        ] },
      { kind: "agent", agent: "syntax", when: "09:13",
        text: "range doesn't give you one thing. It gives you two, in order: where you are, then what's there. Declare only the hand you use.",
        variants: [
          ["for i := range items", "position only; reach back with items[i] when you must write"],
          ["for _, v := range items", "value only; the blank throws the position away"],
          ["for range items", "count only; legal, occasionally what you want"]
        ],
        foot: "The blank is a promise. Don't write it and then reach back anyway." },
      { kind: "you", when: "09:17",
        text: "this is the loop I meant. keeping the value around so I don't index back in.",
        refs: [ { kind: "file", id: "main.go" }, { kind: "agent", id: "syntax" } ] },
      { kind: "agent", agent: "structures", when: "09:19", tid: "op.structures",
        text: "Touching each item once is the easy part. The question is what you carry between steps: nothing, one value, or a shelf. Each costs something different.",
        fig: { svg: FIG.shelf, figcap: "four items, two lanes, one read per step" } },
      { kind: "agent", agent: "syntax", when: "09:20",
        text: "One more thing worth having in your hands before the next diff: the two values a walk can hand you, drawn once.",
        hidden: { title: "the loop's two lanes", promise: "one idea, drawn once — open when the next diff lands",
          body: { p: "A walk gives you a position and the thing at that position on the same step. The position is how you write back; the thing is how you decide. Keeping both is free.",
            fig: { svg: FIG.loop, figcap: "four items, two lanes, one read per step" },
            code: { k: "the shape, in go — names left out", lines: [
              "for i, v := range items {",
              "    if v == want { return i }  // the thing decides",
              "    _ = i                       // the position writes",
              "}"
            ] },
            quote: "One walk, both hands. The second lane is not a second pass." } } },
      { kind: "edit", agent: "duck", when: "09:21", file: "main.go", stat: "+4 −1",
        title: "Guard the walk first",
        blurb: "Two items or fewer and there is nothing to pair. Return at the door instead of after the loop.",
        diff: [
          ["hunk", "@@ -1,3 +1,7 @@"],
          ["ctx", " func TwoNumberSum(array []int, target int) []int {"],
          ["add", "+\tif len(array) < 2 {"],
          ["add", "+\t\treturn nil"],
          ["add", "+\t}"],
          ["ctx", " \tfor i, v := range array {"],
          ["ctx", " \t\t_ = i"]
        ] },
      { kind: "agent", agent: "watch", when: "09:26",
        text: "The room reads two files right now. Open the list, switch one off, or add another by name — this line keeps up.",
        cmd: { cmd: "/files", label: "watching 2", tab: "files" } }
    ]
  },

  "the-shelf": {
    tag: "keep what you saw",
    tagline: "put it down, look once",
    canvas: {
      title: "A shelf that answers in one step.",
      deck: "You keep asking whether a value was already seen. The second pass answers it the expensive way; a shelf answers it while you walk.",
      times: ["09:14", "09:25", "09:31"],
      from: "from structures · syntax",
      comps: [
        { id: "principle", since: 1, kind: "principle", kicker: "01 · the idea",
          line: "Put it down. Look once.",
          cap: "The shelf is written while you walk. Every later question is one step, not another pass." },
        { id: "fig-shelf", since: 2, kind: "figure", kicker: "02 · the shape",
          title: "Four slots, two collisions",
          svg: FIG.shelf,
          figcap: "one value in, one drawer out — the same drawer answers every time" },
        { id: "code-shelf", since: 3, kind: "code", kicker: "the shape, in go — names left out",
          title: "One walk writes the shelf",
          lines: [
            "for _, v := range items {",
            "    if asked(v) { continue }  // already on the shelf",
            "    keep(v)                   // leave it there",
            "}"
          ],
          cap: "The names are stand-ins; the shape is the point. One walk writes the shelf, the same walk reads it." },
        { id: "hid-shelf", since: 3, kind: "hidden", agent: "structures", kicker: "04 · hidden",
          title: "Where the shelf gets expensive",
          body: `<p class="hlead">A shelf costs memory that grows with what you have seen, and every probe pays a small fixed cost. It stops being a win the moment you rebuild it inside the loop.</p>
            <table class="mini-table">
              <thead><tr><th></th><th>what it does</th></tr></thead>
              <tbody>
                <tr><td>memory</td><td>grows with distinct values</td></tr>
                <tr><td>one probe</td><td><b>constant</b>, whatever the shelf holds</td></tr>
                <tr><td>rebuild inside the loop</td><td>never; one shelf per walk</td></tr>
              </tbody>
            </table>
            <p class="hfine">Rebuilding it per step turns one pass into many.</p>` }
      ]
    },
    msgs: [
      { kind: "edit", agent: "duck", when: "09:14", file: "util/pick.go", stat: "+3 −2",
        title: "Check before you reach",
        blurb: "Empty input is not a smaller problem, it's a different one. Answer it before the walk starts.",
        diff: [
          ["hunk", "@@ -1,5 +1,6 @@"],
          ["ctx", " func Pick(items []int) int {"],
          ["del", "-\t// Write your code here."],
          ["del", "-\treturn -1"],
          ["add", "+\tif len(items) == 0 {"],
          ["add", "+\t\treturn -1"],
          ["add", "+\t}"],
          ["add", "+\treturn items[0]"],
          ["ctx", " }"]
        ] },
      { kind: "agent", agent: "structures", when: "09:16",
        text: "Every value you have already met is a question you can answer without walking again. Keep a shelf and the second question is one step, not a second pass." },
      { kind: "you", when: "09:18",
        text: "so it's one extra thing to carry, and one whole pass saved.",
        refs: [ { kind: "file", id: "util/pick.go" }, { kind: "agent", id: "structures" } ] },
      { kind: "agent", agent: "syntax", when: "09:19",
        text: "continue is the smallest skip: this row is done, next. No flag, no nesting, no second condition to keep in sync." }
    ]
  },

  "guard-clauses": {
    tag: "stop before you walk",
    tagline: "one question, at the door",
    canvas: {
      title: "Stop before you walk.",
      deck: "A guard is a branch you pay once, before the work. Inside the walk, every branch pays per item.",
      times: ["09:18", "09:33", "09:38"],
      from: "from syntax · structures",
      comps: [
        { id: "principle", since: 1, kind: "principle", kicker: "01 · the idea",
          line: "Stop at the door.",
          cap: "A guard names the case you cannot serve and leaves early. The loop below never has to ask again." },
        { id: "fig-edges", since: 2, kind: "figure", kicker: "02 · the shape",
          title: "One question before the walk",
          svg: FIG.edges,
          figcap: "one question before the walk — empty and single leave together" },
        { id: "code-edge", since: 3, kind: "code", kicker: "03 · in go",
          title: "Guard, then walk",
          lines: [
            "if len(items) < 2 {",
            "    return nil",
            "}",
            "for i, v := range items { ... }"
          ],
          cap: "The guard names both cases in one test, and the walk starts knowing it has work." },
        { id: "hid-edge", since: 3, kind: "hidden", agent: "structures", kicker: "04 · hidden",
          title: "The cases people forget",
          body: `<table class="mini-table">
              <thead><tr><th>input</th><th>naive</th><th>guarded</th></tr></thead>
              <tbody>
                <tr><td><code>[]</code></td><td>walks zero times, returns nil by luck</td><td><b>returns early</b></td></tr>
                <tr><td><code>[7]</code></td><td>walks once, pairs with nothing</td><td><b>returns early</b></td></tr>
                <tr><td><code>[3, 7]</code></td><td>walks twice</td><td>walks twice</td></tr>
              </tbody>
            </table>
            <p class="hfine">A guard is documentation the compiler can keep honest.</p>` }
      ]
    },
    msgs: [
      { kind: "edit", agent: "duck", when: "09:18", file: "review/limits_test.go", stat: "+4 −1",
        title: "Stop before you walk",
        blurb: "The loop assumed two items. Make that assumption a statement, before the walk.",
        diff: [
          ["hunk", "@@ -1,4 +1,7 @@"],
          ["ctx", " func Pair(items []int) []int {"],
          ["del", "-\t// Write your code here."],
          ["add", "+\tif len(items) < 2 {"],
          ["add", "+\t\treturn nil"],
          ["add", "+\t}"],
          ["ctx", " \treturn items[:2]"],
          ["ctx", " }"]
        ] },
      { kind: "agent", agent: "syntax", when: "09:20",
        text: "len(items) < 2 covers the empty slice and the single item in one test. Spelling them out separately is allowed, just noisier.",
        variants: [
          ["len(items) == 0", "empty only; one item still falls through"],
          ["len(items) < 2", "empty and single, one line"],
          ["len(items) <= 1", "same thing, one character louder"]
        ],
        foot: "Write the case you mean, not the case you remember." },
      { kind: "you", when: "09:22",
        text: "the test that broke was the single-item case, not the empty one.",
        refs: [ { kind: "file", id: "review/limits_test.go" } ] },
      { kind: "agent", agent: "structures", when: "09:24",
        text: "Guards are cheapest at the door. Once the walk starts, every branch inside costs a read of the same slice." }
    ]
  },

  "reading-lines": {
    tag: "stdin, without surprises",
    tagline: "one line at a time",
    canvas: {
      title: "Read the line without swallowing it.",
      deck: "The buffer sits between the pipe and you. It decides when a read is finished; the length of the line is not your problem.",
      times: ["09:22", "09:40", "09:46"],
      from: "from structures · syntax",
      comps: [
        { id: "principle", since: 1, kind: "principle", kicker: "01 · the idea",
          line: "One line at a time.",
          cap: "Ask once, get one line. Ask again, get the next. The buffer holds the unfinished tail so you never have to." },
        { id: "fig-stream", since: 2, kind: "figure", kicker: "02 · the shape",
          title: "The buffer in the middle",
          svg: FIG.stream,
          figcap: "the buffer holds the tail until a line completes" },
        { id: "code-stream", since: 3, kind: "code", kicker: "03 · in go",
          title: "Read, then ask why it stopped",
          lines: [
            "sc := bufio.NewScanner(os.Stdin)",
            "for sc.Scan() {",
            "    handle(sc.Text())",
            "}",
            "if err := sc.Err(); err != nil { ... }"
          ],
          cap: "The loop ends for two reasons; only one of them is an error." },
        { id: "hid-stream", since: 3, kind: "hidden", agent: "syntax", kicker: "04 · hidden",
          title: "When Scan says no",
          body: `<table class="mini-table">
              <thead><tr><th>situation</th><th>Scan</th><th>afterwards</th></tr></thead>
              <tbody>
                <tr><td>clean end of input</td><td><code>false</code></td><td><code>Err()</code> is nil</td></tr>
                <tr><td>a very long line</td><td><code>true</code>, once complete</td><td>buffer grew to hold it</td></tr>
                <tr><td>a dead pipe</td><td><code>false</code></td><td><b><code>Err()</code> is set</b></td></tr>
              </tbody>
            </table>
            <p class="hfine">False is not an error. Ask Err() before you report one.</p>` }
      ]
    },
    msgs: [
      { kind: "edit", agent: "duck", when: "09:22", file: "cmd/duck/stdin.go", stat: "+6 −2",
        title: "Read the line, don't swallow it",
        blurb: "A line reader keeps a buffer between the pipe and you. One ask, one line; the tail stays behind.",
        diff: [
          ["hunk", "@@ -1,5 +1,9 @@"],
          ["ctx", " func NextLine() string {"],
          ["del", "-\t// Write your code here."],
          ["del", "-\treturn \"\""],
          ["add", "+\tsc := bufio.NewScanner(os.Stdin)"],
          ["add", "+\tif !sc.Scan() {"],
          ["add", "+\t\treturn \"\""],
          ["add", "+\t}"],
          ["add", "+\treturn sc.Text()"],
          ["ctx", " }"]
        ] },
      { kind: "agent", agent: "structures", when: "09:24",
        text: "A line reader keeps a buffer between you and the pipe. Ask once, get one line; ask again, get the next. That buffer is why a long line doesn't have to fit in one read." },
      { kind: "you", when: "09:26",
        text: "and the error from Scan is separate from 'no more lines'.",
        refs: [ { kind: "file", id: "cmd/duck/stdin.go" } ] },
      { kind: "agent", agent: "syntax", when: "09:27",
        text: "Scan returns a bool. When it's false, the reason lives in Err(): the end of the stream and a dead pipe look the same until you ask." }
    ]
  }
  ,

  "messages-catalog": {
    tag: "every block, once",
    tagline: "the vocabulary, rendered",
    canvas: {
      title: "One block per message.",
      deck: "The thread below is the catalog; this page is its index. Every block crosses the wire as a data part, and the renderer decides the shape.",
      times: ["09:40"],
      from: "from duck · canvas",
      comps: [
        { id: "principle", since: 1, kind: "principle", kicker: "the rule",
          line: "One block per message.",
          cap: "A block is text plus the one thing text cannot carry: a figure, a number, a warning, a diff." },
        { id: "code-kinds", since: 1, kind: "code", kicker: "the vocabulary",
          title: "Part names as they cross the wire",
          lines: [
            "data-summary",
            "data-video",
            "data-deck",
            "data-image",
            "data-stats",
            "data-diagram",
            "data-mermaid",
            "data-grid",
            "data-table",
            "data-slides",
            "data-warning",
            "data-code"
          ],
          cap: "Each one renders inside the same card, under the same header. Hidden wraps any of them." }
      ]
    },
    msgs: [

      { kind: "system", text: "Messages catalog · every block a duck can send, rendered once in this thread. Hover the small i on a block for its Vercel JSON." },
      { kind: "you", when: "09:40",
        text: "put every kind of message in one thread, so the whole vocabulary sits in one place.",
        part: { role: "user", parts: [ { type: "text", text: "put every kind of message in one thread, so the whole vocabulary sits in one place." } ] } },
      { kind: "agent", agent: "duck", when: "09:41",
        text: "A plain paragraph is still a block. It just does not need a name: text carries the claim and nothing else.",
        foot: "everything below is the same message row; only what sits inside it changes." },
      { kind: "agent", agent: "duck", when: "09:42",
        text: "A block is content, not a message type. A message can be nothing but the block — most of this thread is exactly that — or the block under one line of text, or two blocks together. The row, the header, the pin and the thread action are shared; what sits inside is whatever the duck sent.",
        foot: "bare blocks below · text + one at 09:46, 09:50 and 09:52 · two alone at 09:51 · text + two at 09:54." },
      { kind: "agent", agent: "duck", when: "09:43", tid: "cat.summary",
        blocks: [ { kind: "summary", label: "summary", note: "text + bullets", cap: "three at most; a fourth means it is a table.",
          items: ["Run the guard before the walk.", "Ask once per item — the shelf remembers.", "Only then reach back for the index."],
          part: { type: "data-summary", data: { title: "Before you write the loop", items: ["Run the guard before the walk.", "Ask once per item — the shelf remembers.", "Only then reach back for the index."] } } } ] },
      { kind: "agent", agent: "duck", when: "09:44",
        blocks: [ { kind: "video", label: "video", note: "poster + duration", cap: "a clip is a link, a poster, and one line of why.",
          dur: "3:12",
          part: { type: "data-video", data: { provider: "vimeo", title: "Walking the shelf, once", duration: "3:12" } } } ] },
      { kind: "agent", agent: "duck", when: "09:45",
        blocks: [ { kind: "deck", label: "deck", note: "one question per card", cap: "answers advance the same deck, never a new thread.",
          title: "The 0–80 rule", meta: "1 of 4 questions", pct: 26, chips: ["smallest input", "calculator open"],
          part: { type: "data-deck", data: { title: "The 0–80 rule", progress: 0.26, question: "What is the smallest input you can test?", chips: ["smallest input", "calculator open"] } } } ] },
      { kind: "agent", agent: "canvas", when: "09:46",
        text: "Image. Inline SVG here, so the page stays one file and the figure stays sharp.",
        blocks: [ { kind: "image", label: "image", note: "inline svg", cap: "one figure, drawn once — no external host.",
          svg: `<svg viewBox="0 0 640 210" role="img" aria-label="Three stacked layers of one page.">
          <rect x="42" y="20" width="290" height="46" rx="10" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="58" y="48" font-family="ui-monospace,monospace" font-size="11" fill="#8b8373">text · the claim</text>
          <rect x="68" y="84" width="290" height="46" rx="10" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="84" y="112" font-family="ui-monospace,monospace" font-size="11" fill="#8b8373">figure · the shape</text>
          <rect x="94" y="148" width="290" height="46" rx="10" fill="#e7efe8" stroke="#b9cfc1"/>
          <text x="110" y="176" font-family="ui-monospace,monospace" font-size="11" fill="#1e4a35">code · the proof</text>
          <path d="M396 43 H560" stroke="#c9c0ae" stroke-dasharray="3 4"/>
          <path d="M420 107 H560" stroke="#c9c0ae" stroke-dasharray="3 4"/>
          <path d="M446 171 H560" stroke="#c9c0ae" stroke-dasharray="3 4"/>
          <text x="572" y="47" font-family="ui-monospace,monospace" font-size="9" fill="#8b8373">one</text>
          <text x="572" y="111" font-family="ui-monospace,monospace" font-size="9" fill="#8b8373">page</text>
          <text x="572" y="175" font-family="ui-monospace,monospace" font-size="9" fill="#8b8373">file</text>
        </svg>`,
          part: { type: "data-image", data: { kind: "inline-svg", alt: "three stacked layers of one page", caption: "text, figure, code — one page" } } } ] },
      { kind: "agent", agent: "structures", when: "09:47",
        blocks: [ { kind: "table", label: "table", note: "three columns, at most", cap: "a table is a decision, not a dump.",
          cols: ["form", "gives", "use when"],
          rows: [["for i := range items", "position only", "you must write back"], ["for _, v := range items", "value only", "the blank is a promise"], ["for range items", "count only", "the number is the point"]],
          part: { type: "data-table", data: { columns: ["form", "gives", "use when"], rows: 3 } } } ] },
      { kind: "agent", agent: "duck", when: "09:48",
        blocks: [ { kind: "stats", label: "stats", note: "three numbers, one row", cap: "if it needs a paragraph, it is not a stat.",
          items: [{ v: "1", k: "read per item" }, { v: "none", k: "extra memory" }, { v: "4", k: "lines added" }],
          part: { type: "data-stats", data: { items: [{ label: "read per item", value: "1" }, { label: "extra memory", value: "none" }, { label: "lines added", value: "4" }] } } } ] },
      { kind: "agent", agent: "canvas", when: "09:49",
        blocks: [ { kind: "diagram", label: "diagram", note: "nodes + arrows", cap: "one question, two outcomes, no loop back.",
          svg: `<svg viewBox="0 0 640 186" role="img" aria-label="One item flows through a question into two outcomes.">
          <rect x="10" y="66" width="150" height="52" rx="10" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="85" y="97" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10.5" fill="#5f5748">one item</text>
          <path d="M164 92 H 246" stroke="#b9ae99" stroke-width="1.2"/>
          <path d="M246 92 l-7 -3.4 v6.8 z" fill="#b9ae99"/>
          <rect x="250" y="66" width="150" height="52" rx="10" fill="#f0e8f6" stroke="#d9c9e6"/>
          <text x="325" y="97" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10.5" fill="#6b4a86">seen before?</text>
          <path d="M404 80 C 440 62, 460 46, 486 40" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M486 40 l-7 -1 3 6 z" fill="#b9ae99"/>
          <path d="M404 104 C 440 122, 460 138, 486 144" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M486 144 l-7 1 3 -6 z" fill="#b9ae99"/>
          <rect x="486" y="18" width="146" height="44" rx="9" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="559" y="44" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#8b8373">skip it</text>
          <rect x="486" y="122" width="146" height="44" rx="9" fill="#e7efe8" stroke="#b9cfc1"/>
          <text x="559" y="148" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#1e4a35">shelve it</text>
          <text x="432" y="60" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">yes</text>
          <text x="432" y="128" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">no</text>
        </svg>`,
          part: { type: "data-diagram", data: { kind: "flow", nodes: ["one item", "seen before?", "skip", "shelve"] } } } ] },
      { kind: "agent", agent: "canvas", when: "09:50",
        text: "Mermaid, when the source should travel with the picture.",
        blocks: [ { kind: "mermaid", label: "mermaid", note: "rendered · source kept", cap: "the block renders; the source rides along in the part.",
          svg: `<svg viewBox="0 0 640 262" role="img" aria-label="Rendered mermaid flowchart: take one item, ask if seen, then skip or shelve.">
          <rect x="245" y="8" width="150" height="38" rx="8" fill="#f6ecdc" stroke="#dcc9a8"/>
          <text x="320" y="32" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#8a5a24">take one item</text>
          <path d="M320 48 V 84" stroke="#b9ae99" stroke-width="1.2"/>
          <path d="M320 84 l-3.4 -7 h6.8 z" fill="#b9ae99"/>
          <path d="M320 92 L 402 130 L 320 168 L 238 130 Z" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="320" y="134" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#5f5748">seen?</text>
          <path d="M238 130 C 190 130, 170 150, 150 172" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M150 172 l-6 -4 1 7 z" fill="#b9ae99"/>
          <path d="M402 130 C 450 130, 470 150, 490 172" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M490 172 l6 -4 -1 7 z" fill="#b9ae99"/>
          <rect x="34" y="180" width="180" height="46" rx="8" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="124" y="208" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#8b8373">skip this item</text>
          <rect x="426" y="180" width="180" height="46" rx="8" fill="#e7efe8" stroke="#b9cfc1"/>
          <text x="516" y="208" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#1e4a35">put it on the shelf</text>
          <text x="178" y="156" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">yes</text>
          <text x="446" y="156" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">no</text>
          <path d="M214 203 H 300" stroke="#c9c0ae" stroke-dasharray="3 4"/>
          <text x="306" y="207" font-family="ui-monospace,monospace" font-size="8.5" fill="#b3a992">next item</text>
        </svg>`,
          part: { type: "data-mermaid", data: { source: "flowchart TD\n  A[take one item] --> B{seen?}\n  B -- yes --> C[skip this item]\n  B -- no --> D[put it on the shelf]\n  D -. next .-> A" } } } ] },
      { kind: "agent", agent: "duck", when: "09:51",
        blocks: [ { kind: "grid", label: "grid", note: "two up", cap: "equal weight; the eye compares without a table.",
          items: [{ t: "walk once", d: "both hands on the same step" }, { t: "walk twice", d: "a second pass for the same answer" }],
          part: { type: "data-grid", data: { layout: "2up", items: 2 } } }, { kind: "grid", label: "four-up", note: "four across", cols: 4, cap: "four is the ceiling; five is a grid.",
          items: [{ t: "empty", d: "guard" }, { t: "single", d: "guard" }, { t: "seen", d: "skip" }, { t: "new", d: "shelve" }],
          part: { type: "data-grid", data: { layout: "4up", items: 4 } } } ] },
      { kind: "agent", agent: "explainer", when: "09:52",
        text: "Slides, when the order matters more than the detail.",
        blocks: [ { kind: "slides", label: "slides", note: "one card, one step", cap: "the deck is the message; the thread stays one line.",
          kicker: "walkthrough · the shelf", title: "Decide once per item. Keep the answer.", i: 3, n: 5, foot: "next: where it goes",
          part: { type: "data-slides", data: { deck: "walkthrough", slide: 3, total: 5, title: "Decide once per item. Keep the answer." } } } ] },
      { kind: "agent", agent: "syntax", when: "09:54",
        text: "Code, formatted as code — and the warning that belongs beside it. Text plus two elements, one message.",
        blocks: [ { kind: "code", label: "code", note: "numbered, annotated by the sentence", cap: "the code is the object; the prose is the margin note.",
          lines: ["for i, v := range items {", "    if v == want { return i }", "    _ = i", "}", "", "// the second lane is not a second pass"],
          part: { type: "data-code", data: { lang: "go", file: "catalog/blocks.go", lines: 6 } } }, { kind: "warning", label: "warning", note: "one line of caution", cap: "warnings name the trap, not the fear.",
          title: "The blank is a promise.",
          text: "Write the underscore only when you truly do not need the position — and never reach back for it anyway.",
          part: { type: "data-warning", data: { level: "caution", text: "The blank is a promise. Do not reach back for the index." } } } ] },
      { kind: "edit", agent: "duck", when: "09:55", file: "cmd/duck/catalog.go", stat: "+6 −1",
        title: "Teach the catalog one block at a time",
        blurb: "The renderer grows by one case per block. No block gets special treatment at the message level: the row, the header and the hidden strip stay shared.",
        diff: [
          ["hunk", "@@ -1,4 +1,9 @@"],
          ["ctx", " func renderBlock(b Block) string {"],
          ["del", "-	// Write your code here."],
          ["add", "+	switch b.Kind {"],
          ["add", "+	case \"summary\": return renderSummary(b)"],
          ["add", "+	case \"video\": return renderVideo(b)"],
          ["add", "+	default: return renderFallback(b)"],
          ["add", "+	}"],
          ["ctx", " }"]
        ] },
      { kind: "agent", agent: "docs", when: "09:55",
        text: "The spec answers this in one paragraph, so I quoted it instead of linking and hoping. The URL stays under it as the source.",
        source: {
          domain: "go.dev",
          path: "ref/spec · For statements",
          url: "https://go.dev/ref/spec#For_statements",
          head: "Range clause",
          quote: "For an array, pointer to array, or slice a, the range expression is evaluated once before beginning the loop, with one exception: if at most one iteration variable is present and len(a) is constant, the range expression is not evaluated.",
          code: ["for i, v := range items {", "    // i is the index, v is a copy of items[i]", "}"],
          foot: "quoted verbatim · one paragraph, nothing paraphrased"
        } },
      { kind: "you", when: "09:56",
        text: "and this one carries a file, so we can see the attach chip without @ in the text.",
        refs: [ { kind: "file", id: "docs/catalog.md" } ],
        part: { role: "user", parts: [ { type: "text", text: "and this one carries a file, so we can see the attach chip without @ in the text." }, { type: "file", mediaType: "text/markdown", filename: "docs/catalog.md" } ] } },
      { kind: "agent", agent: "duck", when: "09:57",
        hidden: { title: "any message can hide", promise: "one note, folded until you open it",
          body: { p: "Hidden is not a message type. It is a wrapper: any block above can arrive folded — the diff, the table, the mermaid, the warning — and keep its duck, its header and its one line of why.",
            quote: "Fold it, don't delete it. The thread stays scannable and the page keeps the proof." },
          part: { type: "data-hidden", data: { title: "any message can hide", wraps: ["summary", "video", "deck", "image", "stats", "diagram", "mermaid", "grid", "table", "slides", "warning", "code", "diff"] } } } },
      { kind: "agent", agent: "canvas", when: "09:58",
        hidden: { title: "the same flowchart, hidden", promise: "a diagram that waits for you to open it",
          body: { p: "The block is unchanged underneath. Opening the strip puts the figure back on the page; closing it returns the same figure to one folded line.",
            fig: { svg: `<svg viewBox="0 0 640 262" role="img" aria-label="Rendered mermaid flowchart: take one item, ask if seen, then skip or shelve.">
          <rect x="245" y="8" width="150" height="38" rx="8" fill="#f6ecdc" stroke="#dcc9a8"/>
          <text x="320" y="32" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#8a5a24">take one item</text>
          <path d="M320 48 V 84" stroke="#b9ae99" stroke-width="1.2"/>
          <path d="M320 84 l-3.4 -7 h6.8 z" fill="#b9ae99"/>
          <path d="M320 92 L 402 130 L 320 168 L 238 130 Z" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="320" y="134" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#5f5748">seen?</text>
          <path d="M238 130 C 190 130, 170 150, 150 172" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M150 172 l-6 -4 1 7 z" fill="#b9ae99"/>
          <path d="M402 130 C 450 130, 470 150, 490 172" stroke="#b9ae99" stroke-width="1.2" fill="none"/>
          <path d="M490 172 l6 -4 -1 7 z" fill="#b9ae99"/>
          <rect x="34" y="180" width="180" height="46" rx="8" fill="#fffdf8" stroke="#d8d1c2"/>
          <text x="124" y="208" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#8b8373">skip this item</text>
          <rect x="426" y="180" width="180" height="46" rx="8" fill="#e7efe8" stroke="#b9cfc1"/>
          <text x="516" y="208" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#1e4a35">put it on the shelf</text>
          <text x="178" y="156" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">yes</text>
          <text x="446" y="156" font-family="ui-monospace,monospace" font-size="8.5" fill="#8b8373">no</text>
          <path d="M214 203 H 300" stroke="#c9c0ae" stroke-dasharray="3 4"/>
          <text x="306" y="207" font-family="ui-monospace,monospace" font-size="8.5" fill="#b3a992">next item</text>
        </svg>`, figcap: "the mermaid block from above, folded instead of deleted" } },
          part: { type: "data-hidden", data: { title: "the same flowchart, hidden", wraps: ["data-mermaid"] } } } }

    ]
  }

};

export const WATCH0 = {
  "one-pass": ["main.go", "notes/loop.md"],
  "the-shelf": ["util/pick.go", "main.go"],
  "guard-clauses": ["review/limits_test.go", "main_test.go"],
  "reading-lines": ["cmd/duck/stdin.go", "cmd/duck/main.go"],
  "messages-catalog": ["docs/catalog.md"]
};
