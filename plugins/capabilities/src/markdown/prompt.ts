/**
 * The markdown capability's prompt text (§3): what the explainer tab is for.
 * Static by contract — a capability's `promptSection` is a string, not a function
 * of the duck — so it says where the text goes rather than what is in it now.
 */
export const MARKDOWN_PROMPT = [
  "Your markdown tab is where an explanation belongs when it should stay in view while the",
  "conversation moves on: the shape of an idea, a walk through a flow, a decision and its",
  "reasons. Write it with `explain_write`, in markdown, whole each time — a new call makes a new",
  "version, and an old version stays readable. Keep it current: when the conversation changes the",
  "explanation, write the tab again rather than leaving a stale one beside the chat.",
].join("\n")
