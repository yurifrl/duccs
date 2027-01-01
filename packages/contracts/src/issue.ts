import { REPOSITORY } from "./distribution"

/** What a person reports about this app, and the label the repository files each kind under. */
export const ISSUE_KINDS = {
  bug: { name: "Bug", label: "bug" },
  feature: { name: "Feature", label: "enhancement" },
} as const
export type IssueKind = keyof typeof ISSUE_KINDS

/** The longest title GitHub takes for an issue. */
export const ISSUE_TITLE_LIMIT = 256

/** GitHub refuses a longer address before the page opens, so the link never grows past this. */
const ADDRESS_LIMIT = 8000

export interface IssueReport {
  readonly kind: IssueKind
  readonly title: string
  /** Markdown, as the issue page takes it. */
  readonly body: string
}

/** The address of the new-issue page, and whether it carries the whole report. */
export interface IssueLink {
  readonly url: string
  /** False when the body was too long for an address and was left out: the caller hands it over another way. */
  readonly whole: boolean
}

/**
 * The page where the person files the report, with everything an address can carry filled in.
 * The person reads it and presses submit there, under their own name. Pictures never fit in an
 * address; they are added on the page.
 */
export function newIssueUrl({ kind, title, body }: IssueReport): IssueLink {
  const address = (fields: Record<string, string>) =>
    `${REPOSITORY}/issues/new?${new URLSearchParams({ labels: ISSUE_KINDS[kind].label, title, ...fields })}`
  const url = address({ body })
  return url.length <= ADDRESS_LIMIT ? { url, whole: true } : { url: address({}), whole: false }
}
