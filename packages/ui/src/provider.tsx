import type { ReactNode } from "react"
import { TamaguiProvider } from "tamagui"

import { tamaguiConfig } from "./theme"

/** Mounts the one configuration; every app that shows a component mounts this once. */
export function UiProvider({ children }: { children: ReactNode }) {
  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="light">
      {children}
    </TamaguiProvider>
  )
}
