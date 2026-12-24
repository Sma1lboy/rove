import type { TextWrite } from "../../text-file.ts"

export interface DocPart {
  readonly line: number
  readonly count: number
  readonly text: string
}

export interface DocSection {
  readonly kind: "added" | "removed" | "changed"
  readonly heading: string | null
  readonly before: DocPart | null
  readonly after: DocPart | null
}

export type DocAuthor =
  | { readonly kind: "person" }
  | { readonly kind: "session"; readonly taskId: string; readonly tabId?: string; readonly title: string }
  | { readonly kind: "unknown" }

export type DocAction = "created" | "edited" | "renamed" | "deleted" | "restored" | "imported"

export interface DocSource {
  readonly path: string
  readonly branch?: string
  readonly commit?: string
}

export interface DocVersion {
  readonly id: number
  readonly at: string
  readonly name: string
  readonly action: DocAction
  readonly by: DocAuthor
  readonly rev: string | null
  readonly size: number
  readonly from?: number
  readonly source?: DocSource
  readonly unsaved?: true
}

export interface DocChanges {
  readonly from: number | null
  readonly to: number
  readonly sections: readonly DocSection[]
  readonly patch: string | null
}

export interface DocVersions {
  readonly name: string
  readonly deleted: boolean
  readonly versions: readonly DocVersion[]
}

export interface ListedHistory {
  readonly name: string
  readonly deleted: boolean
  readonly was?: readonly string[]
  readonly latest: DocVersion
  readonly text: number | null
}

export type RestoredText = TextWrite & {
  readonly name: string
  readonly replaced: number | null
  readonly trash?: string
}

export interface DocTarget {
  readonly path: string
  readonly inWorktree?: string
}

export interface DocExportPreview {
  readonly path: string
  readonly rev: string
  readonly base: string | null
  readonly patch: string | null
}

export interface DocSharedPage {
  readonly url: string
  readonly round: number
  readonly publishedAt: string
}

export interface DocSharePreview {
  readonly rev: string
  readonly title: string
  readonly html: string
  readonly missing: readonly string[]
  readonly server: string | null
  readonly page: DocSharedPage | null
}

export type DocFollowWhy = "quoted" | "notes" | "edited"

export interface DocFollower {
  readonly why: DocFollowWhy
  readonly on: boolean
  readonly behind: boolean
}

export interface DocSession {
  readonly taskId: string
  readonly tabId: string
  readonly title: string
  readonly tab: string | null
  readonly follow: DocFollower | null
}

export interface DocSpan {
  readonly from: number | null
  readonly to: number
}

export interface DocNotice {
  readonly text: string | null
  readonly taken: readonly { readonly name: string; readonly spans: readonly DocSpan[] }[]
}
