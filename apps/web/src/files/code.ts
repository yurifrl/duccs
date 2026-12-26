import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { cpp } from "@codemirror/lang-cpp"
import { rust } from "@codemirror/lang-rust"
import {
  bracketMatching,
  HighlightStyle,
  defaultHighlightStyle,
  foldGutter,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language"
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension } from "@codemirror/state"
import { tags } from "@lezer/highlight"
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view"
import { zig } from "@exercism/codemirror-lang-zig"

const studioHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "#caa5fa" },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.standard(tags.variableName),
      tags.macroName,
    ],
    color: "#8fbaf8",
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#74d0c6" },
  { tag: [tags.string, tags.character], color: "#72d4ac" },
  { tag: tags.comment, color: "#9291a3" },
  { tag: tags.invalid, color: "#ff818c" },
])

const languages = [
  { name: "C", match: /\.c$/i, load: cpp },
  { name: "C++", match: /\.(cpp|cc|cxx|h|hh|hpp|hxx)$/i, load: cpp },
  { name: "Rust", match: /\.rs$/i, load: rust },
  { name: "Zig", match: /\.zig(on)?$/i, load: zig },
]
export const languageOf = (path: string) => languages.find((lang) => lang.match.test(path))

/** Reconfiguring plugin behavior leaves the document, undo history and language intact. */
export const editorContributions = new Compartment()

export function codeState(path: string, text: string, readOnly: boolean, dark: boolean) {
  const extensions: Extension[] = [
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of({ "aria-label": "File contents", spellcheck: "false" }),
    lineNumbers(),
    editorContributions.of([]),
    history(),
    foldGutter(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    bracketMatching(),
    closeBrackets(),
    indentOnInput(),
    highlightSelectionMatches(),
    EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
    autocompletion(),
    languageOf(path)?.load() ?? [],
    syntaxHighlighting(dark ? studioHighlight : defaultHighlightStyle),
    keymap.of([
      ...completionKeymap,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      indentWithTab,
    ]),
  ]
  // Keep Tab, automatic indentation and the footer in sync with the opened source.
  const indent = text.match(/^(\t| {2,8})(?=\S)/m)?.[1]
  if (indent) extensions.push(indentUnit.of(indent))
  if (text.includes("\r\n")) extensions.push(EditorState.lineSeparator.of("\r\n"))
  return EditorState.create({ doc: text, extensions })
}
