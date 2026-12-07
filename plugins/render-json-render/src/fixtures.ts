import type { JsonSpec } from "./spec"

/**
 * One canvas as a duck writes it (§6): a band over a section that puts a figure
 * beside code in two columns. Every layout container and two leaves are drawn,
 * so a test that renders this proves the tree and the arrangement.
 */
export const CANVAS_SPEC: JsonSpec = {
  root: "brief",
  elements: {
    brief: { type: "band", props: { tone: "accent", children: ["release"] } },
    release: { type: "section", props: { title: "Release 2.4", children: ["pair"] } },
    pair: { type: "columns", props: { weights: [1, 2], children: ["numbers", "snippet"] } },
    numbers: {
      type: "stats",
      props: {
        items: [
          { label: "p99", value: "180 ms" },
          { label: "cold boot", value: "40% faster" },
        ],
      },
    },
    snippet: {
      type: "code",
      props: { lang: "bash", lines: ["bun test plugins/render-json-render"] },
      on: { click: { action: "copy", params: { shell: "bash" } } },
    },
  },
}
