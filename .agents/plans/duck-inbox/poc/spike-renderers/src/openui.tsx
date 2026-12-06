import {
  createLibrary,
  createParser,
  defineComponent,
  generateSystemPrompt,
  mergeStatements,
  type ComponentRenderProps,
  type PromptOptions,
} from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { type ReactNode, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { componentDefs } from "./catalog";

const leaves = Object.entries(componentDefs)
  .filter(([, def]) => !def.children)
  .map(([name, def]) =>
    defineComponent({
      name,
      props: def.props,
      description: def.description,
      component: ({ props }: { props: Record<string, unknown> }) =>
        def.view({ props }),
    }),
  );

const refs = Object.fromEntries(leaves.map((d) => [d.name, d.ref]));

const containers = Object.entries(componentDefs)
  .filter(([, def]) => def.children)
  .map(([name, def]) => {
    const allowed = def.children!.map((child) => refs[child]);
    return defineComponent({
      name,
      props: def.props.extend({
        children: z.array(z.union([allowed[0], ...allowed.slice(1)])),
      }),
      description: def.description,
      component: ({ props, renderNode }: ComponentRenderProps) => {
        const children = (props.children ?? []) as unknown[];
        return def.view({
          props,
          children: children.map((child) =>
            renderNode(child),
          ) as ReactNode[],
        });
      },
    });
  });

export const library = createLibrary({
  components: [...leaves, ...containers],
  root: "Card",
});

const parser = createParser(library.toJSONSchema(), "Card");

export const parseProgram = (src: string) => parser.parse(src);

export function renderOpenUI(program: string): string {
  return renderToStaticMarkup(
    createElement(Renderer, {
      response: program,
      library,
      isStreaming: false,
    }),
  );
}

export function openuiPrompt(options?: PromptOptions): string {
  return generateSystemPrompt({
    library: library.toSpec(),
    promptOptions: options,
  });
}

export { mergeStatements };
