/* Static content for the duck inbox mock. Everything here is lifted from
 * .agents/plans/duck-inbox/mock.html and rewritten for a terminal surface. */

export type TabId = "chat" | "canvas" | "files" | "explain" | "page";
export type DiffKind = "hunk" | "ctx" | "add" | "del";
export type DiffRow = [DiffKind, string];

export interface Ref {
	kind: "file" | "agent";
	id: string;
}

export interface HiddenBody {
	p?: string;
	quote?: string;
	figcap?: string;
	code?: { k: string; lines: string[] };
	table?: { cols: string[]; rows: string[][] };
	fine?: string;
}

export interface HiddenBlock {
	title: string;
	promise: string;
	body: HiddenBody;
}

export interface Block {
	kind: string;
	label: string;
	note?: string;
	cap?: string;
	title?: string;
	text?: string;
	kicker?: string;
	dur?: string;
	meta?: string;
	pct?: number;
	i?: number;
	n?: number;
	foot?: string;
	items?: Array<string | { v: string; k: string } | { t: string; d: string }>;
	cols?: string[];
	rows?: string[][];
	lines?: string[];
	nodes?: string[];
	metaLine?: string;
}

export interface Source {
	domain: string;
	path: string;
	url: string;
	head: string;
	quote: string;
	code: string[];
}

export interface Reply {
	who: string;
	text: string;
	when: string;
}

export interface Message {
	kind: "system" | "you" | "edit" | "agent";
	agent?: string;
	when?: string;
	text?: string;
	file?: string;
	stat?: string;
	title?: string;
	blurb?: string;
	diff?: DiffRow[];
	variants?: Array<[string, string]>;
	foot?: string;
	refs?: Ref[];
	/** The thread's own figures are drawn in ASCII; this names the one to draw. */
	figure?: "shelf" | "loop";
	figcap?: string;
	replies?: Reply[];
	hidden?: HiddenBlock;
	cmd?: { cmd: string; label: string; tab: TabId };
	blocks?: Block[];
	source?: Source;
}

export interface CanvasComp {
	id: string;
	since: number;
	kind: "principle" | "figure" | "code" | "hidden";
	kicker: string;
	line?: string;
	title?: string;
	cap?: string;
	lines?: string[];
	figcap?: string;
	body?: HiddenBody;
}

export interface CanvasData {
	title: string;
	deck: string;
	from: string;
	times: string[];
	comps: CanvasComp[];
}

export type ExplainBlock =
	| { kind: "h3"; text: string }
	| { kind: "p"; text: string }
	| { kind: "ul"; items: string[] }
	| { kind: "note"; text: string };

export interface ExplainData {
	title: string;
	lede: string;
	body: ExplainBlock[];
}

export interface Chat {
	id: string;
	tag: string;
	tagline: string;
	preview: string;
	unread: boolean;
	watched: string[];
	msgs: Message[];
	canvas: CanvasData;
	explain: ExplainData;
}

export interface RepoMeta {
	dir: string;
	when: string;
}

export const REPO: Record<string, RepoMeta> = {
	"main.go": { dir: "./", when: "edited 2m ago" },
	"notes/loop.md": { dir: "notes/", when: "edited 41m ago" },
	"util/pick.go": { dir: "util/", when: "edited 1h ago" },
	"review/limits_test.go": { dir: "review/", when: "edited 3m ago" },
	"cmd/duck/stdin.go": { dir: "cmd/duck/", when: "edited 12m ago" },
	"cmd/duck/main.go": { dir: "cmd/duck/", when: "edited 26m ago" },
	"cmd/duck/catalog.go": { dir: "cmd/duck/", when: "edited 1m ago" },
	"docs/catalog.md": { dir: "docs/", when: "edited just now" },
	"main_test.go": { dir: "./", when: "edited 9m ago" },
	"internal/queue/queue.go": { dir: "internal/queue/", when: "edited 5h ago" },
	"docs/why-pages.md": { dir: "docs/", when: "edited 1d ago" },
	"notes/edges.md": { dir: "notes/", when: "edited 2d ago" },
};

/* ------------------------------------------------------------------ */
/* #one-pass                                                           */
/* ------------------------------------------------------------------ */

