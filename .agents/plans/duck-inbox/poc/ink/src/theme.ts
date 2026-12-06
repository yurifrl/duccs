export const palette = {
  paper: '#f6f3ed',
  card: '#fffdf8',
  ink: '#211f1a',
  muted: '#736c5f',
  faint: '#a1988a',
  line: '#e1dbce',
  lineSoft: '#ebe6da',
  accent: '#2e6a4e',
  accentDark: '#1e4a35',
  accentSoft: '#e7efe8',
  user: '#eef4ee',
  userLine: '#cdddcf',
  meta: '#3f5d75',
  metaSoft: '#eef3f8',
  rail: '#211f1a',
  railInk: '#b9b1a2',
  railFaint: '#6f6a5f',
  warn: '#a2483d',
  warnSoft: '#f7e8e4',
  white: '#f6f3ed',
} as const;

export type AgentId =
  | 'duck'
  | 'syntax'
  | 'structures'
  | 'canvas'
  | 'explainer'
  | 'watch'
  | 'docs'
  | 'html';

export type AgentStyle = {
  name: string;
  label: string;
  short: string;
  color: string;
  soft: string;
};

export const agents: Record<AgentId, AgentStyle> = {
  duck: {
    name: 'duck',
    label: 'PAIR PROGRAMMER',
    short: 'du',
    color: palette.accent,
    soft: palette.accentSoft,
  },
  syntax: {
    name: 'Syntax Helper Duck',
    label: 'SYNTAX · BLIND',
    short: 'sy',
    color: '#8a5a24',
    soft: '#f6ecdc',
  },
  structures: {
    name: 'Data Structure Duck',
    label: 'DATA STRUCTURES · BLIND',
    short: 'ds',
    color: '#2f5d7c',
    soft: '#e5eef4',
  },
  canvas: {
    name: 'Canvas Duck',
    label: 'CANVAS',
    short: 'ca',
    color: '#6b4a86',
    soft: '#f0e8f6',
  },
  explainer: {
    name: 'Explainer Duck',
    label: 'EXPLAINER',
    short: 'ex',
    color: '#7b5b2e',
    soft: '#f5ecdd',
  },
  watch: {
    name: 'File Watcher Duck',
    label: 'FILE WATCHER',
    short: 'wa',
    color: '#7a5a24',
    soft: '#f7eedb',
  },
  docs: {
    name: 'Docs Duck',
    label: 'DOCS',
    short: 'do',
    color: '#4d483f',
    soft: '#eef0e1',
  },
  html: {
    name: 'HTML Duck',
    label: 'HTML',
    short: 'ht',
    color: '#8a4a6b',
    soft: '#f7e9f0',
  },
};

export const tabNames = ['chat', 'canvas', 'files', 'explain', 'page'] as const;
export type TabName = (typeof tabNames)[number];

export const tabCrumbs: Record<TabName, string> = {
  chat: 'CHAT',
  canvas: 'CANVAS',
  files: 'FILES',
  explain: 'EXPLAIN',
  page: 'PAGE',
};

export const tabGlyphs: Record<TabName, string> = {
  chat: '▤',
  canvas: '▧',
  files: '▤',
  explain: '◇',
  page: '▢',
};
