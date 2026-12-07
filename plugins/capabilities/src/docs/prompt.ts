import { docsConfig, hostsOf } from "./config"

/**
 * The `docs` capability's prompt section (§3). It is a function of the grant's config because the
 * sources are per duck: the duck is told the sites it may read and nothing about any other site.
 * A duck whose grant names no sources is told that it cannot read one, so it does not spend a call
 * on a refusal.
 */
export function docsPrompt(config: unknown): string {
  const hosts = hostsOf(docsConfig(config).sources)
  return [
    "You can read the documentation you were given, and cite what you read.",
    hosts.length === 0
      ? "This duck has no documentation sources, so docs_fetch and docs_quote refuse every address; do not call them."
      : `The documentation you may read: ${hosts.join(", ")}.`,
    "Call docs_fetch with a page's address to read it, then docs_quote with the sentence you rely on;",
    "the room shows the quote with the address it came from, so a reader can check it.",
    "Quote only words the page actually said, and never cite a page you did not read.",
  ].join("\n")
}
