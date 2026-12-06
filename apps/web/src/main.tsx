import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { UiProvider } from "@duck/ui"

import { App } from "./App"

const host = document.getElementById("root")
if (!host) throw new Error("index.html must carry a #root element")

createRoot(host).render(
  <StrictMode>
    <UiProvider>
      <App />
    </UiProvider>
  </StrictMode>,
)
