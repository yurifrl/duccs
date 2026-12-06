import type { Spec } from "@json-render/core";
import {
  type Components,
  JSONUIProvider,
  Renderer,
  defineRegistry,
  schema,
} from "@json-render/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { z } from "zod";
import { componentDefs } from "./catalog";

const components: Record<
  string,
  { props: z.ZodObject<z.ZodRawShape>; description: string }
> = Object.fromEntries(
  Object.entries(componentDefs).map(([name, def]) => [
    name,
    { props: def.props, description: def.description },
  ]),
);

export const catalog = schema.createCatalog({ components, actions: {} });

// The catalog is derived at runtime from componentDefs, so its inferred
// component map cannot be expressed statically; cast at this one boundary.
const renderers = Object.fromEntries(
  Object.entries(componentDefs).map(([name, def]) => [
    name,
    ({ props, children }: { props: unknown; children?: ReactNode }) =>
      def.view({ props, children }),
  ]),
) as unknown as Components<typeof catalog>;

const { registry } = defineRegistry(catalog, {
  components: renderers,
  actions: {},
});

export function renderJsonRender(spec: Spec): string {
  return renderToStaticMarkup(
    <JSONUIProvider registry={registry}>
      <Renderer spec={spec} registry={registry} />
    </JSONUIProvider>,
  );
}