const onePassMessages: Message[] = [
	{
		kind: "system",
		text: "7 system ducks in #one-pass — pair programmer, syntax helper, canvas, explainer, file watcher, docs, html · installed: data structure",
	},
	{
		kind: "edit",
		agent: "duck",
		when: "09:12",
		file: "main.go",
		stat: "+5 −1",
		title: "One pass, both hands",
		blurb:
			"A single walk that hands you the position and the value together. Reaching back with items[i] reads the same fact a second time.",
		diff: [
			["hunk", "@@ -1,4 +1,9 @@"],
			["ctx", " func TwoNumberSum(array []int, target int) []int {"],
			["del", "-\t// Write your code here."],
			["add", "+\tfor i, v := range array {"],
			["add", "+\t\t_ = i"],
			["add", "+\t\t_ = v"],
			["add", "+\t}"],
			["ctx", " \treturn nil"],
			["ctx", " }"],
		],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:13",
		text:
			"range doesn't give you one thing. It gives you two, in order: where you are, then what's there. Declare only the hand you use.",
		variants: [
			["for i := range items", "position only; reach back with items[i] when you must write"],
			["for _, v := range items", "value only; the blank throws the position away"],
			["for range items", "count only, legal, occasionally what you want"],
		],
		foot: "The blank is a promise. Don't write it and then reach back anyway.",
	},
	{
		kind: "you",
		when: "09:17",
		text: "this is the loop I meant. keeping the value around so I don't index back in.",
		refs: [
			{ kind: "file", id: "main.go" },
			{ kind: "agent", id: "syntax" },
		],
	},
	{
		kind: "agent",
		agent: "structures",
		when: "09:19",
		text:
			"Touching each item once is the easy part. The question is what you carry between steps: nothing, one value, or a shelf. Each costs something different.",
		figure: "shelf",
		figcap: "FIG. 1  FOUR ITEMS, TWO LANES, ONE READ PER STEP",
		replies: [
			{ who: "structures", text: "Nothing, one value, or a shelf. The shelf is the only one that survives the step.", when: "09:20" },
			{ who: "you", text: "so the diagram is the argument, the code is just the spelling.", when: "09:21" },
		],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:20",
		hidden: {
			title: "the loop's two lanes",
			promise: "one idea, drawn once — open when the next diff lands",
			body: {
				p:
					"A walk gives you a position and the thing at that position on the same step. The position is how you write back; the thing is how you decide. Keeping both is free.",
				figcap: "four items, two lanes, one read per step",
				code: {
					k: "the shape, in go — names left out",
					lines: [
						"for i, v := range items {",
						"    if v == want { return i }  // the thing decides",
						"    _ = i                       // the position writes",
						"}",
					],
				},
				quote: "One walk, both hands. The second lane is not a second pass.",
			},
		},
	},
	{
		kind: "edit",
		agent: "duck",
		when: "09:21",
		file: "main.go",
		stat: "+4 −1",
		title: "Guard the walk first",
		blurb:
			"Two items or fewer and there is nothing to pair. Return at the door instead of after the loop.",
		diff: [
			["hunk", "@@ -1,3 +1,7 @@"],
			["ctx", " func TwoNumberSum(array []int, target int) []int {"],
			["add", "+\tif len(array) < 2 {"],
			["add", "+\t\treturn nil"],
			["add", "+\t}"],
			["ctx", " \tfor i, v := range array {"],
			["ctx", " \t\t_ = i"],
		],
	},
	{
		kind: "agent",
		agent: "watch",
		when: "09:26",
		text:
			"The room reads two files right now. Open the list, switch one off, or add another by name — this line keeps up.",
		cmd: { cmd: "/files", label: "watching 2", tab: "files" },
	},
];

