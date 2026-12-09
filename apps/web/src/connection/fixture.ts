import {
  type CustomAgent,
  type DocumentEnvelope,
  type DuckSpec,
  type FoundProvider,
  type MarketEntry,
  type Message,
  type Provider,
  type ProviderSourceInfo,
  type RegisteredCapability,
  type RegisteredTabType,
  type RegistryEntry,
  type RoomLogIndexBody,
  type RoomLogSegmentHeader,
  type Settings,
  roomLast,
} from "@duck/contracts"

/** The demo's home folder, so every path the fixture names is absolute (§7). */
export const MOCK_HOME = "/Users/you"

/** Absolute repo paths `files.search` answers from, under one demo home. */
export const MOCK_PATHS: string[] = [
  `${MOCK_HOME}/src/duck/main.go`,
  `${MOCK_HOME}/src/duck/notes/loop.md`,
  `${MOCK_HOME}/src/duck/docs/catalog.md`,
  `${MOCK_HOME}/src/duck/internal/limits.go`,
  `${MOCK_HOME}/src/duck/internal/limits_test.go`,
  `${MOCK_HOME}/src/duck/cmd/duck/main.go`,
  `${MOCK_HOME}/src/duck/cmd/duck/stdin.go`,
  `${MOCK_HOME}/src/duck/README.md`,
]

/** The watch list each room opens with, as the mock's watcher holds it. */
export const MOCK_WATCHES: Record<string, string[]> = {
  "one-pass": [`${MOCK_HOME}/src/duck/main.go`, `${MOCK_HOME}/src/duck/notes/loop.md`],
  "messages-catalog": [`${MOCK_HOME}/src/duck/docs/catalog.md`],
}

const BASE = 1765000000000
const STEP = 60000
/** The mock clock: one message per minute from a fixed base, so `at(n)` reads as "the nth minute". */
const at = (n: number): number => BASE + STEP * n

/**
 * One log segment's header as the index lists it (§12): how many messages the
 * segment holds, and how many JSON bytes they took — the same count the core's
 * log keeps as it appends.
 */
export const segmentHeader = (index: number, messages: Message[]): RoomLogSegmentHeader => ({
  index,
  count: messages.length,
  bytes: messages.reduce(
    (total, message) => total + new TextEncoder().encode(JSON.stringify(message)).length,
    0,
  ),
})

/**
 * One room's index body (§11, §12): the one segment it lists, and the room's last line, so a
 * connection that has another room open still paints this one's count and preview. The mock and
 * the demo fixture both write through it, so neither invents a summary the core would not make.
 */
export const roomLogIndexBody = (
  roomId: string,
  index: number,
  messages: Message[],
): RoomLogIndexBody => ({
  roomId,
  segments: [segmentHeader(index, messages)],
  last: roomLast(messages),
})

const DUCK_LIMITS = {
  maxTurns: 12,
  duckCallDepth: 1,
  turnTimeoutMs: 120000,
  budgetUsd: 1.5,
  compaction: { reserveTokens: 8000, keepRecentTokens: 24000 },
}

const MODEL = { provider: "claude", model: "claude-sonnet-4-5" }

/** The figure the room's canvas drew: four items over two lanes. */
const FIG_LOOP = `<svg viewBox="0 0 660 218" role="img" aria-label="Four items above two lanes, position and value.">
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
  </svg>`

/** The figure the room's canvas drew: values falling into four shelf drawers. */
const FIG_SHELF = `<svg viewBox="0 0 660 268" role="img" aria-label="Values falling into four shelf drawers.">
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
  </svg>`

/** The figure the room's canvas drew: one item, one question, two outcomes. */
const FIG_DIAGRAM = `<svg viewBox="0 0 640 186" role="img" aria-label="One item flows through a question into two outcomes.">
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
        </svg>`

const MERMAID_SOURCE =
  "flowchart TD\n  A[take one item] --> B{seen?}\n  B -- yes --> C[skip this item]\n  B -- no --> D[put it on the shelf]\n  D -. next .-> A"

