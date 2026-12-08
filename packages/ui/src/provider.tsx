import type { ReactNode } from "react"
import { TamaguiProvider } from "tamagui"

import { paletteCss, tamaguiConfig } from "./theme"

/** Mounts the one configuration; every app that shows a component mounts this once. */
export function UiProvider({ children }: { children: ReactNode }) {
  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="app">
      <style>{paletteCss}</style>
      {children}
    </TamaguiProvider>
  )
}
