import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

/**
 * The app is built once and served by `web-host` at its own address (§11), so
 * asset URLs are relative. In development Vite serves the page itself, and the
 * socket belongs to the core: `DUCK_CORE` names it (`ws://host:port`). Without
 * it the page opens the mock transport and needs no core at all.
 */
const core = process.env.DUCK_CORE
// The socket, the plugin view modules and the published surface pages all live
// on the core's own port (§11). In development only the page is Vite's, so each
// of those three paths is proxied to the origin `DUCK_CORE` names.
const origin = core?.replace(/^ws/, "http")

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: origin
    ? {
        proxy: {
          "/ws": { target: origin, ws: true },
          "/plugin": { target: origin },
          "/page": { target: origin },
        },
      }
    : {},
  build: { outDir: "dist", emptyOutDir: true },
})
