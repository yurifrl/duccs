import type { AgentId, TabName } from './theme';

export type Ref = { kind: 'file' | 'agent'; id: string };

export type Variant = {
  code: string;
  note: string;
};

export type Block =
  | { kind: 'shelf' }
  | { kind: 'summary'; title: string; items: string[] }
  | { kind: 'code'; file: string; lines: string[] };

export type Message = {
  kind: 'system' | 'edit' | 'agent' | 'you' | 'hidden';
  agent?: AgentId;
  when?: string;
  file?: string;
  stat?: string;
  title?: string;
  blurb?: string;
  text?: string;
  variants?: Variant[];
  foot?: string;
  refs?: Ref[];
  replies?: number;
  block?: Block;
  hiddenNote?: string;
  cmd?: { cmd: string; label: string; tab: TabName };
};

export type WatchedFile = {
  path: string;
  state: 'watching' | 'paused';
  by: string;
  when: string;
  stat?: string;
};

export type Chat = {
  id: string;
  tag: string;
  tagline: string;
  preview: string;
  unread: number;
  system: string;
  tabs: Record<TabName, string>;
  canvas: {
    title: string;
    deck: string;
    from: string;
    code: string[];
    cost: string;
  };
  explain: {
    title: string;
    beats: [string, string][];
    bullets: string[];
  };
  page: {
    path: string;
    title: string;
    body: string;
    figure: string;
    closing: string;
    stats: [string, string][];
    cards: [string, string, string][];
  };
  watched: WatchedFile[];
  msgs: Message[];
};

