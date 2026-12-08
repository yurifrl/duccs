import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { UiProvider, ViewBoundary } from "@duck/ui"

import { App } from "./App"
import { shareModules } from "./shared"

// Before anything imports a plugin view: its bare imports resolve to these.
shareModules()

// A throw outside React's tree — a promise nobody awaited, a listener that failed — would
// otherwise leave the window blank with nothing said (§F18).
window.addEventListener("error", (event) => {
  console.error("uncaught error", event.error ?? event.message)
})
window.addEventListener("unhandledrejection", (event) => {
  console.error("unhandled rejection", event.reason)
})

const host = document.getElementById("root")
if (!host) throw new Error("index.html must carry a #root element")
// The boundary sits inside the provider, because its fallback draws with the theme every other
// component uses; it wraps the whole app, so one bad render shows a note instead of blanking the
// window (§F18).
createRoot(host).render(
  <StrictMode>
    <UiProvider>
      <ViewBoundary>
        <App />
      </ViewBoundary>
    </UiProvider>
  </StrictMode>,
)