const ONEPASS_MESSAGES: Message[] = [
  {
    id: "m-one-pass-1",
    roomId: "one-pass",
    author: "system",
    at: at(1),
    parts: [
      {
        type: "text",
        text: "7 ducks in #one-pass — pair programmer, syntax helper, data structure, canvas, explainer, docs, html · always here: file watcher",
      },
    ],
  },
  {
    id: "m-one-pass-2",
    roomId: "one-pass",
    author: "duck",
    at: at(2),
    parts: [
      {
        type: "data-edit",
        data: {
          file: "main.go",
          stat: "+5 −1",
          title: "One pass, both hands",
          blurb:
            "A single walk that hands you the position and the value together. Reaching back with items[i] reads the same fact a second time.",
          hunks: [
            { kind: "hunk", text: "@@ -1,4 +1,9 @@" },
            { kind: "ctx", text: " func TwoNumberSum(array []int, target int) []int {" },
            { kind: "del", text: "-\t// Write your code here." },
            { kind: "add", text: "+\tfor i, v := range array {" },
            { kind: "add", text: "+\t\tif v == target-i {" },
            { kind: "add", text: "+\t\t\treturn []int{i, target - i}" },
            { kind: "add", text: "+\t\t}" },
            { kind: "add", text: "+\t\t_ = v" },
            { kind: "add", text: "+\t}" },
            { kind: "ctx", text: " \treturn nil" },
            { kind: "ctx", text: " }" },
          ],
        },
      },
    ],
  },
  {
    id: "m-one-pass-3",
    roomId: "one-pass",
    author: "syntax",
    at: at(3),
    parts: [
      {
        type: "text",
        text: "range doesn't give you one thing. It gives you two, in order: where you are, then what's there. Declare only the hand you use.",
      },
      {
        type: "data-code",
        data: {
          lang: "go",
          lines: ["for i := range items", "for _, v := range items", "for range items"],
          notes: [
            { line: 1, text: "position only; reach back with items[i] when you must write" },
            { line: 2, text: "value only; the blank throws the position away" },
            { line: 3, text: "count only; legal, occasionally what you want" },
          ],
        },
      },
      {
        type: "text",
        text: "The blank is a promise. Don't write `_` unless the position truly has nothing to say: a name you never read is a slot you fill and then forget.",
      },
    ],
  },
  {
    id: "m-one-pass-4",
    roomId: "one-pass",
    author: "you",
    at: at(4),
    parts: [
      {
        type: "text",
        text: "this is the loop I meant. keeping the value around so I don't index back in.",
      },
    ],
    refs: [
      { kind: "file", id: `${MOCK_HOME}/src/duck/main.go` },
      { kind: "duck", id: "syntax" },
    ],
  },
  {
    id: "m-one-pass-5",
    roomId: "one-pass",
    author: "structures",
    at: at(5),
    parts: [
      {
        type: "text",
        text: "Touching each item once is the easy part. The question is what you carry between steps: nothing, one value, or a shelf. Each costs something different.",
      },
      {
        type: "data-diagram",
        data: {
          kind: "flow",
          nodes: [
            { id: "walk", label: "what you've walked · 3, 7, 10, 14" },
            { id: "drawer-0", label: "drawer 0" },
            { id: "drawer-1", label: "drawer 1" },
            { id: "drawer-2", label: "drawer 2 · 10, 14" },
            { id: "drawer-3", label: "drawer 3 · 3, 7" },
          ],
          edges: [
            { from: "walk", to: "drawer-2" },
            { from: "walk", to: "drawer-3" },
          ],
          svg: FIG_SHELF,
        },
      },
    ],
  },
  {
    id: "m-one-pass-6",
    roomId: "one-pass",
    author: "syntax",
    at: at(6),
    parts: [
      {
        type: "text",
        text: "One more thing worth having in your hands before the next diff: the two values a walk can hand you, drawn once.",
      },
      {
        type: "data-hidden",
        data: {
          title: "the loop's two lanes",
          promise: "one idea, drawn once — open when the next diff lands",
          wraps: [
            {
              type: "data-diagram",
              data: {
                kind: "flow",
                nodes: [
                  { id: "items", label: "items · 3, 7, 10, 14" },
                  { id: "position", label: "position i · 0, 1, 2, 3" },
                  { id: "value", label: "value v · 3, 7, 10, 14" },
                ],
                edges: [
                  { from: "items", to: "position", label: "same step" },
                  { from: "items", to: "value", label: "same step" },
                ],
                svg: FIG_LOOP,
              },
            },
            {
              type: "data-code",
              data: {
                lang: "go",
                file: "main.go",
                lines: [
                  "for i, v := range items {",
                  "    if v == want { return i }  // the thing decides",
                  "    _ = i                       // the position writes",
                  "}",
                ],
                notes: [
                  { line: 2, text: "the thing decides" },
                  { line: 3, text: "the position writes" },
                ],
              },
            },
          ],
        },
      },
    ],
  },
  {
    id: "m-one-pass-7",
    roomId: "one-pass",
    author: "duck",
    at: at(7),
    parts: [
      {
        type: "data-edit",
        data: {
          file: "main.go",
          stat: "+4 −1",
          title: "Guard the walk first",
          blurb:
            "Two items or fewer and there is nothing to pair. Return at the door instead of after the loop.",
          hunks: [
            { kind: "hunk", text: "@@ -1,3 +1,7 @@" },
            { kind: "ctx", text: " func TwoNumberSum(array []int, target int) []int {" },
            { kind: "add", text: "+\tif len(array) < 2 {" },
            { kind: "add", text: "+\t\treturn nil" },
            { kind: "add", text: "+\t}" },
            { kind: "ctx", text: " \tfor i, v := range array {" },
            { kind: "ctx", text: " \t\t_ = i" },
          ],
        },
      },
    ],
  },
  {
    id: "m-one-pass-8",
    roomId: "one-pass",
    author: "watch",
    at: at(8),
    parts: [
      {
        type: "text",
        text: "The room reads two files right now. Open the list, switch one off, or add another by name — this line keeps up.",
      },
    ],
  },
  {
    id: "m-one-pass-9",
    roomId: "one-pass",
    author: "you",
    at: at(9),
    parts: [
      { type: "text", text: "the blank is a promise. don't write it and then reach back anyway." },
    ],
    threadRoot: "m-one-pass-3",
  },
  {
    id: "m-one-pass-10",
    roomId: "one-pass",
    author: "syntax",
    at: at(10),
    parts: [{ type: "text", text: "Point taken. I'll keep the variants short." }],
    threadRoot: "m-one-pass-3",
  },
  {
    id: "m-one-pass-11",
    roomId: "one-pass",
    author: "structures",
    at: at(11),
    parts: [{ type: "text", text: "Fair. I'll keep it to what you carry." }],
    threadRoot: "m-one-pass-5",
  },
]