export const chats: Chat[] = [
  {
    id: 'one-pass',
    tag: 'WALK IT ONCE',
    tagline: 'both hands, one walk',
    preview: 'both hands, one walk',
    unread: 8,
    system:
      '7 system ducks in #one-pass — pair programmer, syntax helper, canvas, explainer, file watcher, docs, html · installed: data structure',
    tabs: { chat: '8', canvas: 'v3', files: '2', explain: 'v2', page: 'v2' },
    canvas: {
      title: 'One pass. Both hands.',
      deck:
        'The loop hands you the position and the value on the same step. Below: the idea, the shape, the code, and what the alternative quietly costs.',
      from: 'from syntax · structures',
      code: [
        'for i, v := range items {',
        '    if v == want { return i }',
        '    _ = i // the index writes; the value decides',
        '}',
      ],
      cost: 'The alternative walks twice: once to ask, once to reach back. Two lanes, one read per step.',
    },
    explain: {
      title: 'Two lanes, one step.',
      beats: [
        [
          'WHAT THE LOOP GIVES YOU',
          'range evaluates the slice once, then hands back the position and the value on the same step. Two lanes, one walk — no second pass to remember.',
        ],
        [
          'WHAT THE BLANK COSTS',
          'the blank throws the position away. That is a promise: if you reach back with items[i], you paid for a second read you said you did not need.',
        ],
        [
          'WHEN TO REACH BACK',
          'when you must write. Otherwise the value is enough, and the shelf remembers what you already met. Declare only the hand you use.',
        ],
      ],
      bullets: [
        'Declare the hand you use: index, value, or neither.',
        'The blank is a promise; never reach back after writing it.',
        'When you must write, keep both — it is still one walk.',
      ],
    },
    page: {
      path: 'duck://one-pass/walk-it-once',
      title: 'Walk it once, with both hands.',
      body: 'range hands you the position and the value on the same step.',
      figure: 'four items, two lanes, one read per step',
      closing: 'the blank is a promise. don’t write it and then reach back anyway.',
      stats: [
        ['1', 'read per item'],
        ['2', 'lanes, same step'],
        ['0', 'second passes'],
      ],
      cards: [
        ['01 · BOTH HANDS', 'position + value', 'one declaration, one step'],
        ['02 · THE BLANK', 'value only', 'a promise, not a shortcut'],
        ['03 · REACH BACK', 'when you write', 'the only honest second read'],
        ['04 · THE GUARD', 'before the walk', 'one question at the door'],
      ],
    },
    watched: [
      { path: 'main.go', state: 'watching', by: 'duck', when: '09:12', stat: '+5 −1' },
      { path: 'util/pick.go', state: 'watching', by: 'duck', when: '09:14', stat: '+3 −2' },
      { path: 'cmd/duck/stdin.go', state: 'paused', by: 'duck', when: '09:22', stat: '+6 −2' },
    ],
    msgs: [
      {
        kind: 'edit',
        agent: 'duck',
        when: '09:12',
        file: 'main.go',
        stat: '+5 −1',
        title: 'One pass, both hands',
        blurb:
          'A single walk hands you the position and the value together. No second pass, no index to remember — one trip down the slice, both hands full.',
      },
      {
        kind: 'agent',
        agent: 'syntax',
        when: '09:13',
        text:
          "range doesn't give you one thing. It gives you two, in order: where you are, then what's there. Declare only the hand you use.",
        variants: [
          {
            code: 'for i := range items',
            note: 'position only; reach back with items[i] when you must write',
          },
          {
            code: 'for _, v := range items',
            note: 'value only; the blank throws the position away',
          },
          {
            code: 'for range items',
            note: 'count only, legal, occasionally what you want',
          },
        ],
        foot: "The blank is a promise. Don't write it and then reach back anyway.",
      },
      {
        kind: 'you',
        when: '09:17',
        text: 'this is the loop I meant. keeping the value around so I don’t index back in.',
        refs: [
          { kind: 'file', id: 'main.go' },
          { kind: 'agent', id: 'syntax' },
        ],
      },
      {
        kind: 'agent',
        agent: 'structures',
        when: '09:19',
        text:
          'Touching each item once is the easy part. The question is what you carry between steps: nothing, one value, or a shelf. Each costs something different.',
        block: { kind: 'shelf' },
        replies: 2,
      },
      {
        kind: 'hidden',
        agent: 'syntax',
        title: 'the loop’s two lanes',
        hiddenNote: 'one idea, drawn once — open when the next diff lands.',
      },
      {
        kind: 'edit',
        agent: 'duck',
        when: '09:21',
        file: 'main.go',
        stat: '+4 −1',
        title: 'Guard the walk first',
        blurb:
          'A guard at the door costs once. The same test inside the loop costs every item — and hides the case you meant.',
      },
      {
        kind: 'agent',
        agent: 'watch',
        when: '09:26',
        text:
          'The room reads two files right now. Open the list, switch one off, or add another by name — this line keeps up.',
        cmd: { cmd: '/files', label: 'watching 2', tab: 'files' },
      },
    ],
  },
  {
    id: 'the-shelf',
    tag: 'KEEP WHAT YOU SAW',
    tagline: 'put it down, look once',
    preview: 'put it down, look once',
    unread: 4,
    system:
      '4 system ducks in #the-shelf — pair programmer, structures, syntax, canvas · installed: data structure',
    tabs: { chat: '4', canvas: 'v2', files: '1', explain: 'v1', page: 'v2' },
    canvas: {
      title: 'A shelf that answers in one step.',
      deck:
        'You keep asking whether a value was already seen. The second pass answers it the expensive way; a shelf answers it while you walk.',
      from: 'from structures · syntax',
      code: [
        'seen := make(map[int]bool, len(items))',
        'for _, v := range items {',
        '    if seen[v] { continue }',
        '    seen[v] = true',
        '    shelf = append(shelf, v)',
        '}',
      ],
      cost: 'One extra thing to carry per item, and one whole pass saved.',
    },
    explain: {
      title: 'Put it down, look once.',
      beats: [
        [
          'WHAT THE SHELF BUYS',
          'every value you have already met is a question you can answer without walking again. Keep a shelf and the second question is one step, not a second pass.',
        ],
        [
          'WHAT IT COSTS',
          'one extra thing to carry per item. Pay it when the second question is real, not because the shelf looks tidy.',
        ],
        [
          'WHEN TO LEAVE IT',
          'if every item is read once and thrown away, the shelf is furniture. Keep it only when you look back.',
        ],
      ],
      bullets: [
        'Keep a shelf only when you ask a second question.',
        'The shelf costs one carry per item.',
        'A single read means no shelf at all.',
      ],
    },
    page: {
      path: 'duck://the-shelf/put-it-down-look-once',
      title: 'Put it down, look once.',
      body: 'The second question answers in one step. The shelf is the pass you no longer take.',
      figure: 'a shelf, four drawers, one read per item',
      closing: 'keep it only when you look back.',
      stats: [
        ['1', 'step to answer'],
        ['1', 'extra thing to carry'],
        ['0', 'second passes'],
      ],
      cards: [
        ['01 · THE QUESTION', 'seen?', 'one step, not a second pass'],
        ['02 · THE CARRY', 'one value', 'paid once per item'],
        ['03 · THE SECOND PASS', 'saved', 'the walk you no longer take'],
        ['04 · THE EXIT', 'no look back', 'leave the furniture behind'],
      ],
    },
    watched: [
      { path: 'util/pick.go', state: 'watching', by: 'duck', when: '09:14', stat: '+3 −2' },
      { path: 'main.go', state: 'watching', by: 'duck', when: '09:12', stat: '+5 −1' },
      { path: 'docs/catalog.md', state: 'paused', by: 'docs', when: '09:08' },
    ],
    msgs: [
      {
        kind: 'edit',
        agent: 'duck',
        when: '09:14',
        file: 'util/pick.go',
        stat: '+3 −2',
        title: 'Check before you reach',
        blurb:
          "Empty input is not a smaller problem, it's a different one. Answer it before the walk starts.",
      },
      {
        kind: 'agent',
        agent: 'structures',
        when: '09:16',
        text:
          'Every value you have already met is a question you can answer without walking again. Keep a shelf and the second question is one step, not a second pass.',
      },
      {
        kind: 'you',
        when: '09:18',
        text: "so it's one extra thing to carry, and one whole pass saved.",
        refs: [
          { kind: 'file', id: 'util/pick.go' },
          { kind: 'agent', id: 'structures' },
        ],
      },
      {
        kind: 'agent',
        agent: 'syntax',
        when: '09:19',
        text:
          'continue is the smallest skip: this row is done, next. No flag, no nesting, no second condition to keep in sync.',
      },
    ],
  },
  {
    id: 'guard-clauses',
    tag: 'STOP BEFORE YOU WALK',
    tagline: 'one question, at the door',
    preview: 'one question, at the door',
    unread: 4,
    system:
      '4 system ducks in #guard-clauses — pair programmer, syntax, structures, docs · installed: data structure',
    tabs: { chat: '4', canvas: 'v2', files: '1', explain: 'v1', page: 'v2' },
    canvas: {
      title: 'Stop before you walk.',
      deck:
        'A guard is a branch you pay once, before the work. Inside the walk, every branch pays per item.',
      from: 'from syntax · structures',
      code: [
        'if len(items) < 2 {',
        '    return nil',
        '}',
        'return items[:2]',
      ],
      cost: 'One branch at the door, none inside the walk. The test that broke was the single item.',
    },
    explain: {
      title: 'One question, at the door.',
      beats: [
        [
          'THE DOOR',
          'a guard is a branch you pay once, before the work. Inside the walk, every branch pays per item. Put the question where it is cheap.',
        ],
        [
          'THE CASE YOU MEAN',
          'len(items) < 2 covers the empty slice and the single item in one test. Spelling them out separately is allowed, just noisier.',
        ],
        [
          'THE HABIT',
          'write the case you mean, not the case you remember. The test that broke was the single item, not the empty one.',
        ],
      ],
      bullets: [
        'Put the guard before the walk.',
        'Write the case you mean.',
        'One branch at the door, none inside.',
      ],
    },
    page: {
      path: 'duck://guard-clauses/one-question-at-the-door',
      title: 'One question, at the door.',
      body: 'Every branch inside the walk pays per item. The door is cheaper.',
      figure: 'one test, two cases, no walk',
      closing: 'write the case you mean, not the case you remember.',
      stats: [
        ['1', 'branch, paid once'],
        ['2', 'cases covered'],
        ['0', 'items walked'],
      ],
      cards: [
        ['01 · THE DOOR', 'one branch', 'paid once, before work'],
        ['02 · THE TEST', 'len < 2', 'empty and single together'],
        ['03 · THE WALK', 'unbranched', 'no test per item'],
        ['04 · THE HABIT', 'write the case', 'not the case you remember'],
      ],
    },
    watched: [
      {
        path: 'review/limits_test.go',
        state: 'watching',
        by: 'duck',
        when: '09:18',
        stat: '+4 −1',
      },
      { path: 'main.go', state: 'paused', by: 'duck', when: '09:12', stat: '+5 −1' },
    ],
    msgs: [
      {
        kind: 'edit',
        agent: 'duck',
        when: '09:18',
        file: 'review/limits_test.go',
        stat: '+4 −1',
        title: 'Stop before you walk',
        blurb: 'The loop assumed two items. Make that assumption a statement, before the walk.',
      },
      {
        kind: 'agent',
        agent: 'syntax',
        when: '09:20',
        text:
          'len(items) < 2 covers the empty slice and the single item in one test. Spelling them out separately is allowed, just noisier.',
        variants: [
          { code: 'len(items) == 0', note: 'empty only; one item still falls through' },
          { code: 'len(items) < 2', note: 'empty and single, one line' },
          { code: 'len(items) <= 1', note: 'same thing, one character louder' },
        ],
        foot: 'Write the case you mean, not the case you remember.',
      },
      {
        kind: 'you',
        when: '09:22',
        text: 'the test that broke was the single-item case, not the empty one.',
        refs: [{ kind: 'file', id: 'review/limits_test.go' }],
      },
      {
        kind: 'agent',
        agent: 'structures',
        when: '09:24',
        text:
          'Guards are cheapest at the door. Once the walk starts, every branch inside costs a read of the same slice.',
      },
    ],
  },
  {
    id: 'reading-lines',
    tag: 'STDIN, WITHOUT SURPRISES',
    tagline: 'one line at a time',
    preview: 'one line at a time',
    unread: 4,
    system:
      '4 system ducks in #reading-lines — pair programmer, structures, syntax, docs · installed: file watcher',
    tabs: { chat: '4', canvas: 'v1', files: '1', explain: 'v1', page: 'v1' },
    canvas: {
      title: 'Read the line without swallowing it.',
      deck:
        'The buffer sits between the pipe and you. It decides when a read is finished; the length of the line is not your problem.',
      from: 'from structures · syntax',
      code: [
        'sc := bufio.NewScanner(os.Stdin)',
        'if !sc.Scan() {',
        '    return "", sc.Err()',
        '}',
        'return sc.Text(), nil',
      ],
      cost: 'One buffer, one ask per line, no second read. The tail waits where it belongs.',
    },
    explain: {
      title: 'One line at a time.',
      beats: [
        [
          'THE BUFFER',
          'a line reader keeps a buffer between the pipe and you. Ask once, get one line; ask again, get the next. The tail waits behind the read.',
        ],
        [
          'THE LENGTH',
          'a long line does not have to fit in one read. The buffer decides when the line is finished; the length of the line is not your problem.',
        ],
        [
          'TWO FAILURES',
          'Scan returns a bool. When it is false, Err() tells the end of the stream from a dead pipe. They look the same until you ask.',
        ],
      ],
      bullets: [
        'Ask the buffer once per line.',
        'A long line is not a longer read.',
        'When Scan is false, ask Err() why.',
      ],
    },
    page: {
      path: 'duck://reading-lines/one-line-at-a-time',
      title: 'One line at a time.',
      body: 'The buffer decides when a read is finished. The pipe only supplies bytes.',
      figure: 'pipe → buffer → one line, the tail behind',
      closing: 'the end of the stream and a dead pipe look the same until you ask.',
      stats: [
        ['1', 'ask per line'],
        ['1', 'buffer'],
        ['2', 'failures named'],
      ],
      cards: [
        ['01 · THE BUFFER', 'between pipe and you', 'one ask, one line'],
        ['02 · THE TAIL', 'waits', 'not swallowed by the read'],
        ['03 · THE LENGTH', 'not the issue', 'the buffer decides'],
        ['04 · THE ERROR', 'two failures', 'end of stream, or dead pipe'],
      ],
    },
    watched: [
      {
        path: 'cmd/duck/stdin.go',
        state: 'watching',
        by: 'duck',
        when: '09:22',
        stat: '+6 −2',
      },
      { path: 'main.go', state: 'watching', by: 'duck', when: '09:12', stat: '+5 −1' },
      { path: 'docs/catalog.md', state: 'paused', by: 'docs', when: '09:08' },
    ],
    msgs: [
      {
        kind: 'edit',
        agent: 'duck',
        when: '09:22',
        file: 'cmd/duck/stdin.go',
        stat: '+6 −2',
        title: 'Read the line, don’t swallow it',
        blurb:
          'A line reader keeps a buffer between the pipe and you. One ask, one line; the tail stays behind.',
      },
      {
        kind: 'agent',
        agent: 'structures',
        when: '09:24',
        text:
          'A line reader keeps a buffer between you and the pipe. Ask once, get one line; ask again, get the next. That buffer is why a long line does not have to fit in one read.',
      },
      {
        kind: 'you',
        when: '09:26',
        text: "and the error from Scan is separate from 'no more lines'.",
        refs: [{ kind: 'file', id: 'cmd/duck/stdin.go' }],
      },
      {
        kind: 'agent',
        agent: 'syntax',
        when: '09:27',
        text:
          'Scan returns a bool. When it’s false, the reason lives in Err(): the end of the stream and a dead pipe look the same until you ask.',
      },
    ],
  },
  {
    id: 'messages-catalog',
    tag: 'EVERY BLOCK, ONCE',
    tagline: 'the vocabulary, rendered',
    preview: 'the vocabulary, rendered',
    unread: 20,
    system:
      '6 system ducks in #messages-catalog — pair programmer, canvas, syntax, explainer, docs, html · installed: canvas',
    tabs: { chat: '20', canvas: 'v4', files: '2', explain: 'v2', page: 'v3' },
    canvas: {
      title: 'One block per message.',
      deck:
        'The thread below is the catalog; this page is its index. Every block crosses the wire as a data part, and the renderer decides the shape.',
      from: 'from duck · canvas',
      code: [
        'switch block.Kind {',
        'case "summary": return renderSummary(block)',
        'case "code":    return renderCode(block)',
        'default:        return renderFallback(block)',
        '}',
      ],
      cost: 'One row, one header, one hidden wrapper. Only what sits inside the row changes.',
    },
    explain: {
      title: 'The vocabulary, in one page.',
      beats: [
        [
          'ONE ROW',
          'a plain paragraph is still a block. The row, the header, the pin and the thread action are shared; what sits inside is whatever the duck sent.',
        ],
        [
          'WHAT SITS INSIDE',
          'summary, code, video, table: content, not a message type. The block is data; the renderer decides the shape.',
        ],
        [
          'FOLDED',
          'hidden is a wrapper, not a type. Any block can arrive folded and keep its duck, its header and its one line of why. Fold it, don’t delete it.',
        ],
      ],
      bullets: [
        'A row is shared; only what sits inside changes.',
        'A block is data, not a message type.',
        'Folding keeps the row; deleting loses the proof.',
      ],
    },
    page: {
      path: 'duck://messages-catalog/every-block-once',
      title: 'Every block, once.',
      body: 'The thread is the catalog; the page is its index.',
      figure: 'one row, many blocks, one hidden wrapper',
      closing: 'fold it, don’t delete it. The thread stays scannable and the page keeps the proof.',
      stats: [
        ['13', 'block kinds'],
        ['1', 'shared row'],
        ['∞', 'renderings'],
      ],
      cards: [
        ['01 · THE ROW', 'header + body', 'one shape for every duck'],
        ['02 · THE BLOCK', 'data', 'renderer picks the shape'],
        ['03 · THE FOLD', 'hidden', 'keeps duck and reason'],
        ['04 · THE INDEX', 'page', 'the thread, made legible'],
      ],
    },
    watched: [
      {
        path: 'cmd/duck/catalog.go',
        state: 'watching',
        by: 'duck',
        when: '09:55',
        stat: '+6 −1',
      },
      { path: 'docs/catalog.md', state: 'watching', by: 'docs', when: '09:08' },
      { path: 'main.go', state: 'paused', by: 'duck', when: '09:12', stat: '+5 −1' },
    ],
    msgs: [
      {
        kind: 'system',
        text:
          'Messages catalog · every block a duck can send, rendered once in this thread. The small i on a block carries its Vercel JSON.',
      },
      {
        kind: 'you',
        when: '09:40',
        text: 'put every kind of message in one thread, so the whole vocabulary sits in one place.',
      },
      {
        kind: 'agent',
        agent: 'duck',
        when: '09:41',
        text:
          'A plain paragraph is still a block. It just does not need a name: text carries the claim and nothing else.',
        foot: 'everything below is the same message row; only what sits inside it changes.',
        block: {
          kind: 'summary',
          title: 'Before you write the loop',
          items: [
            'Run the guard before the walk.',
            'Ask once per item — the shelf remembers.',
            'Only then reach back for the index.',
          ],
        },
      },
      {
        kind: 'agent',
        agent: 'syntax',
        when: '09:54',
        text:
          'Code, formatted as code — and the warning that belongs beside it. Text plus two elements, one message.',
        block: {
          kind: 'code',
          file: 'catalog/blocks.go',
          lines: [
            'for i, v := range items {',
            '    if v == want { return i }',
            '    _ = i',
            '}',
            '',
            '// the second lane is not a second pass',
          ],
        },
      },
      {
        kind: 'hidden',
        agent: 'duck',
        title: 'any message can hide',
        hiddenNote: 'one note, folded until you open it.',
      },
    ],
  },
];

export const chatById = (id: string): Chat => chats.find((chat) => chat.id === id) ?? chats[0]!;

export const firstWhen = (chat: Chat): string =>
  chat.msgs.find((message) => message.when)?.when ?? '09:00';

export const lastWhen = (chat: Chat): string => {
  for (let i = chat.msgs.length - 1; i >= 0; i -= 1) {
    const when = chat.msgs[i]?.when;
    if (when) return when;
  }
  return '09:00';
};
