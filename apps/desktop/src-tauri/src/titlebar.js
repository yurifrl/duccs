// The shell's part of the overlay title bar (titlebar.rs), run in the window before the page.
// Tauri's own drag script moves and zooms the window from any element marked as a drag region, and
// already leaves buttons, fields and links alone. The page names its header with a plain attribute,
// `data-window-titlebar`, and the shell marks it as it is pressed, in the
// capture phase, so the mark is there when that script reads it, however late the page drew it.
// Dialogs and popovers opened from the header are inside it in the document, but are not title bar.
addEventListener(
  "mousedown",
  (event) => {
    const header = event.target.closest?.("[data-window-titlebar]")
    if (!header) return
    header.setAttribute("data-tauri-drag-region", "deep")
    for (const over of header.querySelectorAll("dialog, [popover]")) over.setAttribute("data-tauri-drag-region", "false")
  },
  true,
)
