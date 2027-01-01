import { useEffect, type ReactNode } from "react"
import { TamaguiProvider } from "tamagui"

import { figureCss } from "./blocks/Figure"
import { lineEditing } from "./shell/line-editing"
import { applyModeChoice, dockCss, fieldCss, paletteCss, readModeChoice, tamaguiConfig } from "./theme"

/** The stored look goes on before the first paint, so the page never flashes the other mode. */
applyModeChoice(readModeChoice())

/** Mounts the one configuration; every app that shows a component mounts this once. */
export function UiProvider({ children }: { children: ReactNode }) {
  useEffect(() => lineEditing(document), [])
  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="app">
      <style>{paletteCss}</style>
      <style>{fieldCss}</style>
      <style>{dockCss}</style>
      <style>{figureCss}</style>
      {children}
    </TamaguiProvider>
  )
}
