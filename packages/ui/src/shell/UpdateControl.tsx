import type { AppUpdate } from "@duck/contracts"
import { Text, View } from "tamagui"

import { Markdown } from "../marks"
import { palette } from "../theme"
import { NAME, NOTE, PrimaryButton } from "./page-parts"
import { pressable } from "./pressable"
import { useDropdown } from "./useDropdown"

export type UpdateControlProps = {
  update: AppUpdate
  /** Set while the build is being installed. `percent` is known once the download reports its size. */
  installing?: { percent?: number }
  /** Why the last attempt to install it failed. */
  failure?: string
  onInstall: () => void
  /** The rail lies along the top, so the card opens under the control. */
  top?: boolean
}

/**
 * The rail's update control. It is drawn only while a newer build exists and stays until that
 * build is installed. It opens nothing by itself and blocks nothing: pressing it shows what
 * changed and the one button that installs it. A failed install shows on the control too,
 * because the card may be closed by the time it fails.
 */
export function UpdateControl({ update, installing, failure, onInstall, top = false }: UpdateControlProps) {
  const { open, setOpen, root } = useDropdown()
  const label = `update available: DUCCS ${update.version}${failure === undefined ? "" : ", install failed"}`
  const action =
    installing === undefined
      ? failure === undefined ? "Update and restart" : "Try again"
      : installing.percent === undefined ? "Updating…" : `Downloading ${installing.percent}%`

  return (
    <View ref={root} position="relative" zIndex={12}>
      <View
        width={34}
        height={34}
        alignItems="center"
        justifyContent="center"
        borderRadius={8}
        backgroundColor={{ default: open ? palette.railHover : "transparent", hover: palette.railHover }}
        color={{ default: open ? palette.railHoverFg : palette.railFg, hover: palette.railHoverFg }}
        {...pressable(() => setOpen((was) => !was), label, open)}
      >
        <svg
          viewBox="0 0 20 20"
          width={20}
          height={20}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M10 3.5v8.6M6.4 8.7 10 12.1l3.6-3.4" />
          <path d="M4 15.8h12" />
        </svg>
        <View
          position="absolute"
          top={4}
          right={4}
          width={8}
          height={8}
          borderRadius={4}
          borderWidth={1.5}
          borderColor={palette.railBg}
          backgroundColor={failure === undefined ? palette.dotOn : palette.dangerFg}
        />
      </View>

      {open ? (
        <View
          role="dialog"
          aria-label="update available"
          position="absolute"
          left={top ? undefined : 44}
          right={top ? 0 : undefined}
          top={top ? 40 : undefined}
          bottom={top ? undefined : 0}
          width={300}
          maxWidth="calc(100vw - 64px)"
          padding={12}
          gap={8}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={10}
          backgroundColor={palette.card}
          shadowColor={palette.dockShadow}
          shadowRadius={22}
          shadowOffset={{ width: 0, height: 12 }}
          shadowOpacity={0.18}
        >
          <View gap={2}>
            <Text {...NAME} fontWeight="700" color={palette.ink}>
              Update available
            </Text>
            <Text {...NOTE}>
              DUCCS {update.version} · you have {update.current}
            </Text>
          </View>
          {update.notes.trim() === "" ? null : (
            <View maxHeight={200} overflowY="auto" paddingRight={4}>
              <Markdown text={update.notes} />
            </View>
          )}
          {failure === undefined ? null : (
            <Text role="alert" {...NOTE} color={palette.dangerFg}>
              {failure}
            </Text>
          )}
          {typeof update.blocked === "string" ? (
            <Text {...NOTE}>{update.blocked}</Text>
          ) : (
            <PrimaryButton fill label={action} disabled={installing !== undefined} onPress={onInstall} />
          )}
        </View>
      ) : null}
    </View>
  )
}
