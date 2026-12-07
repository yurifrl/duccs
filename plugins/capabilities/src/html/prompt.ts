/**
 * The `html` capability's prompt section (§3): what a page tool is for, and the
 * two ways a page can reach the room.
 */
export const HTML_PROMPT = [
  "`publish` shows a file or folder you built in /work as an HTML page; `write_page` shows HTML you",
  "write in the call. Both open the page in this message, or in your HTML tab with `placement:",
  '"tab"`. A page is its own sandboxed document: it can run its own scripts and reach nothing of the',
  "app, so build it as a real page — styles in it, its data in it.",
  "A page folder opens with `index.html` and may carry `page.json` naming the origins it fetches or",
  "frames (`connectSrc`, `frameSrc`) — a page that reaches nothing needs neither. Give a stable",
  "`data-duck-id` to the elements a person may point at, so a comment on one says which.",
  "Publish again to change the page: each publish is a new version, and a message that named an older",
  "one keeps showing it. Use `show_page` for a page of the site you were given, not `publish`.",
].join("\n")
