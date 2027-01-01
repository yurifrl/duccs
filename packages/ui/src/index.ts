/**
 * `@duck/ui` — the shared component package (§6, §11). One Tamagui
 * configuration, the layout primitives the app shell is built from, and one
 * pure component per catalog block. Nothing here talks to a socket or holds
 * state; a later task adds a component by adding a file and a line here.
 */
export { Text, View, TextArea, useMedia } from "tamagui"
export {
  media,
  pageBleed,
  pageGutter,
  palette,
  paletteCss,
  modes,
  currentMode,
  readModeChoice,
  applyModeChoice,
  MODE_CHOICES,
  FAMILY,
  marks,
  tokens,
  tamaguiConfig,
  type AppConfig,
  type Mode,
  type ModeChoice,
  type PaletteKey,
} from "./theme"
export { UiProvider } from "./provider"
export { markedText, Markdown } from "./marks"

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

/**
 * The layout containers a canvas body composes with (§6): a container names the
 * ids it draws, in order, and the renderer hands the drawing of each back, so
 * one element appears once and the drawn tree stays a tree.
 */
export {
  SectionBlock,
  BandBlock,
  StackBlock,
  RowBlock,
  ColumnsBlock,
  CardBlock,
  LayoutView,
  type LayoutSlot,
} from "./blocks/Layout"

export { Avatar, initials, TINT_COLORS, tintOf, type Tint } from "./shell/Avatar"
export { pressable } from "./shell/pressable"
export { Rail, RailItem, RAIL_SECTIONS, RAIL_BAR_HEIGHT, type RailSection } from "./shell/Rail"
export {
  Sidebar,
  type SidebarRoom,
  type SidebarDirect,
  type SidebarDuck,
} from "./shell/Sidebar"
export { AppHeader, PanelToggle, restorePanelFocus } from "./shell/AppHeader"
export { Drawer } from "./shell/Drawer"
export { TabStrip, TabButton, type RoomTab, type TabStatus } from "./shell/TabStrip"
export { Composer, type ComposerRef, type MentionDuck } from "./shell/Composer"
export { authorOf, authorTitle, Message, SystemLine, type MessageAuthorView } from "./shell/Message"
export { EmptyState } from "./shell/EmptyState"
export { ThinkingLine, thinkingText } from "./shell/ThinkingLine"
export { DuckSheet, type DuckDraft, type DuckSheetProps } from "./shell/DuckSheet"
export {
  UnsavedDuckChangesDialog,
  type UnsavedDuckChangesDialogProps,
} from "./shell/UnsavedDuckChangesDialog"
export { namesAPath, shortPath, tailOfPath } from "./shell/short-path"
export { BrowseFiles, FileDialog } from "./shell/BrowseFiles"
export { FileGlyph } from "./shell/FileGlyph"
export type { TreeRow } from "./shell/watch-tree"
export { FileRows, FilesTree, type FilesTreeProps } from "./shell/FilesTree"
export { THREAD_PANEL_WIDTH, ThreadPanel, type ThreadReply } from "./shell/ThreadPanel"
export { clock } from "./shell/clock"
export { PageHero } from "./shell/PageHero"
export { PluginTab, PluginViews, Drawn, usePluginModule, ViewBoundary, viewModuleUrl, type PluginTabProps } from "./shell/PluginTab"
export { SaveMenu, type SaveMenuProps } from "./shell/SaveMenu"
export { LibraryPane, type LibraryPaneProps } from "./shell/LibraryPane"
export { MarketPane, type MarketPaneProps } from "./shell/MarketPane"
export { MARKET_LIST_KINDS, marketCountsOf, type MarketListKind } from "./shell/market"
export { SettingsPane, type SettingsPaneProps } from "./shell/SettingsPane"
export { ProvidersPane, type ProvidersPaneProps } from "./shell/ProvidersPane"
export {
  CustomAgentDialog,
  type CustomAgentDialogProps,
  joinArguments,
  splitArguments,
} from "./shell/CustomAgentDialog"
export { SurfaceFrame, type SurfaceFrameProps } from "./shell/SurfaceFrame"
export { CapabilitySettings, type CapabilitySettingsProps } from "./shell/CapabilitySettings"
export { SchemaForm } from "./shell/SchemaForm"
export { Workshop, type WorkshopProps } from "./shell/Workshop"
export { useSurface, useSurfaceRead, usePluginSurface, useCanvas, type FindSurfaceFn, type RequestFn } from "./shell/useSurface"
export { InlineSurface } from "./blocks/InlineSurface"
export { ChannelDucks, type ChannelDuck } from "./shell/ChannelDucks"
export { CreateChannel, type CreateChannelProps } from "./shell/CreateChannel"
export { MessageDuck, type MessageDuckProps } from "./shell/MessageDuck"
export { DebugDot, type DebugAction } from "./shell/DebugDot"
export { UpdateControl, type UpdateControlProps } from "./shell/UpdateControl"
export { IssueReport, type IssueReportProps } from "./shell/IssueReport"
export { DebugWorkspace, type DebugView, type DebugWorkspaceProps } from "./shell/DebugWorkspace"
export { debounce, type Debounced, type Timer } from "./shell/debounce"
