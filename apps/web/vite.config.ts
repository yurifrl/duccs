import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

/**
 * The app is built once and served by `web-host` at its own address (§11), so
 * asset URLs are relative. In development Vite serves the page itself, and the
 * socket belongs to the core: `DUCK_CORE` names it (`ws://host:port`). Without
 * it the page opens the mock transport and needs no core at all.
 */
const core = process.env.DUCK_CORE

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: core ? { proxy: { "/ws": { target: core, ws: true } } } : {},
  build: { outDir: "dist", emptyOutDir: true },
})
