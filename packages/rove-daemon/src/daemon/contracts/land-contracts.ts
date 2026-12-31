import type { TaskPRStatus } from "./contracts.ts"

export interface PrRead {
  readonly pr: TaskPRStatus | null
  readonly unread?: string
}

export interface LandPr {
  readonly state: "open" | "merged" | "unread"
  readonly number?: number
  readonly repo?: string
  readonly base?: string
  readonly newCommits?: number
  readonly reason?: string
}

export interface LandOutlook {
  readonly conflicts?: readonly string[]
  readonly keeps?: { readonly why: "uncommitted" | "ignored" | "shared"; readonly files?: readonly string[] }
}

export interface LandPreflightResult extends LandOutlook {
  readonly branch: string
  readonly landedOn: string
  readonly ahead?: number
  readonly baseDirty?: boolean
  readonly landed?: true
  readonly refusal?:
    | "DETACHED_HEAD"
    | "UNREADABLE_BASE"
    | "UNBORN_BASE"
    | "SAME_BRANCH"
    | "MAIN_CHECKOUT_DIRTY"
    | "MISSING_REF"
    | "EMPTY_BRANCH"
    | "EMPTY_BRANCH_DIRTY_WORKTREE"
  readonly dirtyFiles?: readonly string[]
  readonly baseDir: string
  readonly repos?: readonly LandRepoPreflight[]
  readonly prs?: readonly LandPr[]
}

export interface LandResult {
  readonly branch: string
  readonly strategy: "merge" | "squash"
  readonly landedOn: string
  readonly commit: string
  readonly worktree?: {
    readonly removed: boolean
    readonly reason?: string
    readonly residue?: { readonly path: string; readonly reason: string }
    readonly salvaged?: { readonly ref: string; readonly commit: string }
  }
  readonly branchAnchor?: { readonly ref: string; readonly commit: string }
  readonly branchKept?: { readonly reason: string }
  readonly repos?: readonly LandRepoResult[]
  readonly stopped?: { readonly repo: string; readonly code: string; readonly message: string }
}

export type LandRepoStatus = "landed" | "skipped" | "conflict" | "refused" | "failed" | "pending"

export interface LandRepoResult {
  readonly name: string
  readonly status: LandRepoStatus
  readonly branch?: string
  readonly landedOn?: string
  readonly ahead?: number
  readonly commit?: string
  readonly error?: string
  readonly code?: string
  readonly worktree?: LandResult["worktree"]
  readonly branchAnchor?: LandResult["branchAnchor"]
  readonly branchKept?: LandResult["branchKept"]
}

export interface LandRepoPreflight extends LandPreflightResult {
  readonly name: string
  readonly status: "ready" | "skipped" | "refused"
  readonly message?: string
}

export interface SyncRepoResult {
  readonly name: string
  readonly ok: boolean
  readonly baseRef?: string
  readonly alreadyCurrent?: boolean
  readonly error?: string
  readonly code?: string
}

export interface SyncReposResult {
  readonly baseRef: string
  readonly alreadyCurrent: boolean
  readonly repos: readonly SyncRepoResult[]
}

export interface PublishedRepo {
  readonly name: string
  readonly branch: string
  readonly pushed: boolean
  readonly pr: { readonly url: string } | null
  readonly prError?: string
  readonly error?: string
  readonly unchanged?: true
}

export interface Published {
  readonly branch: string
  readonly pushed: boolean
  readonly pr: { readonly url: string } | null
  readonly prError?: string
  readonly attachError?: string
  readonly repos?: readonly PublishedRepo[]
  readonly othersUnread?: true
}
