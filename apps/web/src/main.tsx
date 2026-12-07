import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { UiProvider } from "@duck/ui"

import { App } from "./App"
import { shareModules } from "./shared"

// Before anything imports a plugin view: its bare imports resolve to these.
shareModules()

const host = document.getElementById("root")
if (!host) throw new Error("index.html must carry a #root element")

createRoot(host).render(
  <StrictMode>
    <UiProvider>
      <App />
    </UiProvider>
  </StrictMode>,
)
