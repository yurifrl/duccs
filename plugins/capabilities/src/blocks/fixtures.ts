import type { CatalogComponentName } from "@duck/contracts"

/**
 * One block `post_block` must accept, per catalog component. Two tests read this: one posts
 * each through the tool, and one checks the prompt names the same type, so a component the
 * catalog gains cannot be described wrongly without a test failing.
 */
export const VALID_BLOCKS: Record<CatalogComponentName, unknown> = {
  text: { type: "text", text: "The router retries twice." },
  summary: { type: "data-summary", data: { title: "What changed", items: ["Retries", "Timeouts"] } },
  table: {
    type: "data-table",
    data: { columns: ["Route", "Retries"], rows: [["/save", "2"]] },
  },
  stats: {
    type: "data-stats",
    data: { items: [{ label: "Handlers", value: "4" }] },
  },
  grid: {
    type: "data-grid",
    data: { layout: "2up", items: [{ title: "Save", detail: "Groups files by quiet." }] },
  },
  code: {
    type: "data-code",
    data: { file: "router.ts", lang: "ts", lines: ["export const retries = 2"], notes: [] },
  },
  diff: {
    type: "data-edit",
    data: {
      file: "router.ts",
      stat: "+1 −1",
      title: "Retry budget",
      hunks: [{ kind: "add", text: "export const retries = 2" }],
    },
  },
  warning: {
    type: "data-warning",
    data: { level: "warn", text: "The watcher ignores node_modules." },
  },
  image: { type: "data-image", data: { kind: "url", url: "https://example.test/flow.png" } },
  diagram: {
    type: "data-diagram",
    data: {
      kind: "flow",
      nodes: [{ id: "save", label: "Save" }, { id: "wake", label: "Wake" }],
      edges: [{ from: "save", to: "wake" }],
      svg: "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
    },
  },
  mermaid: { type: "data-mermaid", data: { source: "graph TD; save-->wake" } },
  slides: {
    type: "data-slides",
    data: { deck: "deck-1", slide: 1, total: 2, title: "Retries", kicker: "Router", foot: "3 of 9" },
  },
  deck: {
    type: "data-deck",
    data: { title: "Which route?", progress: "1/3", question: "Retry or fail?", chips: ["Retry", "Fail"] },
  },
  video: {
    type: "data-video",
    data: {
      provider: "youtube",
      title: "How the watcher works",
      poster: "https://example.test/poster.png",
      duration: 42,
      url: "https://example.test/watch",
    },
  },
  source: {
    type: "data-source",
    data: { domain: "example.test", url: "https://example.test/doc", quote: "A save is a change." },
  },
  surface: { type: "data-surface", data: { surfaceId: "surface-1", version: 3 } },
  file: {
    type: "file",
    data: { filename: "router.ts", mediaType: "text/plain", url: "https://example.test/router.ts" },
  },
  hidden: {
    type: "data-hidden",
    data: { title: "Earlier parts", wraps: [{ type: "text", text: "folded away" }] },
  },
}