const onePassCanvas: CanvasData = {
	title: "Walk it once, with both hands.",
	deck:
		"The loop hands you the position and the value on the same step. Below: the idea, the shape, the code, and what the alternative quietly costs.",
	from: "from syntax · structures",
	times: ["09:10", "09:20", "09:26"],
	comps: [
		{
			id: "principle",
			since: 1,
			kind: "principle",
			kicker: "the idea",
			line: "One pass. Both hands.",
			cap:
				"range hands you the position and the value on the same step. Reaching back with items[i] is the same fact, read twice.",
		},
		{
			id: "fig-loop",
			since: 2,
			kind: "figure",
			kicker: "the shape",
			title: "Two lanes, walked together",
			figcap: "four items, two lanes, one read per step",
		},
		{
			id: "code-loop",
			since: 3,
			kind: "code",
			kicker: "in go",
			title: "The loop you'll type",
			lines: [
				"for i, v := range items {",
				"    // i — where you are",
				"    // v — a copy of what's there",
				"}",
			],
			cap: "If you only need one hand, say so with a blank. The blank is a promise, not a shortcut.",
		},
		{
			id: "hid-cost",
			since: 3,
			kind: "hidden",
			kicker: "hidden",
			title: "What asking twice actually costs",
			body: {
				p:
					"The second pass is not a second loop. It is a second read of the same memory: cheap, but not free, and every later line then asks which version of the value it is holding.",
				table: {
					cols: ["", "ask twice", "carry both"],
					rows: [
						["passes over items", "2", "1"],
						["reads per item", "2", "1"],
						["extra memory", "none", "none"],
						["index bugs", "possible", "out of reach"],
					],
				},
				fine: "The loop is not the expensive part. The reaching back is.",
			},
		},
	],
};

const onePassExplain: ExplainData = {
	title: "The walk, in plain words.",
	lede:
		"One pass over the list gives you a position and the value together. Everything else on this page follows from that.",
	body: [
		{ kind: "h3", text: "What one pass buys you" },
		{
			kind: "p",
			text:
				"A range loop hands both lanes on the same step. Nothing has to be looked up again, and nothing has to be tracked in a flag.",
		},
		{
			kind: "ul",
			items: [
				"position — where you are.",
				"value — what's there, copied for this step.",
				"condition — whether it is the thing you came for.",
			],
		},
		{ kind: "h3", text: "Where a second pass hides" },
		{
			kind: "p",
			text:
				"It hides in a comparison you run twice, in a guard written after the loop instead of before, and in a shelf you fill and then read.",
		},
		{
			kind: "note",
			text: "If you need only one hand, say so with a blank. The blank is a promise, not a shortcut.",
		},
	],
};

/* ------------------------------------------------------------------ */
/* the other four rooms                                                 */
/* ------------------------------------------------------------------ */

const shelfMessages: Message[] = [
	{
		kind: "edit",
		agent: "duck",
		when: "09:14",
		file: "util/pick.go",
		stat: "+3 −2",
		title: "Check before you reach",
		blurb:
			"Empty input is not a smaller problem, it's a different one. Answer it before the walk starts.",
		diff: [
			["hunk", "@@ -1,5 +1,6 @@"],
			["ctx", " func Pick(items []int) int {"],
			["del", "-\t// Write your code here."],
			["del", "-\treturn -1"],
			["add", "+\tif len(items) == 0 {"],
			["add", "+\t\treturn -1"],
			["add", "+\t}"],
			["add", "+\treturn items[0]"],
			["ctx", " }"],
		],
	},
	{
		kind: "agent",
		agent: "structures",
		when: "09:16",
		text:
			"Every value you have already met is a question you can answer without walking again. Keep a shelf and the second question is one step, not a second pass.",
	},
	{
		kind: "you",
		when: "09:18",
		text: "so it's one extra thing to carry, and one whole pass saved.",
		refs: [
			{ kind: "file", id: "util/pick.go" },
			{ kind: "agent", id: "structures" },
		],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:19",
		text:
			"continue is the smallest skip: this row is done, next. No flag, no nesting, no second condition to keep in sync.",
	},
];

const guardMessages: Message[] = [
	{
		kind: "edit",
		agent: "duck",
		when: "09:18",
		file: "review/limits_test.go",
		stat: "+4 −1",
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
			["ctx", " }"],
		],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:20",
		text:
			"len(items) < 2 covers the empty slice and the single item in one test. Spelling them out separately is allowed, just noisier.",
		variants: [
			["len(items) == 0", "empty only; one item still falls through"],
			["len(items) < 2", "empty and single, one line"],
			["len(items) <= 1", "same thing, one character louder"],
		],
		foot: "Write the case you mean, not the case you remember.",
	},
	{
		kind: "you",
		when: "09:22",
		text: "the test that broke was the single-item case, not the empty one.",
		refs: [{ kind: "file", id: "review/limits_test.go" }],
	},
	{
		kind: "agent",
		agent: "structures",
		when: "09:24",
		text:
			"Guards are cheapest at the door. Once the walk starts, every branch inside costs a read of the same slice.",
	},
];

