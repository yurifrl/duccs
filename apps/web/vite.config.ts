import { createReadStream } from "node:fs"
import { resolve } from "node:path"
import { defineConfig, type Plugin } from "vite"
import { runtimeType, verifiedRelease } from "@duck/contracts/release"
import react from "@vitejs/plugin-react"
import { SHARED_NAMES, sharedPath } from "./src/shared-imports"

/**
 * The app is built once and served by `web-host` at its own address (§11), so
 * asset URLs are relative. In development Vite serves the page itself, and the
 * socket belongs to the core: `DUCK_CORE` names it (`ws://host:port`). Without
 * it the page opens the mock transport and needs no core at all.
 */
const core = process.env.DUCK_CORE
// The socket and the plugin view modules live on the core's own port (§11), and in
// development only the page is Vite's, so each is proxied to the origin
// `DUCK_CORE` names. A published page needs no proxy: it is served on an origin of
// its own and framed by its own address (§6), never through this server.
const origin = core?.replace(/^ws/, "http")

const development = process.env.DUCC_DEV_ORIGIN
const allowed = development && new URL(development)
if (allowed && (allowed.protocol !== "http:" || allowed.origin !== development ||
    !["localhost", "127.0.0.1", "[::1]"].includes(allowed.hostname))) {
  throw new Error("DUCC_DEV_ORIGIN must name one exact loopback HTTP origin")
}

/** Nobody types or keeps the token in development: a visit without the running core's launch
 * query is redirected to it. A page on another origin cannot read where the redirect goes. */
const launch = process.env.DUCC_DEV_LAUNCH
const signIn: Plugin = {
  name: "development-sign-in",
  configureServer(server) {
    if (!launch) return
    server.middlewares.use((req, res, next) => {
      const url = new URL(req.url ?? "/", "http://localhost")
      if (url.pathname !== "/" || url.search === launch) return next()
      res.writeHead(302, { location: "/" + launch, "cache-control": "no-store" }).end()
    })
  },
}

/** Standalone development has no core to proxy. Only expose indexed browser
 * assets from a prior build. The Vite process never downloads compiler tools. */
const root = resolve(process.env.DUCK_WEB_OUT ?? "dist")
const cached: Plugin = {
  name: "cached-browser-tools",
  async configureServer(server) {
    if (origin) return
    const release = await verifiedRelease(root).catch(() => undefined)
    server.middlewares.use((req, res, next) => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname.slice(1)
      if (!/^(coding|shared|plugin)\//.test(path)) return next()
      const file = release?.resolve(path)
      if (!file) {
        res.statusCode = 404
        return res.end("Browser tools have not been built.")
      }
      res.setHeader("content-type", runtimeType(file) ?? "application/octet-stream")
      createReadStream(file).on("error", next).pipe(res)
    })
  },
}

/** Node can build the map without evaluating the app's browser-only modules. */
const shared: Plugin = {
  name: "shared-plugin-imports",
  transformIndexHtml() {
    const imports = Object.fromEntries(Object.values(SHARED_NAMES).map(name => [name, "./" + sharedPath(name)]))
    return [{
      tag: "script", attrs: { type: "importmap" },
      children: JSON.stringify({ imports }), injectTo: "head-prepend",
    }]
  },
}

export default defineConfig(async ({ isPreview }) => ({
  base: "./",
  plugins: [react(), signIn, cached, shared],
  server: {
    ...(allowed && { host: allowed.hostname, port: Number(allowed.port || 80), strictPort: true }),
    proxy: origin ? {
      "/ws": { target: origin, ws: true },
      "/plugin": { target: origin },
      "/coding": { target: origin },
      "/shared": { target: origin },
    } : undefined,
  },
  // The release builder owns its fresh stage. Vite must leave shared modules and workers intact.
  build: {
    outDir: isPreview ? (await verifiedRelease(root)).dir : "dist",
    emptyOutDir: false,
    copyPublicDir: false,
  },
}))
