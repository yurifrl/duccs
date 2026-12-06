import type { Spec } from "@json-render/core";

/** Same logical UI expressed as a json-render flat spec. */
export const jsonRenderSpec: Spec = {
  root: "card",
  elements: {
    card: {
      type: "Card",
      props: { title: "Release 2.4" },
      children: ["stats", "code"],
    },
    stats: {
      type: "Stats",
      props: {
        items: [
          { label: "p50", value: "41 ms" },
          { label: "p99", value: "180 ms" },
        ],
      },
      // catalog.validate() requires `children` to be an array even on leaves.
      children: [],
    },
    code: {
      type: "Code",
      props: { lang: "bash", lines: ["bun install", "bun test"] },
      children: [],
    },
  },
};

/** Same logical UI expressed as an OpenUI Lang program (positional args). */
export const openuiProgram = `root = Card("Release 2.4", [stats, code])
stats = Stats([{"label": "p50", "value": "41 ms"}, {"label": "p99", "value": "180 ms"}])
code = Code("bash", ["bun install", "bun test"])
`;

/** OpenUI edit-mode patch: only the changed statement. */
export const openuiPatch = `stats = Stats([{"label": "p50", "value": "38 ms"}, {"label": "p99", "value": "210 ms"}])
`;