const readingMessages: Message[] = [
	{
		kind: "edit",
		agent: "duck",
		when: "09:22",
		file: "cmd/duck/stdin.go",
		stat: "+6 −2",
		title: "Read the line, don't swallow it",
		blurb:
			"A line reader keeps a buffer between the pipe and you. One ask, one line; the tail stays behind.",
		diff: [
			["hunk", "@@ -1,5 +1,9 @@"],
			["ctx", " func NextLine() string {"],
			["del", "-\t// Write your code here."],
			["del", '-\treturn ""'],
			["add", "+\tsc := bufio.NewScanner(os.Stdin)"],
			["add", "+\tif !sc.Scan() {"],
			["add", '+\t\treturn ""'],
			["add", "+\t}"],
			["add", "+\treturn sc.Text()"],
			["ctx", " }"],
		],
	},
	{
		kind: "agent",
		agent: "structures",
		when: "09:24",
		text:
			"A line reader keeps a buffer between you and the pipe. Ask once, get one line; ask again, get the next. That buffer is why a long line doesn't have to fit in one read.",
	},
	{
		kind: "you",
		when: "09:26",
		text: "and the error from Scan is separate from 'no more lines'.",
		refs: [{ kind: "file", id: "cmd/duck/stdin.go" }],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:27",
		text:
			"Scan returns a bool. When it's false, the reason lives in Err(): the end of the stream and a dead pipe look the same until you ask.",
	},
];

