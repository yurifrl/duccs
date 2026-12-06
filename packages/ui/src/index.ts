/**
 * `@duck/ui` — the shared component package (§6, §11). One Tamagui
 * configuration, the layout primitives the app shell is built from, and one
 * pure component per catalog block. Nothing here talks to a socket or holds
 * state; a later task adds a component by adding a file and a line here.
 */
export { Text, View, TextArea } from "tamagui"
export { palette, FAMILY, marks, tokens, tamaguiConfig, type AppConfig } from "./theme"
export { UiProvider } from "./provider"
export { markedText, Marks } from "./marks"

export { Block, Kicker } from "./blocks/common"
export type {
  TextProps,
  SummaryProps,
  TableProps,
  StatsProps,
  CodeProps,
  DiffProps,
  WarningProps,
  GridProps,
  ImageProps,
  DiagramProps,
  MermaidProps,
  SlidesProps,
  DeckProps,
  VideoProps,
  SourceProps,
  SurfaceRefProps,
  FileProps,
} from "./blocks/types"
export { TextBlock } from "./blocks/Text"
export { SummaryBlock } from "./blocks/Summary"
export { TableBlock } from "./blocks/Table"
export { StatsBlock } from "./blocks/Stats"
export { CodeBlock } from "./blocks/Code"
export { DiffBlock } from "./blocks/Diff"
export { WarningBlock } from "./blocks/Warning"
export { GridBlock } from "./blocks/Grid"
export { ImageBlock } from "./blocks/Image"
export { DiagramBlock } from "./blocks/Diagram"
export { MermaidBlock } from "./blocks/Mermaid"
export { SlidesBlock } from "./blocks/Slides"
export { DeckBlock } from "./blocks/Deck"
export { VideoBlock } from "./blocks/Video"
export { SourceBlock } from "./blocks/Source"
export { SurfaceRefBlock } from "./blocks/SurfaceRef"
export { FileBlock } from "./blocks/File"
export { HiddenBlock } from "./blocks/Hidden"
export { PartView } from "./catalog"

export { Avatar, initials, TINT_COLORS, type Tint } from "./shell/Avatar"
export { pressable } from "./shell/pressable"
export { Rail, type RailSection, type Connection } from "./shell/Rail"
export {
  Sidebar,
  type SidebarRoom,
  type SidebarDuck,
} from "./shell/Sidebar"
export { RoomHeader } from "./shell/RoomHeader"
export { TabStrip, ROOM_TABS, type RoomTab } from "./shell/TabStrip"
export { Composer, type ComposerRef, type MentionDuck } from "./shell/Composer"
export { Message, SystemLine, type MessageAuthorView } from "./shell/Message"
export { FileDock } from "./shell/FileDock"
export { EmptyState } from "./shell/EmptyState"
export {
  DuckSheet,
  CAPABILITIES,
  type DuckDraft,
  type DuckSheetProps,
} from "./shell/DuckSheet"
export { FilesPane, type FileRow, type FileSuggestion } from "./shell/FilesPane"
export { ThreadPanel } from "./shell/ThreadPanel"
export { PageHero } from "./shell/PageHero"
export type { ThreadReply } from "./shell/ThreadPanel"
