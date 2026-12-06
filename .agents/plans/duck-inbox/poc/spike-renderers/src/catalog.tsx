import type { ReactNode } from "react";
import { z } from "zod";

export type ComponentDef = {
  description: string;
  props: z.ZodObject<z.ZodRawShape>;
  /** Container components: child component names allowed inside. */
  children?: string[];
  /** Receives raw props: each view validates with its own schema. */
  view: (args: { props: unknown; children?: ReactNode }) => ReactNode;
};

const StatsProps = z.object({
  items: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .min(1)
    .max(3),
});

const CodeProps = z.object({
  lang: z.string(),
  lines: z.array(z.string()).min(1),
});

const CardProps = z.object({ title: z.string() });

export const componentDefs: Record<string, ComponentDef> = {
  Stats: {
    description: "Up to three labelled numbers",
    props: StatsProps,
    view: ({ props }) => {
      const { items } = StatsProps.parse(props);
      return (
        <ul className="stats">
          {items.map((it) => (
            <li key={it.label}>
              <span className="label">{it.label}</span>
              <span className="value">{it.value}</span>
            </li>
          ))}
        </ul>
      );
    },
  },
  Code: {
    description: "A code block, one string per line",
    props: CodeProps,
    view: ({ props }) => {
      const { lang, lines } = CodeProps.parse(props);
      return (
        <pre className="code" data-lang={lang}>
          <code>{lines.join("\n")}</code>
        </pre>
      );
    },
  },
  Card: {
    description: "Titled section that wraps other components",
    props: CardProps,
    children: ["Stats", "Code"],
    view: ({ props, children }) => {
      const { title } = CardProps.parse(props);
      return (
        <section className="card">
          <h2>{title}</h2>
          {children}
        </section>
      );
    },
  },
};