const catalogMessages: Message[] = [
	{
		kind: "system",
		text:
			"Messages catalog · every block a duck can send, rendered once in this thread. Hover the small i on a block for its Vercel JSON.",
	},
	{
		kind: "you",
		when: "09:40",
		text: "put every kind of message in one thread, so the whole vocabulary sits in one place.",
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:41",
		text:
			"A plain paragraph is still a block. It just does not need a name: text carries the claim and nothing else.",
		foot: "everything below is the same message row; only what sits inside it changes.",
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:42",
		text:
			"A block is content, not a message type. A message can be nothing but the block — most of this thread is exactly that — or the block under one line of text, or two blocks together. The row, the header, the pin and the thread action are shared; what sits inside is whatever the duck sent.",
		foot: "bare blocks below · text + one at 09:46, 09:50 and 09:52 · two alone at 09:51 · text + two at 09:54.",
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:43",
		blocks: [
			{
				kind: "summary",
				label: "summary",
				note: "text + bullets",
				title: "Before you write the loop",
				cap: "three at most; a fourth means it is a table.",
				items: [
					"Run the guard before the walk.",
					"Ask once per item — the shelf remembers.",
					"Only then reach back for the index.",
				],
			},
		],
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:44",
		blocks: [
			{
				kind: "video",
				label: "video",
				note: "poster + duration",
				title: "Walking the shelf, once",
				dur: "3:12",
				cap: "a clip is a link, a poster, and one line of why.",
				metaLine: "vimeo · a still frame, one line under it",
			},
		],
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:45",
		blocks: [
			{
				kind: "deck",
				label: "deck",
				note: "one question per card",
				title: "The 0–80 rule",
				meta: "1 of 4 questions",
				pct: 26,
				cap: "answers advance the same deck, never a new thread.",
				lines: ["What is the smallest input you can test?", "chips: smallest input · calculator open"],
			},
		],
	},
	{
		kind: "agent",
		agent: "canvas",
		when: "09:46",
		text: "Image. Inline SVG here, so the page stays one file and the figure stays sharp.",
		blocks: [
			{
				kind: "image",
				label: "image",
				note: "inline svg",
				title: "text, figure, code — one page",
				cap: "one figure, drawn once — no external host.",
				lines: ["┌─────────────────────────┐", "│  text                   │", "│  figure                 │", "│  code                   │", "└─────────────────────────┘"],
			},
		],
	},
	{
		kind: "agent",
		agent: "structures",
		when: "09:47",
		blocks: [
			{
				kind: "table",
				label: "table",
				note: "three columns, at most",
				cols: ["form", "gives", "use when"],
				rows: [
					["for i := range items", "position only", "you must write back"],
					["for _, v := range items", "value only", "the blank is a promise"],
					["for range items", "count only", "the number is the point"],
				],
				cap: "a table is a decision, not a dump.",
			},
		],
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:48",
		blocks: [
			{
				kind: "stats",
				label: "stats",
				note: "three numbers, one row",
				items: [
					{ v: "1", k: "read per item" },
					{ v: "none", k: "extra memory" },
					{ v: "4", k: "lines added" },
				],
				cap: "if it needs a paragraph, it is not a stat.",
			},
		],
	},
	{
		kind: "agent",
		agent: "canvas",
		when: "09:49",
		blocks: [
			{
				kind: "diagram",
				label: "diagram",
				note: "nodes + arrows",
				nodes: ["one item", "seen before?", "skip", "shelve"],
				cap: "one question, two outcomes, no loop back.",
			},
		],
	},
	{
		kind: "agent",
		agent: "canvas",
		when: "09:50",
		text: "Mermaid, when the source should travel with the picture.",
		blocks: [
			{
				kind: "mermaid",
				label: "mermaid",
				note: "rendered · source kept",
				cap: "the block renders; the source rides along in the part.",
				lines: [
					"flowchart TD",
					"  A[take one item] --> B{seen?}",
					"  B -- yes --> C[skip this item]",
					"  B -- no --> D[put it on the shelf]",
					"  D -. next .-> A",
				],
			},
		],
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:51",
		blocks: [
			{
				kind: "grid",
				label: "grid",
				note: "two up",
				items: [
					{ t: "walk once", d: "both hands on the same step" },
					{ t: "walk twice", d: "a second pass for the same answer" },
				],
				cap: "equal weight; the eye compares without a table.",
			},
			{
				kind: "grid",
				label: "four-up",
				note: "four across",
				items: [
					{ t: "empty", d: "guard" },
					{ t: "single", d: "guard" },
					{ t: "seen", d: "skip" },
					{ t: "new", d: "shelve" },
				],
				cap: "four is the ceiling; five is a grid.",
			},
		],
	},
	{
		kind: "agent",
		agent: "explainer",
		when: "09:52",
		text: "Slides, when the order matters more than the detail.",
		blocks: [
			{
				kind: "slides",
				label: "slides",
				note: "one card, one step",
				kicker: "walkthrough · the shelf",
				title: "Decide once per item. Keep the answer.",
				i: 3,
				n: 5,
				foot: "next: where it goes",
				cap: "the deck is the message; the thread stays one line.",
			},
		],
	},
	{
		kind: "agent",
		agent: "syntax",
		when: "09:54",
		text: "Code, formatted as code — and the warning that belongs beside it. Text plus two elements, one message.",
		blocks: [
			{
				kind: "code",
				label: "code",
				note: "numbered, annotated by the sentence",
				title: "catalog/blocks.go · go · 6 lines",
				lines: [
					"for i, v := range items {",
					"    // i is the index, v is a copy of items[i]",
					"}",
				],
				cap: "the code is the object; the prose is the margin note.",
			},
			{
				kind: "warning",
				label: "warning",
				note: "one line of caution",
				title: "The blank is a promise.",
				text:
					"Write the underscore only when you truly do not need the position — and never reach back for it anyway.",
				cap: "warnings name the trap, not the fear.",
			},
		],
	},
	{
		kind: "edit",
		agent: "duck",
		when: "09:55",
		file: "cmd/duck/catalog.go",
		stat: "+6 −1",
		title: "Teach the catalog one block at a time",
		blurb:
			"The renderer grows by one case per block. No block gets special treatment at the message level: the row, the header and the hidden strip stay shared.",
		diff: [
			["hunk", "@@ -1,4 +1,9 @@"],
			["ctx", " func renderBlock(b Block) string {"],
			["del", "-\t// Write your code here."],
			["add", "+\tswitch b.Kind {"],
			["add", '+\tcase "summary": return renderSummary(b)'],
			["add", '+\tcase "video": return renderVideo(b)'],
			["add", "+\tdefault: return renderFallback(b)"],
			["add", "+\t}"],
			["ctx", " }"],
		],
	},
	{
		kind: "agent",
		agent: "docs",
		when: "09:55",
		text:
			"The spec answers this in one paragraph, so I quoted it instead of linking and hoping. The URL stays under it as the source.",
		source: {
			domain: "go.dev",
			path: "ref/spec · For statements",
			url: "https://go.dev/ref/spec#For_statements",
			head: "Range clause",
			quote:
				"For an array, pointer to array, or slice a, the range expression is evaluated once before beginning the loop, with one exception: if at most one iteration variable is present and len(a) is constant, the range expression is not evaluated.",
			code: ["for i, v := range items {", "    // i is the index, v is a copy of items[i]", "}"],
		},
	},
	{
		kind: "you",
		when: "09:56",
		text: "and this one carries a file, so we can see the attach chip without @ in the text.",
		refs: [{ kind: "file", id: "docs/catalog.md" }],
	},
	{
		kind: "agent",
		agent: "duck",
		when: "09:57",
		hidden: {
			title: "any message can hide",
			promise: "one note, folded until you open it",
			body: {
				p:
					"Hidden is not a message type. It is a wrapper: any block above can arrive folded — the diff, the table, the mermaid, the warning — and keep its duck, its header and its one line of why.",
				fine: "The strip is the whole message until you open it.",
			},
		},
	},
	{
		kind: "agent",
		agent: "canvas",
		when: "09:58",
		hidden: {
			title: "the same flowchart, hidden",
			promise: "a diagram that waits for you to open it",
			body: {
				p:
					"The block is unchanged underneath. Opening the strip puts the figure back on the page; closing it returns the same figure to one folded line.",
				figcap: "the mermaid block from above, folded instead of deleted",
			},
		},
	},
];

