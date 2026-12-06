import { Box, Text, useApp, useInput, useStdout } from 'ink';
import { useEffect, useMemo, useState } from 'react';
import {
  chats,
  type Chat,
  type Message,
  type Ref,
  type WatchedFile,
} from './data';
import {
  buildComposer,
  buildHeader,
  buildHelp,
  buildRail,
  buildSidebar,
  chromeWidths,
  headerHeight,
  padMainRows,
} from './lib/chrome';
import {
  buildCanvasPage,
  buildExplainPage,
  buildFilesPage,
  buildHandoverPage,
} from './lib/pages';
import { buildThreadRows } from './lib/thread';
import { palette, tabNames, type TabName } from './theme';
import { S, lr, type Row } from './lib/rows';

type AppProps = {
  columns?: number;
  rows?: number;
  initialChat?: string;
  initialTab?: TabName;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function useTerminalSize() {
  const { stdout } = useStdout();
  const [size, setSize] = useState(() => ({
    columns: stdout.columns ?? 100,
    rows: stdout.rows ?? 40,
  }));

  useEffect(() => {
    const onResize = () => {
      setSize({ columns: stdout.columns ?? 100, rows: stdout.rows ?? 40 });
    };
    stdout.on('resize', onResize);
    return () => {
      stdout.off('resize', onResize);
    };
  }, [stdout]);

  return size;
}

function timeNow(): string {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function refsIn(text: string): Ref[] {
  const refs: Ref[] = [];
  for (const match of text.matchAll(/\b[\w./-]+\.(?:go|md|tsx?|json|txt)\b/g)) {
    refs.push({ kind: 'file', id: match[0] });
  }
  for (const match of text.matchAll(/@([a-z][\w-]*)/gi)) {
    refs.push({ kind: 'agent', id: match[1] ?? '' });
  }
  return refs.filter((ref) => ref.id !== '').slice(0, 3);
}

function Line({ segments }: { segments: Row }) {
  return (
    <Text>
      {segments.map((segment, index) => (
        <Text
          key={index}
          color={segment.fg}
          backgroundColor={segment.bg}
          bold={segment.bold}
          dimColor={segment.dim}
          italic={segment.italic}
          underline={segment.underline}
          inverse={segment.inverse}
        >
          {segment.text}
        </Text>
      ))}
    </Text>
  );
}

function Lines({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows.map((row, index) => (
        <Line key={index} segments={row} />
      ))}
    </>
  );
}

export function App({ columns, rows, initialChat, initialTab }: AppProps) {
  const windowSize = useTerminalSize();
  const { exit } = useApp();

  const width = Math.max(80, columns ?? windowSize.columns ?? 100);
  const height = Math.max(24, rows ?? windowSize.rows ?? 40);
  const contentWidth = Math.max(30, width - chromeWidths.rail - chromeWidths.sidebar - 4);
  const mainWidth = width - chromeWidths.rail - chromeWidths.sidebar;

  const [chatIndex, setChatIndex] = useState(() => {
    const index = chats.findIndex((candidate) => candidate.id === initialChat);
    return index === -1 ? 0 : index;
  });
  const [tabIndex, setTabIndex] = useState(() => {
    const index = initialTab ? tabNames.indexOf(initialTab) : 0;
    return index === -1 ? 0 : index;
  });
  const [draft, setDraft] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scrolls, setScrolls] = useState<Record<string, number>>({});
  const [extraMessages, setExtraMessages] = useState<Record<string, Message[]>>({});
  const [extraWatched, setExtraWatched] = useState<Record<string, WatchedFile[]>>({});

  const baseChat = chats[chatIndex] ?? chats[0]!;
  const watched = [...baseChat.watched, ...(extraWatched[baseChat.id] ?? [])];
  const chat: Chat = { ...baseChat, watched };
  const tab = tabNames[tabIndex] ?? 'chat';
  const extra = extraMessages[chat.id] ?? [];

  const thread = buildThreadRows(chat, contentWidth, extra);
  const messageTotal = thread.messages.length;

  const headerReserve = headerHeight(chat, tabIndex, contentWidth);
  const composer = buildComposer(chat, draft, inputFocused, contentWidth);
  const bodyHeight = Math.max(1, height - headerReserve - composer.height);

  const scrollKey = `${chat.id}:${helpOpen ? 'help' : tab}`;
  const rawScroll = scrolls[scrollKey] ?? 0;

  let pageRows: Row[];
  if (helpOpen) {
    pageRows = buildHelp(contentWidth);
  } else if (tab === 'canvas') {
    pageRows = buildCanvasPage(chat, contentWidth);
  } else if (tab === 'files') {
    pageRows = buildFilesPage(chat, contentWidth);
  } else if (tab === 'explain') {
    pageRows = buildExplainPage(chat, contentWidth);
  } else if (tab === 'page') {
    pageRows = buildHandoverPage(chat, contentWidth);
  } else {
    pageRows = thread.rows;
  }

  const overflows = pageRows.length > bodyHeight;
  const contentHeight = overflows ? Math.max(1, bodyHeight - 1) : bodyHeight;
  const maxScroll = Math.max(0, pageRows.length - contentHeight);
  const scroll = clamp(rawScroll, 0, maxScroll);
  let visible = pageRows.slice(scroll, scroll + contentHeight);
  if (tab === 'chat' && !helpOpen) {
    const end = scroll + contentHeight;
    let cut: number | undefined;
    thread.starts.forEach((start, index) => {
      const next = thread.starts[index + 1] ?? pageRows.length;
      if (start > scroll && start < end && next > end) cut = start;
    });
    if (cut !== undefined) visible = pageRows.slice(scroll, cut);
  }
  while (visible.length < contentHeight) {
    visible.push([{ text: ' '.repeat(contentWidth), bg: palette.paper }]);
  }
  if (overflows) {
    visible.push(
      lr(
        [
          S('  '),
          S(scroll < maxScroll ? '··· more below' : '··· end of page', {
            fg: palette.faint,
            dim: true,
          }),
        ],
        [S('j / k  ', { fg: palette.faint, dim: true })],
        contentWidth,
      ),
    );
  }

  const visibleMessage = Math.max(
    1,
    thread.starts.filter((start) => start <= scroll + 2).length,
  );
  const indicator = helpOpen
    ? 'esc closes this card'
    : tab === 'chat'
      ? `${visibleMessage}/${messageTotal} · ? keys`
      : `${chat.tabs[tab]} · ? keys`;

  const header = buildHeader(chat, tabIndex, indicator, contentWidth, messageTotal);
  const mainRows = padMainRows([...header, ...visible], mainWidth, contentWidth);
  const composerRows = padMainRows(composer.rows, mainWidth, contentWidth);

  const railRows = useMemo(() => buildRail(height), [height]);
  const sidebarRows = useMemo(
    () => buildSidebar(chatIndex, height),
    [chatIndex, height],
  );

  const setScroll = (next: number) => {
    setScrolls((previous) => ({ ...previous, [scrollKey]: next }));
  };

  const changeTab = (next: number) => {
    setTabIndex((next + tabNames.length) % tabNames.length);
    setHelpOpen(false);
  };

  const openChat = (next: number) => {
    if (next < 0 || next >= chats.length) return;
    setChatIndex(next);
    setHelpOpen(false);
  };

  const appendReply = (text: string, refs: Ref[]) => {
    const when = timeNow();
    setExtraMessages((previous) => ({
      ...previous,
      [chat.id]: [
        ...(previous[chat.id] ?? []),
        { kind: 'you', when, text, refs: refs.length > 0 ? refs : undefined },
      ],
    }));
  };

  const startWatch = (name: string) => {
    const when = timeNow();
    const file: WatchedFile = {
      path: name,
      state: 'watching',
      by: 'you',
      when,
      stat: '+0 −0',
    };
    setExtraWatched((previous) => ({
      ...previous,
      [chat.id]: [...(previous[chat.id] ?? []), file],
    }));
    const whenReply = timeNow();
    setExtraMessages((previous) => ({
      ...previous,
      [chat.id]: [
        ...(previous[chat.id] ?? []),
        {
          kind: 'you',
          when,
          text: `/files ${name}`,
          refs: [{ kind: 'file', id: name }],
        },
        {
          kind: 'agent',
          agent: 'watch',
          when: whenReply,
          text: `${name} is on the list. It is read before the next reply and watched after every change.`,
          cmd: { cmd: '/files', label: 'watching 3', tab: 'files' },
        },
      ],
    }));
  };

  const submit = () => {
    const text = draft.trim();
    setDraft('');
    if (text === '') return;

    if (text === '/files') {
      setTabIndex(tabNames.indexOf('files'));
      setHelpOpen(false);
      setScrolls((previous) => ({ ...previous, [`${chat.id}:files`]: 0 }));
      return;
    }

    const watchCommand = text.match(/^\/files\s+(\S+)$/);
    if (watchCommand?.[1]) {
      startWatch(watchCommand[1]);
      setScrolls((previous) => ({
        ...previous,
        [`${chat.id}:chat`]: Number.MAX_SAFE_INTEGER,
      }));
      return;
    }

    appendReply(text, refsIn(text));
    setScrolls((previous) => ({
      ...previous,
      [`${chat.id}:chat`]: Number.MAX_SAFE_INTEGER,
    }));
  };

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      exit();
      return;
    }

    if (key.escape) {
      if (helpOpen) {
        setHelpOpen(false);
      } else if (inputFocused) {
        setInputFocused(false);
      }
      return;
    }

    if (key.tab) {
      changeTab(tabIndex + (key.shift ? -1 : 1));
      return;
    }

    if (inputFocused) {
      if (key.return) {
        submit();
        return;
      }
      if (key.backspace || key.delete) {
        setDraft((previous) => Array.from(previous).slice(0, -1).join(''));
        return;
      }
      if (key.ctrl || key.meta) return;
      if (input !== '') setDraft((previous) => previous + input);
      return;
    }

    if (input === '?') {
      setHelpOpen((open) => !open);
      return;
    }

    if (input >= '1' && input <= '5') {
      openChat(Number(input) - 1);
      return;
    }

    if (input === 'h') {
      changeTab(tabIndex - 1);
      return;
    }
    if (input === 'l') {
      changeTab(tabIndex + 1);
      return;
    }

    if (input === 'j') {
      setScroll(Math.min(maxScroll, scroll + 3));
      return;
    }
    if (input === 'k') {
      setScroll(Math.max(0, scroll - 3));
      return;
    }
    if (input === 'g') {
      setScroll(0);
      return;
    }
    if (input === 'G') {
      setScroll(maxScroll);
      return;
    }

    if (input === '/') {
      setInputFocused(true);
      setDraft('/');
      return;
    }
    if (input === '@') {
      setInputFocused(true);
      setDraft('@');
      return;
    }

    if (input === 'q') {
      exit();
    }
  });

  return (
    <Box flexDirection="row" width={width} height={height} backgroundColor={palette.paper}>
      <Box flexDirection="column" width={chromeWidths.rail} height={height}>
        <Lines rows={railRows} />
      </Box>
      <Box flexDirection="column" width={chromeWidths.sidebar} height={height}>
        <Lines rows={sidebarRows} />
      </Box>
      <Box flexDirection="column" width={mainWidth} height={height}>
        <Lines rows={mainRows} />
        <Lines rows={composerRows} />
      </Box>
    </Box>
  );
}
