import { describe, expect, test } from "bun:test"

import { htmlToText } from "./html-to-text"

describe("htmlToText", () => {
  test("keeps the page's words and takes the title out of the body", () => {
    const page = htmlToText(
      "<html><head><title>Installing</title></head><body>" +
        "<p>Run <code>bun add duck</code> once.</p></body></html>",
    )

    expect(page.title).toBe("Installing")
    expect(page.text).toBe("Run bun add duck once.")
  })

  test("decodes the references a documentation page writes in prose, and keeps an unknown one", () => {
    const page = htmlToText(
      "<p>a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x2014; f&nbsp;g &crarr;</p>",
    )

    expect(page.text).toBe('a & b <c> "d" \'e\' \u2014 f g &crarr;')
  })

  test("drops scripts, styles and comments, including tags that look like markup inside a script", () => {
    const page = htmlToText(
      "<body><script>if (a < b) draw()</script><style>p { color: red }</style>" +
        "<nav>Docs</nav><!-- a note --><p>kept</p></body>",
    )

    // A page's navigation is words the page shows, so it stays; only what a browser never draws goes.
    expect(page.text).toBe("Docs kept")
  })

  test("folds a page's whitespace into single spaces, code included", () => {
    const page = htmlToText("<h1>Set up</h1>\n\n<p>First   step,\n\nthen second.</p><pre><code>a\n  b</code></pre>")

    expect(page.text).toBe("Set up First step, then second. a b")
  })

  test("notes where each section an address can name begins, wrappers included", () => {
    const page = htmlToText(
      '<p>Intro.</p><h2 id="set">Set up</h2><p>Steps.</p>' +
        '<section id="outer"><h3 id="inner">Inner</h3></section><div id="nav">Menu</div>',
    )

    expect(page.sections?.map(({ id, at }) => [id, page.text.slice(at)])).toEqual([
      ["set", "Set up Steps. Inner Menu"],
      ["outer", "Inner Menu"],
      ["inner", "Inner Menu"],
    ])
  })

  test("a page with no words has no title and no text", () => {
    expect(htmlToText("<html><body>   </body></html>")).toEqual({ text: "" })
  })
})