const shelfCanvas: CanvasData = {
	title: "A shelf that answers in one step.",
	deck:
		"You keep asking whether a value was already seen. The second pass answers it the expensive way; a shelf answers it while you walk.",
	from: "from structures · syntax",
	times: ["09:14", "09:25", "09:31"],
	comps: [
		{
			id: "principle",
			since: 1,
			kind: "principle",
			kicker: "the idea",
			line: "Put it down. Look once.",
			cap:
				"The shelf is written while you walk. Every later question is one step, not another pass.",
		},
		{
			id: "fig-shelf",
			since: 2,
			kind: "figure",
			kicker: "the shape",
			title: "Four slots, two collisions",
			figcap: "one value in, one drawer out — the same drawer answers every time",
		},
		{
			id: "code-shelf",
			since: 3,
			kind: "code",
			kicker: "in go",
			title: "One walk writes the shelf",
			lines: [
				"for _, v := range items {",
				"    if asked(v) { continue }  // already on the shelf",
				"    keep(v)                   // leave it there",
				"}",
			],
			cap:
				"The names are stand-ins; the shape is the point. One walk writes the shelf, the same walk reads it.",
		},
		{
			id: "hid-shelf",
			since: 3,
			kind: "hidden",
			kicker: "hidden",
			title: "Where the shelf gets expensive",
			body: {
				p:
					"A shelf costs memory that grows with what you have seen, and every probe pays a small fixed cost. It stops being a win the moment you rebuild it inside the loop.",
				fine: "Rebuilding it per step turns one pass into many.",
			},
		},
	],
};

const guardCanvas: CanvasData = {
	title: "Stop before you walk.",
	deck:
		"A guard names the case you cannot serve and leaves early, so the walk below never has to ask again.",
	from: "from syntax · structures",
	times: ["09:18", "09:33", "09:38"],
	comps: [
		{
			id: "principle",
			since: 1,
			kind: "principle",
			kicker: "the idea",
			line: "Stop at the door.",
			cap: "A guard names the case you cannot serve and leaves early. The loop below never has to ask again.",
		},
		{
			id: "fig-edges",
			since: 2,
			kind: "figure",
			kicker: "the shape",
			title: "One question before the walk",
			figcap: "one question before the walk — empty and single leave together",
		},
		{
			id: "code-edge",
			since: 3,
			kind: "code",
			kicker: "in go",
			title: "Guard, then walk",
			lines: ["if len(items) < 2 {", "    return nil", "}", "for i, v := range items { ... }"],
			cap: "The guard names both cases in one test, and the walk starts knowing it has work.",
		},
		{
			id: "hid-edge",
			since: 3,
			kind: "hidden",
			kicker: "hidden",
			title: "The cases people forget",
			body: {
				p:
					"The naive loop treats the empty slice and the single item differently, and only one of those is lucky. A guard writes the same answer for both.",
				fine: "A guard is documentation the compiler can keep honest.",
			},
		},
	],
};

