import type { ModelRef } from "@duck/contracts"
import type { Row } from "./document"

export type PanelEdit = {
  label: string
  value: string
  submit: (text: string) => void | Promise<void>
}

/** A panel owns its controls. The shell owns wrapping, scrolling and the text field. */
export interface PanelRow {
  text: string
  tone?: Row["tone"]
  select?: () => void | Promise<void>
  edit?: PanelEdit
}

export interface Panel {
  /** A change of view resets navigation, including wrapped continuations. */
  pageKey?(): string
  rows(): PanelRow[]
  hints(): string
  load(signal: AbortSignal): Promise<void>
  key?(key: string, index: number): void | Promise<void>
  paths?(): string[]
}

export type Action = NonNullable<PanelRow["select"]>

export function link(text: string, select: Action): PanelRow {
  return { text, tone: "link", select }
}

export function field(label: string, value: string, submit?: PanelEdit["submit"]): PanelRow {
  return { text: `${label}  ${value || "—"}`, edit: submit && { label, value, submit } }
}

export function modelName(model?: ModelRef) {
  return model ? `${model.provider} / ${model.model}` : "app default"
}

/** Start empty so pressing Enter twice can never confirm a destructive action. */
export function confirm(word: string, target: string, accept: Action, cancel: () => void): PanelEdit {
  return {
    label: `Type ${word} · ${target}`, value: "",
    submit: text => text === word ? accept() : cancel(),
  }
}
