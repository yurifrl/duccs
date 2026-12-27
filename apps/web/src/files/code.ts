import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { cpp } from "@codemirror/lang-cpp"
import { rust } from "@codemirror/lang-rust"
import {
  bracketMatching,
  HighlightStyle,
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

// Saved tabs retain their EditorState across theme changes. Resolve colors at paint time.
const studioHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--duck-can)" },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.standard(tags.variableName),
      tags.macroName,
    ],
    color: "var(--duck-dat)",
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--duck-duck)" },
  { tag: [tags.string, tags.character], color: "var(--duck-addFg)" },
  { tag: [tags.number, tags.bool], color: "var(--duck-syn)" },
  { tag: tags.comment, color: "var(--duck-muted)" },
  { tag: tags.invalid, color: "var(--duck-dangerFg)" },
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

export function codeState(path: string, text: string, readOnly: boolean) {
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
    syntaxHighlighting(studioHighlight),
    keymap.of([
      ...completionKeymap,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      // Returning false without a suggestion leaves Tab available for focus traversal.
      { key: "Tab", run: acceptCompletion },
    ]),
  ]
  // Keep automatic indentation and the footer in sync with the opened source.
  const indent = text.match(/^(\t| {2,8})(?=\S)/m)?.[1]
  if (indent) extensions.push(indentUnit.of(indent))
  if (text.includes("\r\n")) extensions.push(EditorState.lineSeparator.of("\r\n"))
  return EditorState.create({ doc: text, extensions })
}