const readingCanvas: CanvasData = {
	title: "Read the line without swallowing it.",
	deck:
		"Ask once, get one line. Ask again, get the next. The buffer holds the unfinished tail so you never have to.",
	from: "from structures · syntax",
	times: ["09:22", "09:40", "09:46"],
	comps: [
		{
			id: "principle",
			since: 1,
			kind: "principle",
			kicker: "the idea",
			line: "One line at a time.",
			cap:
				"Ask once, get one line. Ask again, get the next. The buffer holds the unfinished tail so you never have to.",
		},
		{
			id: "fig-stream",
			since: 2,
			kind: "figure",
			kicker: "the shape",
			title: "The buffer in the middle",
			figcap: "the buffer holds the tail until a line completes",
		},
		{
			id: "code-stream",
			since: 3,
			kind: "code",
			kicker: "in go",
			title: "Read, then ask why it stopped",
			lines: [
				"sc := bufio.NewScanner(os.Stdin)",
				"for sc.Scan() {",
				"    handle(sc.Text())",
				"}",
				"if err := sc.Err(); err != nil { ... }",
			],
			cap: "The loop ends for two reasons; only one of them is an error.",
		},
		{
			id: "hid-stream",
			since: 3,
			kind: "hidden",
			kicker: "hidden",
			title: "When Scan says no",
			body: {
				p:
					"Scan returns a bool. When it is false the reason lives in Err(): the end of the stream and a dead pipe look the same until you ask.",
				table: {
					cols: ["situation", "Scan", "afterwards"],
					rows: [
						["clean end of input", "false", "Err() is nil"],
						["a very long line", "true, once complete", "buffer grew to hold it"],
						["a dead pipe", "false", "Err() is set"],
					],
				},
				fine: "False is not an error. Ask Err() before you report one.",
			},
		},
	],
};

const catalogCanvas: CanvasData = {
	title: "One block per message.",
	deck:
		"A block is text plus the one thing text cannot carry: a figure, a number, a warning, a diff.",
	from: "from duck · canvas",
	times: ["09:40"],
	comps: [
		{
			id: "principle",
			since: 1,
			kind: "principle",
			kicker: "the rule",
			line: "One block per message.",
			cap: "A block is text plus the one thing text cannot carry: a figure, a number, a warning, a diff.",
		},
		{
			id: "code-kinds",
			since: 1,
			kind: "code",
			kicker: "the vocabulary",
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
				"data-code",
			],
			cap: "Each one renders inside the same card, under the same header. Hidden wraps any of them.",
		},
	],
};

const shelfExplain: ExplainData = {
	title: "A shelf that answers in one step.",
	lede:
		"You keep asking whether a value was already seen. The second pass answers it the expensive way; a shelf answers it while you walk.",
	body: [
		{ kind: "p", text: "The shelf is written while you walk, so every later question is one lookup instead of one more pass." },
		{ kind: "ul", items: ["Put it down once.", "Ask the shelf before the pipe.", "Never rebuild it inside the loop."] },
		{ kind: "note", text: "A shelf costs memory, not time. That is the trade, and it is the whole trade." },
	],
};

const guardExplain: ExplainData = {
	title: "Stop before you walk.",
	lede: "A guard names the case you cannot serve and leaves early, so the loop below never has to ask again.",
	body: [
		{ kind: "p", text: "A guard is documentation the compiler keeps honest: one test, one early return, one shape for the loop below." },
		{ kind: "ul", items: ["Empty input is not a smaller problem.", "A single item pairs with nothing.", "Write the case you mean, not the case you remember."] },
		{ kind: "note", text: "Guards are cheapest at the door. Inside the loop, every branch costs another read." },
	],
};

const readingExplain: ExplainData = {
	title: "Read the line without swallowing it.",
	lede: "Ask once, get one line. Ask again, get the next. The buffer holds the unfinished tail so you never have to.",
	body: [
		{ kind: "p", text: "A line reader keeps a buffer between you and the pipe. A long line does not have to fit in one read." },
		{ kind: "ul", items: ["Scan returns a bool.", "Err() carries the reason.", "False is not an error by itself."] },
		{ kind: "note", text: "The loop ends for two reasons; only one of them is an error." },
	],
};

