// Why does catalog.validate() accept bad props? Probe the propsOf resolution.
import { schema } from "@json-render/react";
import { z } from "zod";

const one = schema.createCatalog({
  components: {
    Code: { props: z.object({ lang: z.string(), lines: z.array(z.string()) }), description: "code" },
  },
  actions: {},
});

const two = schema.createCatalog({
  components: {
    Code: { props: z.object({ lang: z.string(), lines: z.array(z.string()) }), description: "code" },
    Callout: { props: z.object({ tone: z.enum(["info", "warn"]), text: z.string() }), description: "callout" },
  },
  actions: {},
});

const base = { root: "x", elements: { x: { type: "Code", props: { lang: "bash" }, children: [] } } };

const report = (label: string, catalog: { validate: (s: unknown) => { success: boolean } }) => {
  let outcome: string;
  try {
    const r = catalog.validate(base);
    outcome = r.success ? "ACCEPTED (prop not checked)" : "rejected";
  } catch (e) {
    outcome = `threw: ${(e as Error).message.slice(0, 80)}`;
  }
  console.log(`${label}: missing required 'lines' -> ${outcome}`);
};

report("1 component catalog", one as never);
report("2 component catalog", two as never);
// Introspect the generated spec schema: /elements/*/props resolves via propsOf.
type ZodNode = { _zod: { def: { type: string; shape: Record<string, ZodNode>; valueType: ZodNode } } };
const propsType = (catalog: { zodSchema: () => unknown }) => {
  const spec = catalog.zodSchema() as unknown as ZodNode;
  return spec._zod.def.shape.elements._zod.def.valueType._zod.def.shape.props._zod.def.type;
};
console.log("propsOf zod type, 1 component :", propsType(one));
console.log("propsOf zod type, 2 components:", propsType(two));