const CATALOG_MESSAGES: Message[] = [
  {
    id: "m-messages-catalog-1",
    roomId: "messages-catalog",
    author: "system",
    at: at(1),
    parts: [
      {
        type: "text",
        text: "Messages catalog · every block a duck can send, rendered once in this thread. Hover the small i on a block for its Vercel JSON.",
      },
    ],
  },
  {
    id: "m-messages-catalog-2",
    roomId: "messages-catalog",
    author: "you",
    at: at(2),
    parts: [
      {
        type: "text",
        text: "put every kind of message in one thread, so the whole vocabulary sits in one place.",
      },
    ],
  },
  {
    id: "m-messages-catalog-3",
    roomId: "messages-catalog",
    author: "duck",
    at: at(3),
    parts: [
      {
        type: "text",
        text: "A plain paragraph is still a block. It just does not need a name: text carries the claim and nothing else.",
      },
    ],
  },
  {
    id: "m-messages-catalog-4",
    roomId: "messages-catalog",
    author: "duck",
    at: at(4),
    parts: [
      {
        type: "text",
        text: "A block is content, not a message type. A message can be nothing but the block — most of this thread is exactly that — or the block under one line of text, or two blocks together. The row, the header, the pin and the thread action are shared; what sits inside is whatever the duck sent.",
      },
    ],
  },
  {
    id: "m-messages-catalog-5",
    roomId: "messages-catalog",
    author: "duck",
    at: at(5),
    parts: [
      {
        type: "data-summary",
        data: {
          title: "Before you write the loop",
          items: [
            "Run the guard before the walk.",
            "Ask once per item — the shelf remembers.",
            "Only then reach back for the index.",
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-6",
    roomId: "messages-catalog",
    author: "duck",
    at: at(6),
    parts: [
      {
        type: "data-video",
        data: {
          provider: "youtube",
          title: "Walking the shelf, once",
          poster:
            "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1280&h=720&fit=crop",
          duration: 192,
          url: "https://www.youtube.com/watch?v=Wq1s2T3z9xA",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-7",
    roomId: "messages-catalog",
    author: "duck",
    at: at(7),
    parts: [
      {
        type: "data-deck",
        data: {
          title: "The 0–80 rule",
          progress: "26%",
          question: "What is the smallest input you can test?",
          chips: ["smallest input", "calculator open"],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-8",
    roomId: "messages-catalog",
    author: "canvas",
    at: at(8),
    parts: [
      {
        type: "text",
        text: "Image. Inline SVG here, so the page stays one file and the figure stays sharp.",
      },
      {
        type: "data-image",
        data: {
          kind: "url",
          url: "https://images.unsplash.com/photo-1555066931-4365d14bab8c?w=1280&h=840&fit=crop",
          alt: "three stacked layers of one page",
          caption: "text, figure, code — one page",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-9",
    roomId: "messages-catalog",
    author: "structures",
    at: at(9),
    parts: [
      {
        type: "data-table",
        data: {
          columns: ["form", "gives", "use when"],
          rows: [
            ["for i := range items", "position only", "you must write back"],
            ["for _, v := range items", "value only", "the blank is a promise"],
            ["for range items", "count only", "the number is the point"],
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-10",
    roomId: "messages-catalog",
    author: "duck",
    at: at(10),
    parts: [
      {
        type: "data-stats",
        data: {
          items: [
            { label: "read per item", value: "1" },
            { label: "extra memory", value: "none" },
            { label: "lines added", value: "4" },
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-11",
    roomId: "messages-catalog",
    author: "canvas",
    at: at(11),
    parts: [
      {
        type: "data-diagram",
        data: {
          kind: "flow",
          nodes: [
            { id: "item", label: "one item" },
            { id: "seen", label: "seen before?" },
            { id: "skip", label: "skip it" },
            { id: "shelve", label: "shelve it" },
          ],
          edges: [
            { from: "item", to: "seen" },
            { from: "seen", to: "skip", label: "yes" },
            { from: "seen", to: "shelve", label: "no" },
          ],
          svg: FIG_DIAGRAM,
        },
      },
      {
        type: "data-surface",
        data: { surfaceId: "messages-catalog-canvas", version: 1 },
      },
    ],
  },
  {
    id: "m-messages-catalog-12",
    roomId: "messages-catalog",
    author: "canvas",
    at: at(12),
    parts: [
      { type: "text", text: "Mermaid, when the source should travel with the picture." },
      { type: "data-mermaid", data: { source: MERMAID_SOURCE } },
    ],
  },
  {
    id: "m-messages-catalog-13",
    roomId: "messages-catalog",
    author: "duck",
    at: at(13),
    parts: [
      {
        type: "data-grid",
        data: {
          layout: "2up",
          items: [
            { title: "walk once", detail: "both hands on the same step" },
            { title: "walk twice", detail: "a second pass for the same answer" },
          ],
        },
      },
      {
        type: "data-grid",
        data: {
          layout: "4up",
          items: [
            { title: "empty", detail: "guard" },
            { title: "single", detail: "guard" },
            { title: "seen", detail: "skip" },
            { title: "new", detail: "shelve" },
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-14",
    roomId: "messages-catalog",
    author: "explainer",
    at: at(14),
    parts: [
      { type: "text", text: "Slides, when the order matters more than the detail." },
      {
        type: "data-slides",
        data: {
          deck: "walkthrough",
          slide: 3,
          total: 5,
          title: "Decide once per item. Keep the answer.",
          kicker: "walkthrough · the shelf",
          foot: "next: where it goes",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-15",
    roomId: "messages-catalog",
    author: "syntax",
    at: at(15),
    parts: [
      {
        type: "text",
        text: "Code, formatted as code — and the warning that belongs beside it. Text plus two elements, one message.",
      },
      {
        type: "data-code",
        data: {
          lang: "go",
          file: "catalog/blocks.go",
          lines: [
            "for i, v := range items {",
            "    if v == want { return i }",
            "    _ = i",
            "}",
            "",
            "// the second lane is not a second pass",
          ],
        },
      },
      {
        type: "data-warning",
        data: {
          level: "warn",
          title: "The blank is a promise.",
          text: "Write the underscore only when you truly do not need the position — and never reach back for it anyway.",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-16",
    roomId: "messages-catalog",
    author: "duck",
    at: at(16),
    parts: [
      {
        type: "data-edit",
        data: {
          file: "cmd/duck/catalog.go",
          stat: "+6 −1",
          title: "Teach the catalog one block at a time",
          blurb:
            "The renderer grows by one case per block. No block gets special treatment at the message level: the row, the header and the hidden strip stay shared.",
          hunks: [
            { kind: "hunk", text: "@@ -1,4 +1,9 @@" },
            { kind: "ctx", text: " func renderBlock(b Block) string {" },
            { kind: "del", text: "-\t// Write your code here." },
            { kind: "add", text: "+\tswitch b.Kind {" },
            { kind: "add", text: '+\tcase "summary": return renderSummary(b)' },
            { kind: "add", text: '+\tcase "video": return renderVideo(b)' },
            { kind: "add", text: "+\tdefault: return renderFallback(b)" },
            { kind: "add", text: "+\t}" },
            { kind: "ctx", text: " }" },
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-17",
    roomId: "messages-catalog",
    author: "docs",
    at: at(17),
    parts: [
      {
        type: "text",
        text: "The spec answers this in one paragraph, so I quoted it instead of linking and hoping. The URL stays under it as the source.",
      },
      {
        type: "data-source",
        data: {
          domain: "go.dev",
          path: "ref/spec · For statements",
          url: "https://go.dev/ref/spec#For_statements",
          head: "Range clause",
          quote:
            "For an array, pointer to array, or slice a, the range expression is evaluated once before beginning the loop, with one exception: if at most one iteration variable is present and len(a) is constant, the range expression is not evaluated.",
          code: [
            "for i, v := range items {",
            "    // i is the index, v is a copy of items[i]",
            "}",
          ],
          foot: "quoted verbatim · one paragraph, nothing paraphrased",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-18",
    roomId: "messages-catalog",
    author: "you",
    at: at(18),
    parts: [
      {
        type: "text",
        text: "and this one carries a file, so we can see the attach chip without @ in the text.",
      },
      {
        type: "file",
        data: {
          filename: "docs/catalog.md",
          mediaType: "text/markdown",
          url: "file:///Users/yuri/src/rubber-duck/docs/catalog.md",
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-19",
    roomId: "messages-catalog",
    author: "duck",
    at: at(19),
    parts: [
      {
        type: "data-hidden",
        data: {
          title: "any message can hide",
          promise: "one note, folded until you open it",
          wraps: [
            {
              type: "data-summary",
              data: {
                title: "Before you write the loop",
                items: [
                  "Run the guard before the walk.",
                  "Ask once per item — the shelf remembers.",
                  "Only then reach back for the index.",
                ],
              },
            },
            { type: "data-mermaid", data: { source: MERMAID_SOURCE } },
          ],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-20",
    roomId: "messages-catalog",
    author: "canvas",
    at: at(20),
    parts: [
      {
        type: "data-hidden",
        data: {
          title: "the same flowchart, hidden",
          promise: "the mermaid block from above, folded instead of deleted",
          wraps: [{ type: "data-mermaid", data: { source: MERMAID_SOURCE } }],
        },
      },
    ],
  },
  {
    id: "m-messages-catalog-21",
    roomId: "messages-catalog",
    author: "docs",
    at: at(21),
    parts: [
      {
        type: "data-mermaid",
        // A source mermaid cannot parse: the block keeps the text and says so.
        data: { source: "flowchart TD\n  A[take one] --> B{seen?" },
      },
    ],
  },
]

const ROSTER = ["duck", "syntax", "structures", "canvas", "watch", "docs", "explainer", "html"]

/**
 * The documentation duck's whole definition. It is named once because two things read it: the
 * document the mock core starts with, and the row a marketplace look derives a duck from (§9).
 */
const DOCS_DUCK: DuckSpec = {
  id: "docs",
  name: "Docs Duck",
  title: "documentation",
  description:
    "Reads the documentation URLs configured on it and quotes the exact passage in the chat — the link stays as the source line.",
  color: "#2f5d7c",
  origin: "custom",
  instructions:
    "Quote the exact paragraph from the configured documentation URL, formatted, and keep the URL as the source line.",
  replyStyle: "Quoted the passage, URL kept as the source.",
  model: MODEL,
  blind: false,
  skills: [],
  capabilities: [
    {
      id: "docs",
      config: {
        sources: ["https://go.dev/ref/spec#For_statements", "https://pkg.go.dev/bufio#Scanner"],
      },
    },
  ],
  caresAbout: [],
  routines: [],
  tabs: { names: {} },
  limits: DUCK_LIMITS,
}

/** Every document the mock core starts with. */
export const MOCK_DOCUMENTS: DocumentEnvelope[] = [
  {
    kind: "room",
    id: "room/one-pass",
    version: 1,
    body: { id: "one-pass", name: "one-pass", duckIds: ROSTER, fanOutPerSave: 4 },
  },
  {
    kind: "room",
    id: "room/messages-catalog",
    version: 1,
    body: { id: "messages-catalog", name: "messages-catalog", duckIds: ROSTER, fanOutPerSave: 4 },
  },

  {
    kind: "duck-spec",
    id: "duck-spec/duck",
    version: 1,
    body: {
      id: "duck",
      name: "duck",
      title: "pair programmer",
      description:
        "The host duck. Writes the edit cards for watched files and sends one instruction to each blind duck.",
      color: "#2e6a4e",
      origin: "custom",
      instructions: "Write the edit cards for watched files: one diff, one line of why.",
      replyStyle: "Noted. I'll fold this into the next canvas pass.",
      model: MODEL,
      blind: false,
      skills: ["one-diff"],
      capabilities: [{ id: "workspace", config: {} }],
      caresAbout: [`${MOCK_HOME}/src/duck/main.go`],
      routines: [],
      tabs: { names: {} },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-memory",
    id: "duck",
    version: 1,
    body: {
      duckId: "duck",
      entries: [
        { id: "m-bun", text: "Use Bun for package scripts.", at: Date.UTC(2026, 11, 6, 12), source: "manual" },
        {
          id: "m-updates",
          text: "The user prefers short progress updates with the result first.",
          at: Date.UTC(2026, 11, 5, 12),
          source: "learned",
        },
      ],
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/syntax",
    version: 1,
    body: {
      id: "syntax",
      name: "Syntax Helper Duck",
      title: "syntax helper",
      description:
        "Names one grammar move at a time and shows its variants, without reading the file it will end up in.",
      color: "#8a5a24",
      origin: "installed",
      instructions: "Explain one grammar move per message; at most three variants; no code dumps.",
      replyStyle: "Point taken. I'll keep the variants short.",
      model: MODEL,
      blind: true,
      skills: ["syntax-walk"],
      capabilities: [],
      caresAbout: [],
      routines: [],
      tabs: { names: {} },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/structures",
    version: 1,
    body: {
      id: "structures",
      name: "Data Structure Duck",
      title: "data structures",
      description:
        "An algorithm duck, installed for this room. Asks what you carry between steps; one hidden note per idea.",
      color: "#2f5d7c",
      origin: "installed",
      instructions:
        "Name what to carry between steps; one idea per message; keep hidden notes name-free.",
      replyStyle: "Fair. I'll keep it to what you carry.",
      model: MODEL,
      blind: false,
      skills: ["edge-sweep"],
      capabilities: [],
      caresAbout: [],
      routines: [],
      tabs: { names: {} },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/canvas",
    version: 1,
    body: {
      id: "canvas",
      name: "Canvas Duck",
      title: "canvas keeper",
      description:
        "Owns the canvas tab: consolidates the room's diagrams, code and deep-dives into one versioned page. Never a summary.",
      color: "#6b4a86",
      origin: "custom",
      instructions: "Rebuild the room's page from the thread: components only, never a summary.",
      replyStyle: "I'll rebuild the page on the next pass.",
      model: MODEL,
      blind: false,
      skills: ["canvas-rebuild"],
      capabilities: [{ id: "canvas", config: { renderer: "json-render" } }],
      caresAbout: [],
      routines: [],
      tabs: { names: { "canvas.json-render": "walkthrough" } },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/watch",
    version: 1,
    body: {
      id: "watch",
      name: "File Watcher Duck",
      title: "watcher",
      description:
        "Owns the files tab. Publishes what the room may read; /files edits that list from the composer.",
      color: "#7a5a24",
      origin: "system",
      instructions:
        "Publish the list of files the room may read. One instruction in, the same list out, whenever it changes.",
      replyStyle: "List is current. Nothing else moved.",
      model: MODEL,
      blind: false,
      skills: [],
      capabilities: [{ id: "files.watch", config: {} }],
      caresAbout: [`${MOCK_HOME}/src/duck/main.go`, `${MOCK_HOME}/src/duck/notes/loop.md`],
      routines: [],
      tabs: { names: { files: "files" } },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/docs",
    version: 1,
    body: DOCS_DUCK,
  },
  {
    kind: "duck-spec",
    id: "duck-spec/explainer",
    version: 1,
    body: {
      id: "explainer",
      name: "Explainer Duck",
      title: "markdown explainer",
      description:
        "A system duck that owns a markdown tab: one idea per page, short prose and a list, no diagrams, no recap.",
      color: "#6b4a86",
      origin: "custom",
      instructions:
        "Write one markdown explainer page per idea: short prose, a list, one caption. No code, no recap.",
      replyStyle: "One explainer page, in markdown, then.",
      model: MODEL,
      blind: false,
      skills: ["md-page"],
      capabilities: [{ id: "markdown", config: {} }],
      caresAbout: [],
      routines: [],
      tabs: { names: { markdown: "notes" } },
      limits: DUCK_LIMITS,
    },
  },
  {
    kind: "duck-spec",
    id: "duck-spec/html",
    version: 1,
    body: {
      id: "html",
      name: "HTML Duck",
      title: "html page",
      description:
        "A system duck that owns a raw HTML tab: one self-contained page, and every element on it can be commented like a diff.",
      color: "#8a4a6b",
      origin: "custom",
      instructions:
        "Write one self-contained HTML page per chat: semantic markup, inline SVG and CSS only, every block a commentable element.",
      replyStyle: "The page is written — comment on any element.",
      model: MODEL,
      blind: false,
      skills: [],
      capabilities: [{ id: "html", config: {} }],
      caresAbout: [],
      routines: [],
      tabs: { names: { html: "sketch" } },
      limits: DUCK_LIMITS,
    },
  },

  {
    kind: "tab",
    id: "tab/one-pass-canvas",
    version: 1,
    body: {
      id: "one-pass-canvas",
      roomId: "one-pass",
      duckId: "canvas",
      type: "canvas.json-render",
      title: "walkthrough",
    },
  },
  {
    kind: "tab",
    id: "tab/one-pass-files",
    version: 1,
    body: {
      id: "one-pass-files",
      roomId: "one-pass",
      duckId: "watch",
      type: "files",
      title: "files",
    },
  },
  {
    kind: "tab",
    id: "tab/one-pass-explain",
    version: 1,
    body: {
      id: "one-pass-explain",
      roomId: "one-pass",
      duckId: "explainer",
      type: "markdown",
      title: "notes",
    },
  },
  {
    kind: "tab",
    id: "tab/one-pass-page",
    version: 1,
    body: {
      id: "one-pass-page",
      roomId: "one-pass",
      duckId: "html",
      type: "html",
      title: "sketch",
    },
  },
  {
    kind: "tab",
    id: "tab/messages-catalog-canvas",
    version: 1,
    body: {
      id: "messages-catalog-canvas",
      roomId: "messages-catalog",
      duckId: "canvas",
      type: "canvas.json-render",
      title: "walkthrough",
    },
  },
  {
    kind: "tab",
    id: "tab/messages-catalog-files",
    version: 1,
    body: {
      id: "messages-catalog-files",
      roomId: "messages-catalog",
      duckId: "watch",
      type: "files",
      title: "files",
    },
  },
  {
    kind: "tab",
    id: "tab/messages-catalog-explain",
    version: 1,
    body: {
      id: "messages-catalog-explain",
      roomId: "messages-catalog",
      duckId: "explainer",
      type: "markdown",
      title: "notes",
    },
  },
  {
    kind: "tab",
    id: "tab/messages-catalog-page",
    version: 1,
    body: {
      id: "messages-catalog-page",
      roomId: "messages-catalog",
      duckId: "html",
      type: "html",
      title: "sketch",
    },
  },

  {
    kind: "surface",
    id: "surface/one-pass-canvas",
    version: 3,
    body: {
      id: "one-pass-canvas",
      roomId: "one-pass",
      ownerDuckId: "canvas",
      renderer: "json-render",
      placement: "tab",
      title: "Walk it once, with both hands.",
      version: 3,
      contentHash: "a3f2",
      bodyHash: "7c19",
    },
  },
  {
    kind: "surface",
    id: "surface/one-pass-explain",
    version: 1,
    body: {
      id: "one-pass-explain",
      roomId: "one-pass",
      ownerDuckId: "explainer",
      renderer: "openui",
      placement: "tab",
      title: "The walk, in plain words.",
      version: 1,
      contentHash: "0d4e",
      bodyHash: "b815",
    },
  },
  {
    kind: "surface",
    id: "surface/one-pass-page",
    version: 2,
    body: {
      id: "one-pass-page",
      roomId: "one-pass",
      ownerDuckId: "html",
      renderer: "html",
      placement: "tab",
      title: "One HTML page, written by the HTML Duck.",
      version: 2,
      contentHash: "6e1b",
      bodyHash: "39af",
    },
  },
  {
    kind: "surface",
    id: "surface/messages-catalog-canvas",
    version: 1,
    body: {
      id: "messages-catalog-canvas",
      roomId: "messages-catalog",
      ownerDuckId: "canvas",
      renderer: "json-render",
      placement: "tab",
      title: "One block per message.",
      version: 1,
      contentHash: "c7a0",
      bodyHash: "2f63",
    },
  },
  {
    kind: "surface",
    id: "surface/messages-catalog-explain",
    version: 1,
    body: {
      id: "messages-catalog-explain",
      roomId: "messages-catalog",
      ownerDuckId: "explainer",
      renderer: "openui",
      placement: "tab",
      title: "One block per message.",
      version: 1,
      contentHash: "84be",
      bodyHash: "5d27",
    },
  },
  {
    kind: "surface",
    id: "surface/messages-catalog-page",
    version: 2,
    body: {
      id: "messages-catalog-page",
      roomId: "messages-catalog",
      ownerDuckId: "html",
      renderer: "html",
      placement: "tab",
      title: "One HTML page, written by the HTML Duck.",
      version: 2,
      contentHash: "fa35",
      bodyHash: "91c4",
    },
  },

  {
    kind: "unread",
    id: "one-pass:one-pass-files",
    version: 1,
    body: { roomId: "one-pass", tabId: "one-pass-files", at: at(9) },
  },
  {
    kind: "unread",
    id: "messages-catalog:messages-catalog-canvas",
    version: 1,
    body: { roomId: "messages-catalog", tabId: "messages-catalog-canvas", at: at(19) },
  },
  {
    kind: "unread",
    id: "messages-catalog:messages-catalog-files",
    version: 1,
    body: { roomId: "messages-catalog", tabId: "messages-catalog-files", at: at(20) },
  },

  {
    kind: "room-log-index",
    id: "room-log-index/one-pass",
    version: 1,
    body: roomLogIndexBody("one-pass", 1, ONEPASS_MESSAGES),
  },
  {
    kind: "room-log-index",
    id: "room-log-index/messages-catalog",
    version: 1,
    body: roomLogIndexBody("messages-catalog", 1, CATALOG_MESSAGES),
  },

  {
    kind: "room-log-segment",
    id: "one-pass:1",
    version: 1,
    body: { roomId: "one-pass", index: 1, messages: ONEPASS_MESSAGES },
  },
  {
    kind: "room-log-segment",
    id: "messages-catalog:1",
    version: 1,
    body: { roomId: "messages-catalog", index: 1, messages: CATALOG_MESSAGES },
  },
]

/** The capabilities the bundled plugins register, as the snapshot lists them for a duck's page (§3). */
export const MOCK_CAPABILITIES: RegisteredCapability[] = [
  ["blocks", "Post a rendered block or canvas into the room."],
  ["ask", "Ask the person a question and wait for their answer."],
  ["ducks", "Read the roster and call another duck, inside the chain limits."],
  ["memory", "Keep short facts across compaction and restarts."],
  [
    "canvas",
    "Build and revise the canvas tab beside the chat.",
    ["canvas.json-render", "canvas.openui"],
  ],
  ["html", "Publish a page it built, and show it in a message or its HTML tab.", ["html"]],
  ["markdown", "Write explanations into a markdown tab beside the chat.", ["markdown"]],
  ["website", "Know one website: its page list, and showing its pages."],
  ["docs", "Read and quote the documentation its config names."],
  ["workspace", "Your own folders: read, write, edit, list and search files."],
  ["files.read", "Read the room's watched files, read-only."],
  [
    "files.watch",
    "Watch files anywhere on the computer and tell the room what changed.",
    ["files"],
  ],
  ["shell", "Run shell commands in the duck's /work folder."],
  ["save", "Save a message or a surface into the person's folder through a save target."],
  ["mcp", "Call the tools an MCP server offers."],
].map(([id, description, tabTypes]) => ({
  id: id as string,
  description: description as string,
  configSchema: { type: "object", properties: {} },
  tabTypes: (tabTypes as string[] | undefined) ?? [],
}))

/** The tab types the bundled plugins register (§6). */
export const MOCK_TAB_TYPES: RegisteredTabType[] = [
  { id: "canvas.json-render", title: "json-render canvas", renderer: "json-render" },
  { id: "canvas.openui", title: "OpenUI canvas", renderer: "openui" },
  { id: "html", title: "page", renderer: "html" },
  { id: "markdown", title: "markdown", renderer: "markdown" },
  { id: "files", title: "files" },
]

/**
 * The providers the sample project runs on (§3): two the engine carries, the Claude plan, one that
 * needs a key and one nothing downloaded yet. Every block of the providers page has data here, so the
 * page can be read whole with no core behind it.
 */
export const MOCK_PROVIDERS: Provider[] = [
  {
    id: "claude",
    name: "Claude",
    driver: "claude-agent",
    status: { state: "connected", line: "signed in on this machine" },
    models: [
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
      { id: "claude-sonnet-5", name: "Claude Sonnet 5" },
      { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
    ],
    version: { version: "2.4.1", installedBy: "the Claude Agent SDK" },
    configSchema: {
      type: "object",
      properties: {
        useContext: {
          type: "boolean",
          title: "Use my Claude Code setup",
          description:
            "Ducks load your CLAUDE.md, skills, agents, hooks and plugins from ~/.claude. Off, each turn sends a shorter prompt. Workspace files still load.",
        },
        contextTokens: {
          type: "number",
          title: "Context",
          description: "How many tokens of a chat stay in the cache between turns.",
        },
      },
    },
  },
  {
    id: "omp",
    name: "OhMyPi",
    driver: "acp",
    status: { state: "connected", line: "ACP agent · /Users/you/.omp/plugins/node_modules/.bin/omp acp" },
    models: [
      { id: "omp-code", name: "OMP Code" },
      { id: "omp-chat", name: "OMP Chat" },
    ],
    version: { version: "0.9.5", installedBy: "you", available: "0.10.0" },
    custom: true,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    driver: "engine",
    status: { state: "not-connected", line: "no key in the environment" },
    models: [{ id: "qwen-3", name: "Qwen 3" }],
  },
  {
    id: "gemini",
    name: "Gemini",
    driver: "engine",
    status: { state: "not-downloaded", line: "not downloaded: run the install" },
    models: [],
  },
]

/** The sources behind them: the agent's own carries the verbs the page's lower blocks are drawn from. */
export const MOCK_PROVIDER_SOURCES: ProviderSourceInfo[] = [
  { id: "engine", providers: ["openrouter", "gemini"], verbs: [] },
  { id: "claude", providers: ["claude"], verbs: [] },
  { id: "acp", providers: ["omp"], verbs: ["scan", "registry", "restart", "checkUpdate"] },
]

/** What the agent source found on this computer: one it has added, one nobody added yet (§3). */
export const MOCK_FOUND_PROVIDERS: FoundProvider[] = [
  {
    id: "omp",
    name: "OhMyPi",
    line: "ACP agent · /Users/you/.omp/plugins/node_modules/.bin/omp acp",
  },
  {
    id: "hermes",
    name: "Hermes",
    line: "ACP agent · /Users/you/.local/bin/hermes acp",
  },
]

/** The registry the agent source installs from (§3). */
export const MOCK_REGISTRY_ENTRIES: RegistryEntry[] = [
  {
    id: "omp",
    source: "acp",
    name: "OhMyPi",
    description: "A coding agent with plugins, sessions and its own tool set.",
  },
  {
    id: "hermes",
    source: "acp",
    name: "Hermes",
    description: "A small agent that answers from the files it is pointed at.",
  },
]

/** The agent the dialog wrote last, as the sample settings document carries it (§3). */
export const MOCK_CUSTOM_AGENTS: CustomAgent[] = [
  {
    id: "omp",
    name: "OhMyPi",
    command: "/Users/you/.omp/plugins/node_modules/.bin/omp",
    args: ["acp"],
    env: {},
  },
]

/** The settings document the mock answers with, once its page asks (§11). */
export const MOCK_SETTINGS: Settings = {
  providers: {
    claude: { hiddenModels: ["claude-opus-5-5"], env: { ANTHROPIC_LOG: "warn" }, enabled: true, config: {} },
    omp: { hiddenModels: [], env: {}, enabled: true, config: {} },
  },
  defaultModel: { provider: "claude", model: "claude-haiku-5-5", thinking: "high" },
  capabilityDefaults: {},
  mcp: { servers: {} },
  saveFolders: {},
  definitionFolders: [],
  customAgents: MOCK_CUSTOM_AGENTS,
  localDetection: true,
}

/**
 * A catalog the marketplace screen can list without a source (§9). It is the
 * demo's own shelf: two kinds, the tiers the contract knows, and nothing that
 * pretends an install happened.
 */
export const MOCK_MARKET_ENTRIES: MarketEntry[] = [
  {
    id: "research-desk",
    kind: "duck",
    name: "Research Desk",
    tagline: "Reads the sources, keeps the notes.",
    description:
      "A duck that reads what you point it at and writes one page of findings, with every claim tied to the file it came from.",
    author: "duck-labs",
    license: "MIT",
    tags: ["research", "notes"],
    source: { git: "github.com/duck-labs/market", ref: "4f1c9a2", path: "ducks/research-desk" },
    tier: "featured",
    featured: {
      rank: 0,
      blurb: "One page of findings, each claim tied to a file.",
      preview: { source: "image", path: "preview/research-desk.png", caption: "a morning brief" },
    },
  },
  {
    id: "launch-coordinator",
    kind: "duck",
    name: "Launch Coordinator",
    tagline: "Turns merged work into release notes.",
    description:
      "Watches what landed and drafts the release note before anyone asks, naming every change and who it was for.",
    author: "openbot",
    license: "Apache-2.0",
    tags: ["release", "notes"],
    source: { git: "github.com/openbot/ducks", ref: "9b2e7d1", path: "launch-coordinator" },
    tier: "featured",
    featured: {
      rank: 1,
      blurb: "Release notes from merged work, written before the ask.",
      preview: { source: "page", path: "preview/launch.html" },
    },
  },
  {
    id: "scope-writer",
    kind: "duck",
    name: "Scope Writer",
    tagline: "A dated scope, in and out.",
    description:
      "Writes the scope a project starts with: what is in, what is out, and the date the two were agreed.",
    author: "openbot",
    license: "Apache-2.0",
    tags: ["planning", "scope"],
    source: { git: "github.com/openbot/ducks", ref: "9b2e7d1", path: "scope-writer" },
    tier: "featured",
    featured: {
      rank: 2,
      blurb: "A dated scope with what is in, what is out, and why.",
      preview: { source: "page", path: "preview/scope.html" },
    },
  },
  {
    id: "release-notes",
    kind: "duck",
    name: "Release Notes",
    tagline: "Groups a changelog for the people who read it.",
    description: "Rewrites a raw changelog into sections a reader can scan, without dropping a fix.",
    author: "duck-labs",
    license: "MIT",
    tags: ["release"],
    source: { git: "github.com/duck-labs/market", ref: "4f1c9a2", path: "ducks/release-notes" },
    tier: "verified",
  },
  {
    id: "support-triage",
    kind: "duck",
    name: "Support Triage",
    tagline: "Sorts a queue before anyone opens it.",
    description: "Reads an inbox and puts each message where it belongs, with the reason it went there.",
    author: "marta",
    license: "MIT",
    tags: ["support", "inbox"],
    source: { git: "github.com/marta/ducks", ref: "1c4f08b", path: "support-triage" },
    tier: "community",
  },
  {
    id: "voice-edit",
    kind: "skill",
    name: "Voice Edit",
    tagline: "Edits a draft so it sounds human.",
    description:
      "Teaches a duck to tighten a draft without flattening it: the same argument, the writer's own register.",
    author: "duck-labs",
    license: "MIT",
    tags: ["writing", "editing"],
    source: { git: "github.com/duck-labs/market", ref: "4f1c9a2", path: "skills/voice-edit" },
    tier: "featured",
    featured: {
      rank: 0,
      blurb: "The same argument, kept in the writer's register.",
      preview: { source: "page", path: "preview/voice-edit.html" },
    },
  },
  {
    id: "content-brief",
    kind: "skill",
    name: "Search Content Brief",
    tagline: "A brief built from what people search.",
    description: "Reads queries and turns them into an outline with the questions each section answers.",
    author: "openbot",
    license: "Apache-2.0",
    tags: ["writing", "search"],
    source: { git: "github.com/openbot/skills", ref: "3a77e50", path: "content-brief" },
    tier: "community",
  },
  {
    id: "launch-notes",
    kind: "skill",
    name: "Launch Notes",
    tagline: "Release notes from merged work.",
    description: "Groups merged changes by who they serve and writes the note a reader can scan.",
    author: "openbot",
    license: "Apache-2.0",
    tags: ["release", "writing"],
    source: { git: "github.com/openbot/skills", ref: "3a77e50", path: "launch-notes" },
    tier: "community",
  },
  {
    id: "outreach-draft",
    kind: "skill",
    name: "Outreach Draft",
    tagline: "A first message built from what the person did.",
    description: "Drafts a first business message that names the recipient's own work instead of flattering them.",
    author: "marta",
    license: "MIT",
    tags: ["writing", "sales"],
    source: { git: "github.com/marta/skills", ref: "0d18c93", path: "outreach-draft" },
    tier: "community",
  },
  {
    id: "support-reply",
    kind: "skill",
    name: "Support Reply",
    tagline: "Answers a support mail in one read.",
    description: "Teaches a duck the three-part support answer: what happened, what you did, what they do next.",
    author: "duck-labs",
    license: "MIT",
    tags: ["support", "writing"],
    source: { git: "github.com/duck-labs/market", ref: "4f1c9a2", path: "skills/support-reply" },
    tier: "verified",
  },
]

/**
 * The document a look at a sample row shows (§9). No core is behind this page, so the row supplies
 * the duck's identity and the fixture's own documentation duck lends the shape around it.
 */
export function mockDuckSpec(entry: MarketEntry): DuckSpec {
  return {
    ...DOCS_DUCK,
    id: entry.id,
    name: entry.name,
    title: entry.tagline,
    description: entry.description,
    origin: "installed",
    instructions: `You are ${entry.name}. ${entry.description}\n\n${DOCS_DUCK.instructions}`,
  }
}
