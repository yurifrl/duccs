import { Fragment, type ReactNode, type ComponentProps } from "react"
import { View } from "tamagui"

import { palette } from "../theme"
import type { Tint } from "./Avatar"

/**
 * One tab the strip draws: the chat, always first, and every tab the room's own
 * tab documents name (§6). A tab's id is the document's id, so a re-render after
 * a patch keeps the strip stable.
 */
export type RoomTab = {
  id: string
  label: string
  /** Set on a tab a duck owns. The channel's own tabs come first, and a rule parts the two (§6). */
  ducks?: boolean
}

/** What a tab's badge, dot and pin say (§1, §4, §6). */
export type TabStatus = {
  /** A plain count: chat messages, watched files. */
  count?: number
  /** A surface version, drawn as `v3`. */
  version?: number
  /** New output since the tab was last opened. */
  dot?: boolean
  /** The duck that owns the tab, named by the tab’s tooltip. */
  owner?: { name: string; tint: Tint; about: string }
}

/** Every channel view uses this button, including the page directory with its hover menu. */
export function TabButton({
  label,
  selected,
  status,
  ...button
}: {
  label: string
  selected: boolean
  status?: TabStatus
} & ComponentProps<"button">) {
  const owner = status?.owner
  return (
    <button
      type="button"
      className="room-tab"
      aria-pressed={selected}
      title={owner ? [owner.name, owner.about].filter(Boolean).join(" · ") : undefined}
      {...button}
    >
      {owner && (
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 1.5h6l4 4v9H3zM9 1.5v4h4M5.5 8.5h5M5.5 11h4" />
        </svg>
      )}
      {label}
      {status?.count !== undefined && (
        <>
          {" "}
          <span>{status.count}</span>
        </>
      )}
      {status?.version !== undefined && <small>v{status.version}</small>}
      {status?.dot && <i aria-label="new output — open to clear the dot" />}
    </button>
  )
}

/** The tab strip under the room name; the border is the strip's, not the tab's. */
export function TabStrip({
  tabs,
  tab,
  onTab,
  status,
  onClearDot,
  afterChannelTabs,
}: {
  afterChannelTabs?: ReactNode
  tabs: readonly RoomTab[]
  tab: string
  onTab: (next: string) => void
  status?: Readonly<Record<string, TabStatus>>
  /** Opening a tab clears its unread dot, even when it was already the tab shown. */
  onClearDot: (tabId: string) => void
}) {
  return (
    <View
      role="group"
      aria-label="room views"
      flexDirection="row"
      alignItems="center"
      gap={2}
      flexWrap="wrap"
      flex={1}
      minWidth={0}
    >
      {tabs.flatMap((item, index) => {
        const on = item.id === tab
        const state = status?.[item.id]
        // The rule stands before the first duck's tab, when the channel's own tabs come before it.
        const parts = item.ducks === true && index > 0 && tabs[index - 1]?.ducks !== true
        const button = (
          <Fragment key={item.id}>
            {parts ? (
              <View aria-hidden width={1} height={14} marginHorizontal={6} backgroundColor={palette.line2} />
            ) : null}
            <TabButton
              label={item.label}
              selected={on}
              status={state}
              aria-label={`${item.label} tab`}
              onClick={() => {
                onTab(item.id)
                if (state?.dot) onClearDot(item.id)
              }}
            />
          </Fragment>
        )
        const lastChannel = !item.ducks && (index === tabs.length - 1 || tabs[index + 1]?.ducks)
        return lastChannel ? [button, afterChannelTabs] : [button]
      })}
    </View>
  )
}