const catalogExplain: ExplainData = {
	title: "One block per message.",
	lede: "A block is text plus the one thing text cannot carry: a figure, a number, a warning, a diff.",
	body: [
		{ kind: "p", text: "Every block shares the same message row, header, pin and hidden strip. Only what sits inside changes." },
		{ kind: "ul", items: ["summary · video · deck", "image · stats · diagram · mermaid", "grid · table · slides · warning · code"] },
		{ kind: "note", text: "Hidden wraps any block; it never redefines the message." },
	],
};

export const CHATS: Chat[] = [
	{
		id: "one-pass",
		tag: "walk it once",
		tagline: "both hands, one walk",
		preview: "File Watcher Duck · The room reads two files right now. Open the list, s",
		unread: true,
		watched: ["main.go", "notes/loop.md"],
		msgs: onePassMessages,
		canvas: onePassCanvas,
		explain: onePassExplain,
	},
	{
		id: "the-shelf",
		tag: "keep what you saw",
		tagline: "put it down, look once",
		preview: "Syntax Helper Duck · continue is the smallest skip: this row is done, nex",
		unread: false,
		watched: ["util/pick.go", "main.go"],
		msgs: shelfMessages,
		canvas: shelfCanvas,
		explain: shelfExplain,
	},
	{
		id: "guard-clauses",
		tag: "stop before you walk",
		tagline: "one question, at the door",
		preview: "Data Structure Duck · Guards are cheapest at the door. Once the walk start",
		unread: false,
		watched: ["review/limits_test.go", "main_test.go"],
		msgs: guardMessages,
		canvas: guardCanvas,
		explain: guardExplain,
	},
	{
		id: "reading-lines",
		tag: "stdin, without surprises",
		tagline: "one line at a time",
		preview: "Syntax Helper Duck · Scan returns a bool. When it's false, the reason liv",
		unread: true,
		watched: ["cmd/duck/stdin.go", "cmd/duck/main.go"],
		msgs: readingMessages,
		canvas: readingCanvas,
		explain: readingExplain,
	},
	{
		id: "messages-catalog",
		tag: "every block, once",
		tagline: "the vocabulary, rendered",
		preview: "you · and this one carries a file, so we can see the attac",
		unread: true,
		watched: ["docs/catalog.md"],
		msgs: catalogMessages,
		canvas: catalogCanvas,
		explain: catalogExplain,
	},
];

export const findChat = (id: string): Chat => CHATS.find((c) => c.id === id) ?? CHATS[0]!;

export interface PageData {
	title: string;
	deck: string;
	frameUrl: string;
	version: string;
	eyebrow: string;
	h: string;
	lede: string;
	method: string;
	path: string;
	stable: string;
	params: { cols: string[]; rows: string[][] };
	response: string[];
	hint: string;
	rate: { kicker: string; text: string };
	figure: { reads: string[]; caption: string; figcap: string };
}

export const PAGE: PageData = {
	title: "One HTML page, written by the HTML Duck.",
	deck:
		"The duck writes the markup; the room keeps the conversation. Every block below is an element a comment can point at.",
	frameUrl: "html duck · sandboxed frame",
	version: "v2",
	eyebrow: "api reference · alpha",
	h: "GET /walk",
	lede:
		"Walk a list once and hand back every value with its position. The endpoint is pure: same input, same walk, no state kept between calls.",
	method: "GET",
	path: "/v1/walk",
	stable: "stable",
	params: {
		cols: ["name", "type", "notes"],
		rows: [
			["items", "[]int", "walked left to right, once"],
			["want", "int · optional", "stops on the first match"],
		],
	},
	response: ["{", '  "value": 7,', '  "index": 3,', '  "reads": 4', "}"],
	hint: "reads counts one read per item — never a second pass.",
	rate: {
		kicker: "rate limit",
		text:
			"One walk is one request. Retries cost nothing until the walk starts; once it does, the first answer wins and the tail is dropped.",
	},
	figure: {
		reads: ["read · 1", "read · 2", "read · 3"],
		caption: "one pass · one read per item",
		figcap: "three items, three reads, no second pass",
	},
};
